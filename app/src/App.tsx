/**
 * Muse 全景管理面板 · 参考实现（脱敏）
 * 结构（与作者面板一致，不得简化）：两行顶部（标题/版本/快照时间/刷新/添加
 * + 两行摘要）→ 四张指标卡 → 粘性工具栏（标签+搜索）→ 总览双栏
 * （最近活动 | 需要关注）+ 分区速览；其他分区为逐项列表。
 * 安装方 Muse：保留结构、命名与样式，把标注「数据接入点」处
 * 换成你自己的数据读取/写入；示例数据见 mockData.ts。
 */
import { useEffect, useMemo, useState } from 'react';
import './styles.css';
import type {
  Automation, AutomationDraft, DeleteScope, ItemDraft, PanelItem, PanelSnapshot,
  ResourceMetrics, SectionId, UpdateState,
} from './types';
import Pagination, { paginate } from './components/Pagination';
import EmptyState from './components/EmptyState';
import DeleteConfirmDialog from './components/DeleteConfirmDialog';
import ItemDetailDialog, { STATUS_LABEL } from './components/ItemDetailDialog';
import ItemFormDialog, { draftFromItem, emptyDraft } from './components/ItemFormDialog';
import AutomationFormDialog, { emptyAutomationDraft } from './components/AutomationFormDialog';
import OverviewPanels from './components/OverviewPanels';
import { DistributionPanel, ReferenceProjects, ResourcesPanel, WidgetPreview } from './components/ExtraPanels';
import { mockMetrics, mockSnapshot, mockUpdateState } from './mockData';
import { buildUpgradeInstruction, checkForUpdate, ignoreVersion } from './updateCheck';

const SECTIONS: { id: SectionId; label: string; short: string; icon: string }[] = [
  { id: 'overview', label: '总览', short: '总览', icon: '◎' },
  { id: 'resources', label: '资源', short: '资源', icon: '🖥' },
  { id: 'spaces', label: '空间与项目', short: '空间', icon: '▦' },
  { id: 'memory', label: '记忆与文件', short: '记忆', icon: '🧠' },
  { id: 'capabilities', label: '能力中心', short: '能力', icon: '✦' },
  { id: 'automation', label: '自动化', short: '自动', icon: '◷' },
  { id: 'all', label: '全部', short: '全部', icon: '☰' },
];

