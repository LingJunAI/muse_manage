/**
 * Muse 全景管理面板 · 参考实现（脱敏）
 * 结构：导航置顶 → 中间四张指标卡 → 下方逐项列表。
 * 安装方 Muse：保留结构、命名与样式，把标注「数据接入点」处
 * 换成你自己的数据读取/写入；示例数据见 mockData.ts。
 */
import { useMemo, useState } from 'react';
import './styles.css';
import type {
  Automation, PanelItem, PanelSnapshot, ResourceMetrics, SectionId, UpdateState,
} from './types';
import { mockMetrics, mockSnapshot, mockUpdateState } from './mockData';
import { buildUpgradeInstruction, checkForUpdate, ignoreVersion } from './updateCheck';

const SECTIONS: { id: SectionId; label: string }[] = [
  { id: 'overview', label: '总览' },
  { id: 'resources', label: '资源' },
  { id: 'spaces', label: '空间与项目' },
  { id: 'memory', label: '记忆与文件' },
  { id: 'capabilities', label: '能力中心' },
  { id: 'automation', label: '自动化' },
  { id: 'all', label: '全部' },
];

const fmtGB = (bytes: number) => `${(bytes / 1024 ** 3).toFixed(2)} GB`;
const fmtMB = (bytes: number) => `${Math.round(bytes / 1024 ** 2)} MB`;

