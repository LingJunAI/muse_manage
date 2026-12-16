/**
 * 后端动作参考实现（通用源码，逐字复制，不得改动作名、字段与状态机）
 *
 * 唯一允许改动处：注入的 DataAdapter 实现（见 dataAdapter.ts）。
 * 本文件只做三件事：校验入参 → 调用 adapter → 按 CONTRACT.md 的口径
 * 组装/保存状态。所有「待生效/同步中」状态都必须等回写确认后才变更，
 * 不得假装已生效、已更新。
 */
import type {
  Automation, PanelItem, PanelSnapshot, SectionId, UpdateState,
} from '../src/types';
import { buildUpgradeInstruction, checkForUpdate, ignoreVersion } from '../src/updateCheck';
import type { DataAdapter, PanelStore } from './dataAdapter';
import {
  fail, scheduleLabelOf, validateAutomationDraft, validateItemDraft,
  type AutomationResult, type ConfirmAutomationInput, type ConfirmUpdateCheckInput,
  type ConfirmUpgradeInput, type CreateAutomationInput, type CreateItemInput,
  type DeleteAutomationInput, type DeleteItemInput, type DeleteItemResult,
  type GetCatalogResult, type GetMetricsResult, type GetSnapshotResult,
  type HideItemInput, type IgnoreVersionInput, type ItemResult,
  type OverrideItemInput, type PinResult, type RestoreHiddenInput,
  type SaveSnapshotInput, type SaveSnapshotResult, type SetAutomationEnabledInput,
  type SetAutoUpgradeInput, type SetPinnedInput, type ToggleCompleteInput,
  type UpdateAutomationInput, type UpdateItemInput, type UpdateResult,
} from './schema';

const sectionOfKind = (kind: PanelItem['kind']): SectionId =>
  kind === 'memory' || kind === 'file' ? 'memory'
    : kind === 'skill' || kind === 'connector' ? 'capabilities'
      : kind === 'automation' ? 'automation' : 'spaces';

/** 把用户操作记录（置顶/隐藏/覆盖/手动条目）叠加到盘点快照上。顺序写死。 */
export function applyStore(snapshot: PanelSnapshot, store: PanelStore): PanelSnapshot {
  const items = [...snapshot.items, ...store.manualItems]
    .filter((it) => !store.hiddenIds.includes(it.id))
    .map((it) => ({
      ...it,
      ...(store.overrides[it.id] ?? {}),
      pinned: store.pinnedIds.includes(it.id) || it.pinned,
    }))
    .sort((a, b) => Number(b.pinned ?? false) - Number(a.pinned ?? false));
  const automations = [...snapshot.automations, ...store.manualAutomations];
  return { ...snapshot, items, automations };
}

