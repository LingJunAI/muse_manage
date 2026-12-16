/**
 * 后端动作入参/出参契约（通用源码，逐字复制，不得改动作名与字段名）
 * 每个动作的语义与状态机见 app/CONTRACT.md；校验函数与动作一一对应。
 */
import type {
  Automation, AutomationDraft, DeleteScope, ItemDraft, PanelItem,
  PanelSnapshot, ResourceMetrics, UpdateState,
} from '../src/types';

export interface ActionError { ok: false; error: string }
export type ActionResult<T> = ({ ok: true } & T) | ActionError;
export const fail = (error: string): ActionError => ({ ok: false, error });

// ── getMetrics ──────────────────────────────────────────────
export type GetMetricsResult = ActionResult<{ metrics: ResourceMetrics }>;

// ── getCatalog ──────────────────────────────────────────────
export interface CatalogEntry { id: string; name: string; description: string; connected?: boolean }
export type GetCatalogResult = ActionResult<{
  skills: CatalogEntry[];        // 全部内置技能逐项
  connectors: CatalogEntry[];    // 全部连接器目录逐项
  customSkills: CatalogEntry[];
  customConnectors: CatalogEntry[];
}>;

// ── getSnapshot / saveSnapshot ──────────────────────────────
export type GetSnapshotResult = ActionResult<{ snapshot: PanelSnapshot; update: UpdateState }>;
export interface SaveSnapshotInput {
  snapshot: PanelSnapshot;
  /** 手动刷新实测写回的磁盘/工作区值；无则省略，不得用配额卷冒充 */
  measured?: ResourceMetrics['disk']['measuredHomeVolume'];
  /** 手动检查更新的结果写回；无则省略 */
  updateCheck?: Pick<UpdateState, 'latestVersion' | 'hasUpdate' | 'changelogExcerpt' | 'lastCheckedAt' | 'lastCheckOk'>;
}
export type SaveSnapshotResult = ActionResult<{ snapshotAt: string }>;

// ── 条目增删改 ──────────────────────────────────────────────
export type CreateItemInput = { draft: ItemDraft };
export type UpdateItemInput = { id: string; draft: ItemDraft };
export type ItemResult = ActionResult<{ item: PanelItem }>;
export type DeleteItemInput = { id: string; scope: DeleteScope };
export type DeleteItemResult = ActionResult<{ deletedId: string; scope: DeleteScope }>;
export type ToggleCompleteInput = { id: string; completed: boolean };

// ── 置顶 / 隐藏 / 覆盖 ──────────────────────────────────────
export type SetPinnedInput = { id: string; pinned: boolean };
export type HideItemInput = { id: string };        // 仅从面板移除（记忆 panel_only 走这里）
export type RestoreHiddenInput = { id: string };
export type OverrideItemInput = { id: string; patch: Partial<Pick<PanelItem, 'title' | 'description' | 'status' | 'progressPercent' | 'dueDate'>> };
export type PinResult = ActionResult<{ id: string; pinned: boolean }>;

// ── 自动化 ──────────────────────────────────────────────────
export type CreateAutomationInput = { draft: AutomationDraft };
export type UpdateAutomationInput = { id: string; draft: AutomationDraft };
export type AutomationResult = ActionResult<{ automation: Automation }>;
export type SetAutomationEnabledInput = { id: string; enabled: boolean };
export type DeleteAutomationInput = { id: string };
/** Muse 落实真实定时任务后的回写确认：pendingActivation 置 false 的唯一入口 */
export type ConfirmAutomationInput = { id: string; enabled: boolean; nextRunAt?: string; scheduleLabel?: string };

// ── 手动检查更新 ────────────────────────────────────────────────
export type ConfirmUpdateCheckInput = NonNullable<SaveSnapshotInput['updateCheck']>;
export type IgnoreVersionInput = { version: string };
/** 升级回写：成功时 currentVersion 改新版；失败（ok=false）时保留旧版、upgrading 置 false、error 写明原因与主聊天兜底指引。upgrading 置 false 的唯一入口。 */
export type ConfirmUpgradeInput = { newVersion: string; previousVersion: string; ok?: boolean; error?: string };
export type UpdateResult = ActionResult<{ update: UpdateState }>;

// ── 校验（与前端表单校验一致，服务端必须再验一遍） ─────────
export function validateItemDraft(d: ItemDraft): string | null {
  if (!d.title?.trim()) return '标题不能为空';
  if (d.progressPercent != null
    && (!Number.isInteger(d.progressPercent) || d.progressPercent < 0 || d.progressPercent > 100)) {
    return '进度必须是 0-100 的整数';
  }
  if (d.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(d.dueDate)) return '截止日期格式应为 YYYY-MM-DD';
  return null;
}

export function validateAutomationDraft(d: AutomationDraft): string | null {
  if (!d.name?.trim()) return '名称不能为空';
  if (!d.instruction?.trim()) return '执行内容不能为空';
  if ((d.frequency === 'daily' || d.frequency === 'weekly') && !/^\d{2}:\d{2}$/.test(d.time ?? '')) {
    return '时间格式应为 HH:mm';
  }
  if (d.frequency === 'weekly' && (d.weekday == null || d.weekday < 0 || d.weekday > 6)) {
    return '星期应在 0-6 之间';
  }
  if (d.frequency === 'interval' && (!d.intervalHours || d.intervalHours < 1 || d.intervalHours > 168)) {
    return '间隔小时数应在 1-168 之间';
  }
  return null;
}

export const scheduleLabelOf = (d: AutomationDraft): string =>
  d.frequency === 'daily' ? `每天 ${d.time}`
    : d.frequency === 'weekly' ? `每周${'日一二三四五六'[d.weekday ?? 1]} ${d.time}`
      : `每 ${d.intervalHours} 小时`;