const fmtGB = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(2)} GB`;
const fmtMB = (bytes: number) => `${Math.round(bytes / 1024 ** 2)} MB`;

export default function App() {
  // 数据接入点 1：初始数据。真实实现从面板存储读取 snapshot/metrics/updateState。
  const [snapshot, setSnapshot] = useState<PanelSnapshot>(mockSnapshot);
  const [metrics, setMetrics] = useState<ResourceMetrics>(mockMetrics);
  // 实时指标每 10 秒刷新（数据接入点：真实实现重新读取 metrics）
  useEffect(() => { const t = setInterval(() => setMetrics((m) => ({ ...m, sampledAt: new Date().toISOString() })), 10000); return () => clearInterval(t); }, []);
  const [update, setUpdate] = useState<UpdateState>(mockUpdateState);
  const [section, setSection] = useState<SectionId>('overview');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [showUpdate, setShowUpdate] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PanelItem | null>(null);
  const [page, setPage] = useState(1);
  const [detailItem, setDetailItem] = useState<PanelItem | null>(null);
  const [itemForm, setItemForm] = useState<{ draft: ItemDraft; editingId: string | null } | null>(null);
  const [automationForm, setAutomationForm] = useState<{ draft: AutomationDraft; editingId: string | null } | null>(null);
  const [deleteAutomation, setDeleteAutomation] = useState<Automation | null>(null);

  const visibleItems = useMemo(() => snapshot.items.filter((it) => !it.hidden &&
    (section === 'all' || section === 'overview' || it.section === section)
    && (statusFilter === 'all' || it.status === statusFilter)
    && (query === '' || `${it.title} ${it.description ?? ''}`.includes(query)),
  ), [snapshot, section, statusFilter, query]);

  const sectionCount = (id: SectionId): number => id === 'automation' ? snapshot.automations.length
    : id === 'overview' || id === 'resources' ? snapshot.items.filter((i) => !i.hidden).length
    : snapshot.items.filter((i) => !i.hidden && (id === 'all' || i.section === id)).length;
  // 数据接入点 2：检查更新。直连失败时改走「请 Muse 代查并回写」通道。
  const onCheckUpdate = async () => setUpdate(await checkForUpdate(update, fetch));
  // 数据接入点 3：立即更新。把指令交给用户自己的 Muse 执行，确认后回写版本号。
  const onUpgradeNow = () => { /* spawnTask(buildUpgradeInstruction(update)) */ void buildUpgradeInstruction(update); };
  // 数据接入点 4：自动化启停。mine 落实到真实定时任务并回写；builtin/system 只读。
  const onToggleAutomation = (_a: Automation, _enabled: boolean) => { /* 落实后刷新 snapshot */ };
  // 数据接入点 5：条目增删改/置顶/删除。真实实现调用 server/actions.ts 对应动作，
  // 成功后用返回的 snapshot 刷新；删除 scope 区分仅面板移除 / 同时删除真实记忆。
  const applyItems = (items: PanelItem[]) => setSnapshot((snap) => ({ ...snap, items }));
  const onSubmitItem = (draft: ItemDraft) => {
    const sectionOf = (kind: ItemDraft['kind']): SectionId =>
      kind === 'memory' || kind === 'file' ? 'memory' : 'spaces';
    if (itemForm?.editingId) {
      applyItems(snapshot.items.map((it) => it.id === itemForm.editingId
        ? { ...it, title: draft.title, description: draft.description || undefined,
            status: draft.status, progressPercent: draft.progressPercent ?? undefined,
            dueDate: draft.dueDate || undefined }
        : it));
    } else {
      applyItems([...snapshot.items, {
        id: `manual-${Date.now()}`, kind: draft.kind, title: draft.title,
        description: draft.description || undefined, status: draft.status,
        section: sectionOf(draft.kind),
        progressPercent: draft.progressPercent ?? undefined, dueDate: draft.dueDate || undefined,
      }]);
    }
    setItemForm(null);
  };
  const onTogglePin = (item: PanelItem) =>
    applyItems(snapshot.items.map((it) => it.id === item.id ? { ...it, pinned: !it.pinned } : it));
  const onHideItem = (item: PanelItem) => applyItems(snapshot.items.map((it) => it.id === item.id ? { ...it, hidden: true } : it));
  const onRestoreHidden = () => applyItems(snapshot.items.map((it) => ({ ...it, hidden: false })));
  const onToggleComplete = (item: PanelItem) => applyItems(snapshot.items.map((it) => it.id === item.id
    ? { ...it, status: it.status === 'completed' ? 'in_progress' : 'completed' } : it));
  const onDeleteItem = (item: PanelItem, _scope: DeleteScope) => {
    applyItems(snapshot.items.filter((it) => it.id !== item.id));
    setDeleteTarget(null); setDetailItem(null);
  };
  // 数据接入点 6：自动化创建/编辑/删除。新建先标待生效，落实确认后回写（见 CONTRACT.md）。
  const onSubmitAutomation = (draft: AutomationDraft) => {
    const scheduleLabel = draft.frequency === 'daily' ? `每天 ${draft.time}`
      : draft.frequency === 'weekly' ? `每周 ${draft.time}` : `每 ${draft.intervalHours} 小时`;
    setSnapshot((snap) => ({
      ...snap,
      automations: automationForm?.editingId
        ? snap.automations.map((a) => a.id === automationForm.editingId
            ? { ...a, name: draft.name, description: draft.instruction, scheduleLabel, pendingActivation: true }
            : a)
        : [...snap.automations, {
            id: `auto-manual-${Date.now()}`, name: draft.name, description: draft.instruction,
            category: 'mine' as const, enabled: draft.enabled, scheduleLabel, pendingActivation: true,
          }],
    }));
    setAutomationForm(null);
  };
  const onDeleteAutomation = (a: Automation) => {
    setSnapshot((snap) => ({ ...snap, automations: snap.automations.filter((x) => x.id !== a.id) }));
    setDeleteAutomation(null);
  };
  const switchSection = (id: SectionId) => { setSection(id); setPage(1); setStatusFilter('all'); };
  // 数据接入点 7：手动刷新。重新盘点全景数据并实测磁盘/工作区后刷新 snapshot/metrics。
  const onRefresh = () => setSnapshot((snap) => ({ ...snap, snapshotAt: new Date().toISOString() }));

  return (
    <div>
      {/* 两行顶部：第一行标题/版本徽标/快照时间/刷新/添加，第二行两行摘要 */}
      <header className="topbar">
        <div className="topbar-row">
          <div className="nav-title">我的资源</div>
          <button className={`version-badge${update.hasUpdate ? ' has-update' : ''}`}
            onClick={() => setShowUpdate(true)}>
            {update.hasUpdate ? `有新版本 ${update.latestVersion}` : `v${update.currentVersion}`}
          </button>
          <span className="snapshot-time">全景快照更新于 {snapshot.snapshotAt.slice(5, 16).replace('T', ' ')}</span>
          <span className="topbar-actions">
            <button className="btn btn-ghost topbar-btn" onClick={onRefresh} aria-label="刷新">
              ⟳<span className="btn-label"> 刷新</span></button>
            <button className="btn btn-primary topbar-btn"
              onClick={() => setItemForm({ draft: emptyDraft(), editingId: null })} aria-label="添加">
              ＋<span className="btn-label"> 添加</span></button>
          </span>
        </div>
        <div className="summary-lines">
          {(snapshot.summaryLines ?? [snapshot.summary]).map((line) => (
            <p key={line} className="summary">{line}</p>
          ))}
        </div>
      </header>

      <main className="panel">
        {section === 'overview' && !query && (
          <KpiCards snapshot={snapshot} metrics={metrics}
            onFilterAutomation={(enabled) => { setSection('automation'); setStatusFilter(enabled ? 'enabled' : 'disabled'); setPage(1); }} />
        )}

        {/* 粘性工具栏：标签页 + 搜索 */}
        <div className="toolbar">
          <nav className="nav-tabs" aria-label="分区">
            {SECTIONS.map((s) => (
              <button key={s.id} className={`nav-tab${section === s.id ? ' active' : ''}`}
                onClick={() => switchSection(s.id)}>
                <span className="nav-icon" aria-hidden>{s.icon}</span>
                <span className="nav-label">{s.label}</span><span className="nav-short">{s.short}</span>
                <span className="nav-badge">{sectionCount(s.id)}</span>
              </button>
            ))}
          </nav>
          <input className="nav-search" placeholder="搜索空间、项目、技能、连接器…"
            value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} />
        </div>

        {section === 'overview' && !query && (
          <>
            <OverviewPanels snapshot={snapshot} onOpenItem={setDetailItem} onJump={switchSection} />
            <DistributionPanel items={snapshot.items} onPickStatus={(st) => { setSection('all'); setStatusFilter(st); setPage(1); }} />
            <ReferenceProjects items={snapshot.items} onOpen={setDetailItem} />
            <WidgetPreview snapshot={snapshot} metrics={metrics} onJump={switchSection} />
          </>
        )}
        {section === 'resources' && !query && <ResourcesPanel metrics={metrics} snapshot={snapshot} />}

        {section === 'overview' && !query ? null : section === 'automation'
          ? <AutomationSection automations={snapshot.automations} onToggle={onToggleAutomation}
              onCreate={() => setAutomationForm({ draft: emptyAutomationDraft(), editingId: null })}
              onEdit={(a) => setAutomationForm({
                draft: { ...emptyAutomationDraft(), name: a.name, instruction: a.description, enabled: a.enabled },
                editingId: a.id,
              })}
              onDelete={setDeleteAutomation} />
          : (
            <>
              <div className="section-head">
                <h2 className="section-title">
                  {SECTIONS.find((x) => x.id === section)?.label}
                  <span className="count">{visibleItems.length} 条</span>
                </h2>
                <button className="btn btn-primary"
                  onClick={() => setItemForm({ draft: emptyDraft(), editingId: null })}>＋ 添加</button>
              </div>
              {section === 'all' && !query && <>
                <DistributionPanel items={snapshot.items} onPickStatus={(st) => { setStatusFilter(st); setPage(1); }} />
                <ReferenceProjects items={snapshot.items} onOpen={setDetailItem} />
              </>}
              {snapshot.items.some((i) => i.hidden) && (
                <button className="btn btn-ghost" onClick={onRestoreHidden}>
                  恢复已隐藏（{snapshot.items.filter((i) => i.hidden).length}）</button>
              )}
              <StatusFilters items={visibleItems} value={statusFilter}
                onChange={(v) => { setStatusFilter(v); setPage(1); }} />
              {visibleItems.length === 0
                ? <EmptyState title="这里还没有条目" hint="添加第一条，或换个搜索词 / 状态筛选看看。"
                    actionLabel="添加条目"
                    onAction={() => setItemForm({ draft: emptyDraft(), editingId: null })} />
                : (
                  <>
                    <div className="list-grid">
                      {paginate(visibleItems, page).map((it) => (
                        <ItemCard key={it.id} item={it} onOpen={setDetailItem} onTogglePin={onTogglePin}
                          onDelete={setDeleteTarget} onHide={onHideItem} onToggleComplete={onToggleComplete} />
                      ))}
                    </div>
                    <Pagination page={page} total={visibleItems.length} onChange={setPage} />
                  </>
                )}
            </>
          )}
      </main>

      {showUpdate && (
        <UpdateDialog state={update} onClose={() => setShowUpdate(false)}
          onCheck={onCheckUpdate} onUpgrade={onUpgradeNow}
          onIgnore={() => update.latestVersion && setUpdate(ignoreVersion(update, update.latestVersion))} />
      )}
      {deleteTarget && (
        <DeleteConfirmDialog item={deleteTarget} onClose={() => setDeleteTarget(null)}
          onConfirm={(scope) => onDeleteItem(deleteTarget, scope)} />
      )}
      {detailItem && (
        <ItemDetailDialog item={detailItem} onClose={() => setDetailItem(null)}
          onEdit={(it) => { setDetailItem(null); setItemForm({ draft: draftFromItem(it), editingId: it.id }); }}
          onTogglePin={(it) => { onTogglePin(it); setDetailItem({ ...it, pinned: !it.pinned }); }}
          onDelete={(it) => { setDetailItem(null); setDeleteTarget(it); }} />
      )}
      {itemForm && (
        <ItemFormDialog initial={itemForm.draft} editing={itemForm.editingId != null}
          onClose={() => setItemForm(null)} onSubmit={onSubmitItem} />
      )}
      {automationForm && (
        <AutomationFormDialog initial={automationForm.draft} editing={automationForm.editingId != null}
          onClose={() => setAutomationForm(null)} onSubmit={onSubmitAutomation} />
      )}
      {deleteAutomation && (
        <DeleteConfirmDialog
          item={{ id: deleteAutomation.id, kind: 'automation', title: deleteAutomation.name,
            status: 'enabled', section: 'automation' }}
          onClose={() => setDeleteAutomation(null)}
          onConfirm={() => onDeleteAutomation(deleteAutomation)} />
      )}
    </div>
  );
}

function KpiCards({ snapshot, metrics, onFilterAutomation }: {
  snapshot: PanelSnapshot; metrics: ResourceMetrics; onFilterAutomation: (enabled: boolean) => void;
}) {
  const c = snapshot.counts;
  const mem = metrics.memory;
  const autoTotal = c.automationsMine + c.automationsBuiltin + c.automationsSystem;
  return (
    <section className="kpi-grid">
      <div className="card">
        <h3><span className="kpi-title"><span className="item-icon kpi-icon" aria-hidden>🖥</span>计算与存储</span> <span className="chip ok">运行中</span></h3>
        <div style={{ display: 'flex', gap: 16, alignItems: 'center', marginTop: 12 }}>
          <div className="ring" style={{ '--pct': mem.usedPercentOfEffective } as React.CSSProperties}>
            <div>{mem.usedPercentOfEffective}%</div>
          </div>
          <div>
            <div>CPU 负载 {metrics.cpu.load1.toFixed(2)} / {metrics.cpu.cores} 核</div>
            <div className="metric-sub">内存已用（有效内存口径）</div>
            <div className="metric-sub">
              {fmtGB(mem.effectiveTotalBytes - mem.availableBytes)} / 有效 {fmtGB(mem.effectiveTotalBytes)}
              · Balloon 预留 {fmtGB(mem.balloonReservedBytes)}
            </div>
            <div className="bar" style={{ marginTop: 8 }}><i style={{ width: `${mem.usedPercentOfEffective}%` }} /></div>
            <div className="metric-sub">
              磁盘可用（快照实测）{metrics.disk.measuredHomeVolume ? fmtGB(metrics.disk.measuredHomeVolume.availableBytes) : '暂无数据'}
              · 工作区（{metrics.disk.workspaceScopeLabel}）{fmtMB(metrics.disk.workspaceBytes)}
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <h3><span className="kpi-title"><span className="item-icon kpi-icon" aria-hidden>▦</span>内容与项目</span> <span className="chip">{c.trackedProjects} 项进行中</span></h3>
        <div className="metric">{c.spaces + c.trackedProjects + c.userGoals + c.tasks + c.fileEntries + c.memoryEntries}
          <span className="metric-sub"> 条记录（条目口径）</span></div>
        <div className="segment-bar" style={{ marginTop: 10 }} aria-label="内容分类构成">
          <i style={{ flex: Math.max(1, c.spaces + c.trackedProjects), background: '#38BDF8' }} />
          <i style={{ flex: Math.max(1, c.memoryEntries), background: '#2DD4BF' }} />
          <i style={{ flex: Math.max(1, c.fileEntries), background: '#A78BFA' }} />
          <i style={{ flex: Math.max(1, c.tasks + c.userGoals), background: '#FBBF24' }} />
        </div>
        <div className="metric-sub">
          空间 {c.spaces} · 跟踪项 {c.trackedProjects} · 用户目标 {c.userGoals} · 任务 {c.tasks}
          · 文件条目 {c.fileEntries} · 记忆条目 {c.memoryEntries} · 参考项目 {c.referenceProjects}
        </div>
      </div>

      <div className="card">
        <h3><span className="kpi-title"><span className="item-icon kpi-icon" aria-hidden>✦</span>能力中心</span> <span className="chip ok">已连接 {c.connectedServices}</span></h3>
        <div style={{ display: 'flex', gap: 24 }}>
          <div><div className="metric">{c.skills}</div><div className="metric-sub">个技能</div></div>
          <div><div className="metric">{c.connectors}</div><div className="metric-sub">个连接器</div></div>
        </div>
        <div className="segment-bar" style={{ marginTop: 10 }} aria-label="能力分类构成">
          <i style={{ flex: Math.max(1, c.skills), background: '#38BDF8' }} />
          <i style={{ flex: Math.max(1, c.connectors), background: '#A5C8E8' }} />
          <i style={{ flex: Math.max(1, c.connectedServices), background: '#2DD4BF' }} />
        </div>
        <div className="metric-sub">技能 {c.skills} · 连接器 {c.connectors} · 已连接 {c.connectedServices} · 自定义技能 {c.customSkills} · 自定义连接器 {c.customConnectors}</div>
      </div>

      <div className="card">
        <h3><span className="kpi-title"><span className="item-icon kpi-icon" aria-hidden>◷</span>自动化</span> <span className="chip">{autoTotal} 个运行中</span></h3>
        <div className="metric">{c.automationsMine}<span className="metric-sub"> 个我的自动化</span></div>
        {/* 可点击筛选行，不是假开关 */}
        <button className="filter-row" onClick={() => onFilterAutomation(true)}>
          <span className="dot" />已启用<span className="count">{autoTotal}</span>
        </button>
        <button className="filter-row off" onClick={() => onFilterAutomation(false)}>
          <span className="dot" />已停用<span className="count">0</span>
        </button>
        <div className="segment-bar" style={{ marginTop: 10 }} aria-label="自动化分类构成">
          <i style={{ flex: Math.max(1, c.automationsMine), background: '#38BDF8' }} />
          <i style={{ flex: Math.max(1, c.automationsBuiltin), background: '#A78BFA' }} />
          <i style={{ flex: Math.max(1, c.automationsSystem), background: '#A5C8E8' }} />
        </div>
        <div className="metric-sub">我的 {c.automationsMine} · 内置 {c.automationsBuiltin} · 系统 {c.automationsSystem}（共 {autoTotal} 个）</div>
      </div>
    </section>
  );
}

function StatusFilters({ items, value, onChange }: {
  items: PanelItem[]; value: string; onChange: (v: string) => void;
}) {
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    items.forEach((it) => { if (it.status !== 'empty') m.set(it.status, (m.get(it.status) ?? 0) + 1); });
    return [...m.entries()];
  }, [items]);
  return (
    <div className="status-filters">
      <button className={`chip${value === 'all' ? ' ok' : ''}`} onClick={() => onChange('all')}>全部状态</button>
      {counts.map(([status, n]) => (
        <button key={status} className={`chip${value === status ? ' ok' : ''}`}
          onClick={() => onChange(status)}>{STATUS_LABEL[status] ?? status} {n}</button>
      ))}
    </div>
  );
}

const KIND_ICON: Record<string, string> = {
  space: '▦', project: '◆', goal: '🎯', task: '✓', memory: '🧠', file: '🗂',
  skill: '✦', connector: '🔌', automation: '◷', device: '📱', reference: '🔗',
};
function ItemCard({ item, onOpen, onTogglePin, onDelete, onHide, onToggleComplete }: {
  item: PanelItem; onOpen: (it: PanelItem) => void;
  onTogglePin: (it: PanelItem) => void; onDelete: (it: PanelItem) => void;
  onHide: (it: PanelItem) => void; onToggleComplete: (it: PanelItem) => void;
}) {
  return (
    <article className="card item-card compact-row" onClick={() => onOpen(item)}>
      <div className="item-icon" aria-hidden>{KIND_ICON[item.kind] ?? '✦'}</div>
      <div className="item-main">
        <div className="item-title">{item.title}
          <span className="chip">{STATUS_LABEL[item.status] ?? item.status}</span></div>
        {item.description && <p className="item-desc desc">{item.description}</p>}
        {item.meta && <div className="item-meta">{Object.entries(item.meta).map(([k, v]) => `${k} ${v}`).join(' · ')}</div>}
        {item.progressPercent != null && (
          <div className="bar" style={{ marginTop: 8 }}><i style={{ width: `${item.progressPercent}%` }} /></div>
        )}
      </div>
      <div className="item-actions" onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn" title="置顶" onClick={() => onTogglePin(item)}>
          {item.pinned ? '取消置顶' : '置顶'}</button>
        {(item.kind === 'goal' || item.kind === 'task' || item.kind === 'project') && (
          <button className="icon-btn" onClick={() => onToggleComplete(item)}>
            {item.status === 'completed' ? '标记进行中' : '标记完成'}</button>
        )}
        <button className="icon-btn" onClick={() => onHide(item)}>隐藏</button>
        <button className="icon-btn danger" onClick={() => onDelete(item)}>删除</button>
      </div>
    </article>
  );
}

function AutomationSection({ automations, onToggle, onCreate, onEdit, onDelete }: {
  automations: Automation[]; onToggle: (a: Automation, enabled: boolean) => void;
  onCreate: () => void; onEdit: (a: Automation) => void; onDelete: (a: Automation) => void;
}) {
  const groups: { key: Automation['category']; title: string; note?: string }[] = [
    { key: 'mine', title: '我的自动化' },
    { key: 'builtin', title: '内置自动化（非用户创建）', note: '心跳检查、功能导览等 Muse 内置任务，单独列在这里。' },
    { key: 'system', title: '系统自动化', note: '系统任务成组展示，可展开逐项查看。' },
  ];
  return (
    <section>
      <div className="section-head">
        <h2 className="section-title">自动化<span className="count">{automations.length} 条</span></h2>
        <button className="btn btn-primary" onClick={onCreate}>＋ 新建自动化</button>
      </div>
      <p className="desc" style={{ color: 'var(--text-secondary)' }}>
        在这里新建自动化：保存后先标「待生效」，Muse 会把它落实为真实定时任务并回写确认，之后状态变为已启用/已停用。
      </p>
      {groups.map((g) => {
        const list = automations.filter((a) => a.category === g.key);
        return (
          <div key={g.key}>
            <h2 className="section-title">{g.title}<span className="count">{list.length} 条</span></h2>
            {g.note && <p className="desc" style={{ color: 'var(--text-secondary)' }}>{g.note}</p>}
            {list.length === 0
              ? (g.key === 'mine'
                  ? <EmptyState title="还没有你创建的自动化" hint="点「新建自动化」，填名称、执行内容和频率即可。"
                      actionLabel="新建自动化" onAction={onCreate} />
                  : <EmptyState title="暂无此类自动化" />)
              : (
                <div className="list-grid">
                  {list.map((a) => (
                    <AutomationCard key={a.id} automation={a} onToggle={onToggle}
                      onEdit={onEdit} onDelete={onDelete} />
                  ))}
                </div>
              )}
          </div>
        );
      })}
    </section>
  );
}

function AutomationCard({ automation: a, onToggle, onEdit, onDelete }: {
  // 系统成组项可展开逐项查看（groupLabel/groupId）
  automation: Automation; onToggle: (a: Automation, enabled: boolean) => void;
  onEdit: (a: Automation) => void; onDelete: (a: Automation) => void;
}) {
  const readOnly = a.category !== 'mine';
  const [expanded, setExpanded] = useState(false);
  return (
    <article className="card item-card">
      <div className="item-icon" aria-hidden>◷</div>
      <div className="item-main">
        <div className="item-title">{a.name}
          <span className="chip ok">{a.pendingActivation ? '待生效' : a.enabled ? '已启用' : '已停用'}</span>
        </div>
        <p className="item-desc desc">{a.description}</p>
        <div className="item-meta">自动化 · {a.scheduleLabel} · 定时任务
          {a.nextRunAt && <> · 下次运行 {a.nextRunAt.slice(5, 16).replace('T', ' ')}</>}
          {readOnly && <span className="readonly-tag"> · 🔒 系统托管 · 只读</span>}
        </div>
        {a.groupLabel && (
          <>
            <button className="icon-btn" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              {expanded ? '收起明细' : `展开逐项查看（${a.groupLabel}）`}</button>
            {expanded && <div className="group-detail metric-sub">
              {a.groupLabel}：成组系统任务逐项列出（示例），每项只读、不可操作。</div>}
          </>
        )}
      </div>
      {!readOnly && (
        <div className="item-actions">
          <button className="icon-btn" onClick={() => onEdit(a)}>编辑</button>
          <button className="icon-btn danger" onClick={() => onDelete(a)}>删除</button>
        </div>
      )}
      <label className={`switch${readOnly ? ' readonly' : ''}`} title={readOnly ? '系统托管，只读' : '启用/停用'}>
        <input type="checkbox" checked={a.enabled} disabled={readOnly}
          onChange={(e) => onToggle(a, e.target.checked)} />
        <span className="track" />
      </label>
    </article>
  );
}

function UpdateDialog({ state, onClose, onCheck, onUpgrade, onIgnore }: {
  state: UpdateState; onClose: () => void; onCheck: () => void; onUpgrade: () => void;
  onIgnore: () => void;
}) {
  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog" role="dialog" aria-label="面板更新" onClick={(e) => e.stopPropagation()}>
        <div className="dialog-head">
          <div className="item-icon" aria-hidden>⬇</div>
          <h2>面板更新</h2>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">✕</button>
        </div>

        <div className="version-cards">
          <div className="version-card"><div className="label">当前版本</div><div className="value">{state.currentVersion}</div></div>
          <div className="version-card"><div className="label">仓库最新</div><div className="value">{state.latestVersion ?? '—'}</div></div>
          <div className="version-card"><div className="label">上次检查</div>
            <div className="value">{state.lastCheckedAt ? state.lastCheckedAt.slice(5, 16).replace('T', ' ') : '—'}</div></div>
        </div>

        <div className="status-line">
          <span className="status-dot" />
          <span className="desc">{state.hasUpdate
            ? `有新版本 ${state.latestVersion}，可查看更新日志后一键升级。`
            : '已是最新版本。更新只在你点击「检查更新」时手动检查，不会自动更新。'}</span>
        </div>
        {state.error && (
          <p className="desc" role="alert">{state.error}</p>
        )}
        {state.hasUpdate && state.changelogExcerpt && (
          <pre className="desc" style={{ whiteSpace: 'pre-wrap', font: 'var(--font-body)' }}>{state.changelogExcerpt}</pre>
        )}

        <div className="dialog-actions">
          {state.hasUpdate
            ? <button className="btn btn-primary" onClick={onUpgrade} disabled={state.upgrading}>
                {state.upgrading ? '更新中…' : '立即更新'}</button>
            : <button className="btn btn-primary" onClick={onCheck}>⟳ 检查更新</button>}
          {state.hasUpdate && <button className="btn btn-ghost" onClick={onIgnore}>忽略此版本</button>}
          <a className="btn btn-link" href="https://github.com/LingJunAI/muse_manage" target="_blank" rel="noreferrer">模板仓库 ↗</a>
        </div>


        <p className="footnote desc">更新源是公开模板仓库 LingJunAI/muse_manage，只读取版本号与更新日志，不发送任何用户数据。</p>
      </div>
    </div>
  );
}