export default function App() {
  // 数据接入点 1：初始数据。真实实现从面板存储读取 snapshot/metrics/updateState。
  const [snapshot] = useState<PanelSnapshot>(mockSnapshot);
  const [metrics] = useState<ResourceMetrics>(mockMetrics);
  const [update, setUpdate] = useState<UpdateState>(mockUpdateState);
  const [section, setSection] = useState<SectionId>('overview');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [showUpdate, setShowUpdate] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PanelItem | null>(null);

  const visibleItems = useMemo(() => snapshot.items.filter((it) =>
    (section === 'all' || section === 'overview' || it.section === section)
    && (statusFilter === 'all' || it.status === statusFilter)
    && (query === '' || `${it.title} ${it.description ?? ''}`.includes(query)),
  ), [snapshot, section, statusFilter, query]);

  // 数据接入点 2：检查更新。直连失败时改走「请 Muse 代查并回写」通道。
  const onCheckUpdate = async () => setUpdate(await checkForUpdate(update, fetch));
  // 数据接入点 3：立即更新。把指令交给用户自己的 Muse 执行，确认后回写版本号。
  const onUpgradeNow = () => { /* spawnTask(buildUpgradeInstruction(update)) */ void buildUpgradeInstruction(update); };
  // 数据接入点 4：自动化启停。mine 落实到真实定时任务并回写；builtin/system 只读。
  const onToggleAutomation = (_a: Automation, _enabled: boolean) => { /* 落实后刷新 snapshot */ };
  // 数据接入点 5：记忆删除。scope 区分仅面板移除 / 同时删除真实记忆。
  const onDeleteMemory = (_item: PanelItem, _scope: 'panel_only' | 'real') => setDeleteTarget(null);

  return (
    <div>
      <header className="nav">
        <div className="nav-title">我的资源</div>
        <nav className="nav-tabs">
          {SECTIONS.map((s) => (
            <button key={s.id} className={`nav-tab${section === s.id ? ' active' : ''}`}
              onClick={() => setSection(s.id)}>{s.label}</button>
          ))}
        </nav>
        <input className="nav-search" placeholder="搜索空间、项目、技能、连接器…"
          value={query} onChange={(e) => setQuery(e.target.value)} />
        <button className={`version-badge${update.hasUpdate ? ' has-update' : ''}`}
          onClick={() => setShowUpdate(true)}>
          {update.hasUpdate ? `有新版本 ${update.latestVersion}` : `v${update.currentVersion}`}
        </button>
      </header>

      <main className="panel">
        <p className="summary">{snapshot.summary}</p>
        <KpiCards snapshot={snapshot} metrics={metrics}
          onFilterAutomation={(enabled) => { setSection('automation'); setStatusFilter(enabled ? 'enabled' : 'disabled'); }} />

        {section === 'automation'
          ? <AutomationSection automations={snapshot.automations} onToggle={onToggleAutomation} />
          : (
            <>
              <StatusFilters items={visibleItems} value={statusFilter} onChange={setStatusFilter} />
              <div className="list-grid">
                {visibleItems.map((it) => (
                  <ItemCard key={it.id} item={it} onDelete={it.kind === 'memory' ? setDeleteTarget : undefined} />
                ))}
              </div>
            </>
          )}
      </main>

      {showUpdate && (
        <UpdateDialog state={update} onClose={() => setShowUpdate(false)}
          onCheck={onCheckUpdate} onUpgrade={onUpgradeNow}
          onIgnore={() => update.latestVersion && setUpdate(ignoreVersion(update, update.latestVersion))}
          onAutoUpgrade={(v) => setUpdate({ ...update, autoUpgrade: v })} />
      )}
      {deleteTarget && (
        <DeleteMemoryDialog item={deleteTarget} onClose={() => setDeleteTarget(null)}
          onConfirm={(scope) => onDeleteMemory(deleteTarget, scope)} />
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
        <h3>计算与存储 <span className="chip ok">运行中</span></h3>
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
            <div className="metric-sub">
              磁盘可用（快照实测）{metrics.disk.measuredHomeVolume ? fmtGB(metrics.disk.measuredHomeVolume.availableBytes) : '暂无数据'}
              · 工作区（{metrics.disk.workspaceScopeLabel}）{fmtMB(metrics.disk.workspaceBytes)}
            </div>
          </div>
        </div>
      </div>

      <div className="card">
        <h3>内容与项目 <span className="chip">{c.trackedProjects} 项进行中</span></h3>
        <div className="metric">{c.spaces + c.trackedProjects + c.userGoals + c.tasks + c.fileEntries + c.memoryEntries}
          <span className="metric-sub"> 条记录（条目口径）</span></div>
        <div className="metric-sub">
          空间 {c.spaces} · 跟踪项 {c.trackedProjects} · 用户目标 {c.userGoals} · 任务 {c.tasks}
          · 文件条目 {c.fileEntries} · 记忆条目 {c.memoryEntries}
        </div>
      </div>

      <div className="card">
        <h3>能力中心 <span className="chip ok">已连接 {c.connectedServices}</span></h3>
        <div style={{ display: 'flex', gap: 24 }}>
          <div><div className="metric">{c.skills}</div><div className="metric-sub">个技能</div></div>
          <div><div className="metric">{c.connectors}</div><div className="metric-sub">个连接器</div></div>
        </div>
        <div className="metric-sub">自定义技能 {c.customSkills} · 自定义连接器 {c.customConnectors}</div>
      </div>

      <div className="card">
        <h3>自动化 <span className="chip">{autoTotal} 个运行中</span></h3>
        <div className="metric">{c.automationsMine}<span className="metric-sub"> 个我的自动化</span></div>
        {/* 可点击筛选行，不是假开关 */}
        <button className="filter-row" onClick={() => onFilterAutomation(true)}>
          <span className="dot" />已启用<span className="count">{autoTotal}</span>
        </button>
        <button className="filter-row off" onClick={() => onFilterAutomation(false)}>
          <span className="dot" />已停用<span className="count">0</span>
        </button>
        <div className="metric-sub">内置 {c.automationsBuiltin} · 系统 {c.automationsSystem}（共 {autoTotal} 个）</div>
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
        <button key={status} className="chip" onClick={() => onChange(status)}>{status} {n}</button>
      ))}
    </div>
  );
}

function ItemCard({ item, onDelete }: { item: PanelItem; onDelete?: (it: PanelItem) => void }) {
  return (
    <article className="card item-card">
      <div className="item-icon" aria-hidden>{item.kind === 'memory' ? '🧠' : item.kind === 'space' ? '▦' : '✦'}</div>
      <div className="item-main">
        <div className="item-title">{item.title} <span className="chip">{item.status}</span></div>
        {item.description && <p className="item-desc desc">{item.description}</p>}
        {item.meta && <div className="item-meta">{Object.entries(item.meta).map(([k, v]) => `${k} ${v}`).join(' · ')}</div>}
        {item.progressPercent != null && (
          <div className="bar" style={{ marginTop: 8 }}><i style={{ width: `${item.progressPercent}%` }} /></div>
        )}
      </div>
      <div className="item-actions">
        <button className="icon-btn" title="置顶">{item.pinned ? '取消置顶' : '置顶'}</button>
        {onDelete && <button className="icon-btn danger" onClick={() => onDelete(item)}>删除</button>}
      </div>
    </article>
  );
}