export function createActions(adapter: DataAdapter) {
  const load = () => adapter.loadStore();
  const save = (store: PanelStore) => adapter.saveStore(store);

  return {
    /** 实时指标：每 10 秒采样。Balloon/配额口径由 adapter 保证，见 CONTRACT.md。 */
    async getMetrics(): Promise<GetMetricsResult> {
      try {
        return { ok: true, metrics: await adapter.readMetrics() };
      } catch (err) {
        return fail(`指标读取失败：${String(err)}`);
      }
    },

    /** 技能/连接器目录逐项。目录为空时返回空数组，界面标「暂无数据」。 */
    async getCatalog(): Promise<GetCatalogResult> {
      try {
        return { ok: true, ...(await adapter.readCatalog()) };
      } catch (err) {
        return fail(`目录读取失败：${String(err)}`);
      }
    },

    /** 读快照：无存量时现场盘点一次。返回前叠加用户操作记录。 */
    async getSnapshot(): Promise<GetSnapshotResult> {
      const store = await load();
      const snapshot = store.snapshot ?? (await adapter.inventory());
      return { ok: true, snapshot: applyStore(snapshot, store), update: store.update };
    },

    /**
     * 保存全景快照（每日刷新/手动刷新）。
     * measured 写回磁盘实测值；updateCheck 写回更新检查结果；
     * 两者都不得覆盖用户操作记录。
     */
    async saveSnapshot(input: SaveSnapshotInput): Promise<SaveSnapshotResult> {
      const store = await load();
      store.snapshot = input.snapshot;
      if (input.updateCheck) store.update = { ...store.update, ...input.updateCheck };
      await save(store);
      return { ok: true, snapshotAt: input.snapshot.snapshotAt };
    },

    /** 手动刷新：重新盘点 + 实测磁盘 + 检查更新，一次完成。 */
    async refreshDashboard(): Promise<GetSnapshotResult> {
      const store = await load();
      const [snapshot, measured] = await Promise.all([adapter.inventory(), adapter.measureDisk()]);
      store.snapshot = snapshot;
      const checked = await checkForUpdate(store.update).catch(() => store.update);
      store.update = checked;
      if (!checked.lastCheckOk) await adapter.checkUpdateViaAgent().catch(() => undefined);
      await save(store);
      void measured; // 实测值随 metrics 通道展示，快照只存盘点结果
      return { ok: true, snapshot: applyStore(snapshot, store), update: store.update };
    },

    // ── 条目增删改 ────────────────────────────────────────
    async createItem(input: CreateItemInput): Promise<ItemResult> {
      const err = validateItemDraft(input.draft);
      if (err) return fail(err);
      const store = await load();
      const item: PanelItem = {
        id: `manual-${Date.now()}`, kind: input.draft.kind,
        title: input.draft.title.trim(), description: input.draft.description || undefined,
        status: input.draft.status, section: sectionOfKind(input.draft.kind),
        progressPercent: input.draft.progressPercent ?? undefined,
        dueDate: input.draft.dueDate || undefined,
        createdAt: new Date().toISOString(),
      };
      store.manualItems = [...store.manualItems, item];
      await save(store);
      return { ok: true, item };
    },

    async updateItem(input: UpdateItemInput): Promise<ItemResult> {
      const err = validateItemDraft(input.draft);
      if (err) return fail(err);
      const store = await load();
      const patch: Partial<PanelItem> = {
        title: input.draft.title.trim(), description: input.draft.description || undefined,
        status: input.draft.status, progressPercent: input.draft.progressPercent ?? undefined,
        dueDate: input.draft.dueDate || undefined, updatedAt: new Date().toISOString(),
      };
      const manual = store.manualItems.find((it) => it.id === input.id);
      if (manual) {
        store.manualItems = store.manualItems.map((it) => it.id === input.id ? { ...it, ...patch } : it);
        await save(store);
        return { ok: true, item: { ...manual, ...patch } };
      }
      // 非手动条目走覆盖记录，不改盘点原始数据
      store.overrides = { ...store.overrides, [input.id]: { ...(store.overrides[input.id] ?? {}), ...patch } };
      await save(store);
      return { ok: true, item: { id: input.id, kind: input.draft.kind, section: sectionOfKind(input.draft.kind), status: input.draft.status, ...patch } as PanelItem };
    },

    async toggleComplete(input: ToggleCompleteInput): Promise<ItemResult> {
      const store = await load();
      const status = input.completed ? 'completed' as const : 'in_progress' as const;
      store.overrides = { ...store.overrides, [input.id]: { ...(store.overrides[input.id] ?? {}), status } };
      store.manualItems = store.manualItems.map((it) => it.id === input.id ? { ...it, status } : it);
      await save(store);
      const item = store.manualItems.find((it) => it.id === input.id);
      return { ok: true, item: item ?? ({ id: input.id, status } as PanelItem) };
    },

    /**
     * 删除条目。记忆 scope='real' 才真正删真实记忆；
     * 'panel_only' 只写入隐藏记录。手动条目直接移除。
     */
    async deleteItem(input: DeleteItemInput): Promise<DeleteItemResult> {
      const store = await load();
      const manual = store.manualItems.find((it) => it.id === input.id);
      if (input.scope === 'real') {
        const target = manual ?? store.snapshot?.items.find((it) => it.id === input.id);
        if (!target || target.kind !== 'memory') return fail('只有记忆条目可以同时删除真实记忆');
        await adapter.deleteRealMemory(target);
      }
      store.manualItems = store.manualItems.filter((it) => it.id !== input.id);
      if (!store.hiddenIds.includes(input.id)) store.hiddenIds = [...store.hiddenIds, input.id];
      store.pinnedIds = store.pinnedIds.filter((id) => id !== input.id);
      await save(store);
      return { ok: true, deletedId: input.id, scope: input.scope };
    },

    // ── 置顶 / 隐藏 / 覆盖 ────────────────────────────────
    async setPinned(input: SetPinnedInput): Promise<PinResult> {
      const store = await load();
      store.pinnedIds = input.pinned
        ? [...new Set([...store.pinnedIds, input.id])]
        : store.pinnedIds.filter((id) => id !== input.id);
      await save(store);
      return { ok: true, id: input.id, pinned: input.pinned };
    },

    async hideItem(input: HideItemInput): Promise<PinResult> {
      const store = await load();
      if (!store.hiddenIds.includes(input.id)) store.hiddenIds = [...store.hiddenIds, input.id];
      await save(store);
      return { ok: true, id: input.id, pinned: store.pinnedIds.includes(input.id) };
    },

    async restoreHidden(input: RestoreHiddenInput): Promise<PinResult> {
      const store = await load();
      store.hiddenIds = store.hiddenIds.filter((id) => id !== input.id);
      await save(store);
      return { ok: true, id: input.id, pinned: store.pinnedIds.includes(input.id) };
    },

    async overrideItem(input: OverrideItemInput): Promise<ItemResult> {
      const store = await load();
      store.overrides = { ...store.overrides, [input.id]: { ...(store.overrides[input.id] ?? {}), ...input.patch } };
      await save(store);
      return { ok: true, item: { id: input.id, ...input.patch } as PanelItem };
    },

    // ── 自动化 ────────────────────────────────────────────
    /**
     * 新建自动化：先存为待生效（pendingActivation=true），
     * 再请 Muse 落实真实定时任务；确认回写前界面必须标「待生效」。
     */
    async createAutomation(input: CreateAutomationInput): Promise<AutomationResult> {
      const err = validateAutomationDraft(input.draft);
      if (err) return fail(err);
      const store = await load();
      const automation: Automation = {
        id: `auto-manual-${Date.now()}`, name: input.draft.name.trim(),
        description: input.draft.instruction.trim(), category: 'mine',
        enabled: input.draft.enabled, scheduleLabel: scheduleLabelOf(input.draft),
        pendingActivation: true,
      };
      store.manualAutomations = [...store.manualAutomations, automation];
      await save(store);
      await adapter.applyAutomation(automation, input.draft);
      return { ok: true, automation };
    },

    async updateAutomation(input: UpdateAutomationInput): Promise<AutomationResult> {
      const err = validateAutomationDraft(input.draft);
      if (err) return fail(err);
      const store = await load();
      const target = store.manualAutomations.find((a) => a.id === input.id)
        ?? store.snapshot?.automations.find((a) => a.id === input.id);
      if (!target) return fail('自动化不存在');
      if (target.category !== 'mine') return fail('系统托管自动化只读，不可编辑');
      const updated: Automation = {
        ...target, name: input.draft.name.trim(), description: input.draft.instruction.trim(),
        enabled: input.draft.enabled, scheduleLabel: scheduleLabelOf(input.draft),
        pendingActivation: true,
      };
      store.manualAutomations = store.manualAutomations.some((a) => a.id === input.id)
        ? store.manualAutomations.map((a) => a.id === input.id ? updated : a)
        : [...store.manualAutomations, updated];
      await save(store);
      await adapter.applyAutomation(updated, input.draft);
      return { ok: true, automation: updated };
    },

    /** 启停：mine 才可操作；builtin/system 服务端直接拒绝（不放假开关）。 */
    async setAutomationEnabled(input: SetAutomationEnabledInput): Promise<AutomationResult> {
      const store = await load();
      const target = store.manualAutomations.find((a) => a.id === input.id)
        ?? store.snapshot?.automations.find((a) => a.id === input.id);
      if (!target) return fail('自动化不存在');
      if (target.category !== 'mine') return fail('系统托管自动化只读，不可启停');
      const updated: Automation = { ...target, enabled: input.enabled, pendingActivation: true };
      store.manualAutomations = store.manualAutomations.some((a) => a.id === input.id)
        ? store.manualAutomations.map((a) => a.id === input.id ? updated : a)
        : [...store.manualAutomations, updated];
      await save(store);
      await adapter.setAutomationEnabled(updated, input.enabled);
      return { ok: true, automation: updated };
    },

    async deleteAutomation(input: DeleteAutomationInput): Promise<AutomationResult> {
      const store = await load();
      const target = store.manualAutomations.find((a) => a.id === input.id)
        ?? store.snapshot?.automations.find((a) => a.id === input.id);
      if (!target) return fail('自动化不存在');
      if (target.category !== 'mine') return fail('系统托管自动化只读，不可删除');
      store.manualAutomations = store.manualAutomations.filter((a) => a.id !== input.id);
      await save(store);
      await adapter.deleteAutomation(target);
      return { ok: true, automation: target };
    },

    /** 落实确认回写：pendingActivation 置 false 的唯一入口。 */
    async confirmAutomation(input: ConfirmAutomationInput): Promise<AutomationResult> {
      const store = await load();
      const apply = (a: Automation): Automation => a.id === input.id
        ? { ...a, enabled: input.enabled, pendingActivation: false,
            nextRunAt: input.nextRunAt ?? a.nextRunAt,
            scheduleLabel: input.scheduleLabel ?? a.scheduleLabel }
        : a;
      store.manualAutomations = store.manualAutomations.map(apply);
      if (store.snapshot) {
        store.snapshot = { ...store.snapshot, automations: store.snapshot.automations.map(apply) };
      }
      await save(store);
      const automation = store.manualAutomations.find((a) => a.id === input.id)
        ?? store.snapshot?.automations.find((a) => a.id === input.id);
      if (!automation) return fail('自动化不存在');
      return { ok: true, automation };
    },

    // ── 自动更新 ──────────────────────────────────────────
    /** 代查回写：直连失败时 Muse 查完仓库后经此写回检查结果。 */
    async confirmUpdateCheck(input: ConfirmUpdateCheckInput): Promise<UpdateResult> {
      const store = await load();
      store.update = { ...store.update, ...input };
      await save(store);
      return { ok: true, update: store.update };
    },

    async setAutoUpgrade(input: SetAutoUpgradeInput): Promise<UpdateResult> {
      const store = await load();
      store.update = { ...store.update, autoUpgrade: input.autoUpgrade };
      await save(store);
      return { ok: true, update: store.update };
    },

    async ignoreVersion(input: IgnoreVersionInput): Promise<UpdateResult> {
      const store = await load();
      store.update = ignoreVersion(store.update, input.version);
      await save(store);
      return { ok: true, update: store.update };
    },

    /**
     * 立即更新：记录旧版本、标 upgrading、把指令交给用户自己的 Muse。
     * 版本号只在 confirmUpgrade 回写时变更，不得提前假装已更新。
     */
    async startUpgrade(): Promise<UpdateResult> {
      const store = await load();
      if (!store.update.hasUpdate) return fail('当前没有可用更新');
      store.update = {
        ...store.update, upgrading: true,
        previousVersion: store.update.currentVersion, error: null,
      };
      await save(store);
      await adapter.applyUpgrade(buildUpgradeInstruction(store.update));
      return { ok: true, update: store.update };
    },

    async confirmUpgrade(input: ConfirmUpgradeInput): Promise<UpdateResult> {
      const store = await load();
      const update: UpdateState = {
        ...store.update, currentVersion: input.newVersion,
        previousVersion: input.previousVersion, hasUpdate: false,
        upgrading: false, changelogExcerpt: null, error: null,
      };
      store.update = update;
      await save(store);
      return { ok: true, update };
    },
  };
}

export type PanelActions = ReturnType<typeof createActions>;