function AutomationSection({ automations, onToggle }: {
  automations: Automation[]; onToggle: (a: Automation, enabled: boolean) => void;
}) {
  const groups: { key: Automation['category']; title: string; note?: string }[] = [
    { key: 'mine', title: '我的自动化' },
    { key: 'builtin', title: '内置自动化（非用户创建）', note: '心跳检查、功能导览等 Muse 内置任务，单独列在这里。' },
    { key: 'system', title: '系统自动化', note: '系统任务成组展示，可展开逐项查看。' },
  ];
  return (
    <section>
      {groups.map((g) => {
        const list = automations.filter((a) => a.category === g.key);
        return (
          <div key={g.key}>
            <h2 className="section-title">{g.title}<span className="count">{list.length} 条</span></h2>
            {g.note && <p className="desc" style={{ color: 'var(--text-secondary)' }}>{g.note}</p>}
            <div className="list-grid">
              {list.map((a) => <AutomationCard key={a.id} automation={a} onToggle={onToggle} />)}
            </div>
          </div>
        );
      })}
    </section>
  );
}

function AutomationCard({ automation: a, onToggle }: {
  automation: Automation; onToggle: (a: Automation, enabled: boolean) => void;
}) {
  const readOnly = a.category !== 'mine';
  return (
    <article className="card item-card">
      <div className="item-icon" aria-hidden>◷</div>
      <div className="item-main">
        <div className="item-title">{a.name}
          <span className="chip ok">{a.pendingActivation ? '待生效' : a.enabled ? '已启用' : '已停用'}</span>
        </div>
        <p className="item-desc desc">{a.description}</p>
        <div className="item-meta">自动化 · {a.scheduleLabel} · 定时任务
          {readOnly && <span className="readonly-tag"> · 🔒 系统托管 · 只读</span>}
        </div>
      </div>
      <label className={`switch${readOnly ? ' readonly' : ''}`} title={readOnly ? '系统托管，只读' : '启用/停用'}>
        <input type="checkbox" checked={a.enabled} disabled={readOnly}
          onChange={(e) => onToggle(a, e.target.checked)} />
        <span className="track" />
      </label>
    </article>
  );
}

function UpdateDialog({ state, onClose, onCheck, onUpgrade, onIgnore, onAutoUpgrade }: {
  state: UpdateState; onClose: () => void; onCheck: () => void; onUpgrade: () => void;
  onIgnore: () => void; onAutoUpgrade: (v: boolean) => void;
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
            : '已是最新版本。每天全景刷新时会自动检查模板仓库，打开面板时也会节流检查。'}</span>
        </div>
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

        <div className="setting-card">
          <div className="grow">
            <div className="item-title">自动升级</div>
            <p className="desc" style={{ color: 'var(--text-secondary)', margin: '4px 0 0' }}>
              默认关闭，只提示不自动改。开启后，每日全景刷新发现新版会自动升级并通知结果。
            </p>
          </div>
          <label className="switch">
            <input type="checkbox" checked={state.autoUpgrade} onChange={(e) => onAutoUpgrade(e.target.checked)} />
            <span className="track" />
          </label>
        </div>

        <p className="footnote desc">更新源是公开模板仓库 LingJunAI/muse_manage，只读取版本号与更新日志，不发送任何用户数据。</p>
      </div>
    </div>
  );
}

function DeleteMemoryDialog({ item, onClose, onConfirm }: {
  item: PanelItem; onClose: () => void; onConfirm: (scope: 'panel_only' | 'real') => void;
}) {
  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog" role="dialog" aria-label="删除记忆" onClick={(e) => e.stopPropagation()}>
        <div className="dialog-head"><h2>删除这条记忆？</h2>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">✕</button></div>
        <p className="desc">「{item.title}」请选择删除范围，两种方式作用不同：</p>
        <div className="dialog-actions" style={{ marginTop: 16 }}>
          <button className="btn btn-ghost" onClick={() => onConfirm('panel_only')}>仅从面板移除</button>
          <button className="btn btn-primary" onClick={() => onConfirm('real')}>同时删除真实记忆</button>
          <button className="btn btn-link" onClick={onClose}>取消</button>
        </div>
        <p className="footnote desc">仅从面板移除不会删除 Muse 的真实记忆；同时删除将真正忘记这条内容。</p>
      </div>
    </div>
  );
}
