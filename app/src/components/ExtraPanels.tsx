/**
 * 资源页仪表、类型/状态分布、参考项目、widget 小组件（与作者面板一致，不得省略）。
 * 分布图可点选筛选；资源口径标注 Balloon、磁盘配额/实测、实时采样 vs 快照时间。
 */
import type { PanelItem, PanelSnapshot, ResourceMetrics, SectionId } from '../types';
import { STATUS_LABEL } from './ItemDetailDialog';

const GB = (b: number) => `${(b / 1024 ** 3).toFixed(2)} GB`;
const MB = (b: number) => `${Math.round(b / 1024 ** 2)} MB`;
const COLORS = ['#38BDF8', '#2DD4BF', '#A78BFA', '#FBBF24', '#A5C8E8', '#F472B6', '#94A3B8'];
export const KIND_LABEL: Record<string, string> = {
  space: '空间', project: '项目', goal: '目标', task: '任务', memory: '记忆', file: '文件',
  skill: '技能', connector: '连接器', automation: '自动化', device: '设备', reference: '参考项目',
};

function Gauge({ label, pct, detail }: { label: string; pct: number; detail: string }) {
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  return (
    <div className="gauge-row">
      <div className="gauge-head"><span>{label}</span><strong>{p}%</strong></div>
      <div className="bar" role="progressbar" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100}>
        <i style={{ width: `${p}%` }} />
      </div>
      <div className="metric-sub">{detail}</div>
    </div>
  );
}

export function ResourcesPanel({ metrics, snapshot }: { metrics: ResourceMetrics; snapshot: PanelSnapshot }) {
  const m = metrics.memory; const d = metrics.disk;
  const diskPct = d.measuredHomeVolume ? (d.measuredHomeVolume.usedBytes / d.measuredHomeVolume.totalBytes) * 100 : 0;
  const swapPct = metrics.swap.totalBytes ? (metrics.swap.usedBytes / metrics.swap.totalBytes) * 100 : 0;
  return (
    <section className="card resources-panel">
      <h3>🖥 资源 <span className="chip ok">实时采样（每 10 秒）{metrics.sampledAt.slice(11, 19)}</span></h3>
      <p className="metric-sub">全景快照更新于 {snapshot.snapshotAt.slice(5, 16).replace('T', ' ')}（与实时采样区分）</p>
      <div className="resources-grid">
        <div className="ring" style={{ '--pct': m.usedPercentOfEffective } as React.CSSProperties}>
          <div>{m.usedPercentOfEffective}%</div>
        </div>
        <div>
          <Gauge label="有效内存占用" pct={m.usedPercentOfEffective}
            detail={`名义 ${GB(m.nominalTotalBytes)} · Balloon 预留 ${GB(m.balloonReservedBytes)}（不算占用）· 有效 ${GB(m.effectiveTotalBytes)} · 可用 ${GB(m.availableBytes)} · 应用 ${MB(m.appAnonymousBytes)} · 文件缓存 ${GB(m.fileCacheBytes)}`} />
          <Gauge label="CPU 负载（非利用率）" pct={(metrics.cpu.load1 / metrics.cpu.cores) * 100}
            detail={`${metrics.cpu.model} · ${metrics.cpu.cores} 核 · 负载 ${metrics.cpu.load1.toFixed(2)}/${metrics.cpu.load5.toFixed(2)}/${metrics.cpu.load15.toFixed(2)}`} />
          <Gauge label="磁盘（主目录卷 · 快照实测）" pct={diskPct}
            detail={d.measuredHomeVolume
              ? `总量 ${GB(d.measuredHomeVolume.totalBytes)} · 已用 ${MB(d.measuredHomeVolume.usedBytes)} · 可用 ${GB(d.measuredHomeVolume.availableBytes)} · 实测于 ${d.measuredHomeVolume.measuredAt.slice(5, 16).replace('T', ' ')}`
              : '暂无数据（未实测，不误报 0%）'} />
          <Gauge label="交换区" pct={swapPct} detail={`已用 ${MB(metrics.swap.usedBytes)} / ${GB(metrics.swap.totalBytes)}`} />
          <div className="metric-sub">
            面板可见卷配额 {GB(d.visibleVolume.totalBytes)}（可用 {GB(d.visibleVolume.availableBytes)}，不得冒充主目录卷）·
            工作区（{d.workspaceScopeLabel}）{MB(d.workspaceBytes)} · {d.workspaceFileCount.toLocaleString()} 个文件 ·
            空间目录单独统计 {MB(d.spacesBytes)}
          </div>
          <div className="metric-sub">
            主机 {metrics.host.hostname} · {metrics.host.os} · {metrics.host.arch} ·
            运行时长 {Math.floor(metrics.uptimeSeconds / 3600)} 小时 {Math.floor((metrics.uptimeSeconds % 3600) / 60)} 分
          </div>
        </div>
      </div>
    </section>
  );
}

/** 类型分布环形图 + 状态堆叠条，均可点选筛选。 */
export function DistributionPanel({ items, onPickStatus }: {
  items: PanelItem[]; onPickStatus: (status: string) => void;
}) {
  const real = items.filter((i) => i.status !== 'empty' && !i.hidden);
  const byKind = new Map<string, number>(); const byStatus = new Map<string, number>();
  real.forEach((i) => {
    byKind.set(i.kind, (byKind.get(i.kind) ?? 0) + 1);
    byStatus.set(i.status, (byStatus.get(i.status) ?? 0) + 1);
  });
  const kinds = [...byKind.entries()]; const statuses = [...byStatus.entries()];
  const total = Math.max(1, real.length);
  let acc = 0;
  const donut = kinds.map(([k, n], idx) => {
    const from = (acc / total) * 100; acc += n;
    return `${COLORS[idx % COLORS.length]} ${from}% ${(acc / total) * 100}%`;
  }).join(', ');
  return (
    <section className="card distribution-panel">
      <h3>📊 类型与状态分布 <span className="chip">{real.length} 条</span></h3>
      <div className="distribution-grid">
        <div className="donut" style={{ background: `conic-gradient(${donut})` }} role="img" aria-label="类型分布环形图">
          <div>{real.length}<span>条</span></div>
        </div>
        <div>
          <div className="legend">
            {kinds.map(([k, n], idx) => (
              <span key={k}><i style={{ background: COLORS[idx % COLORS.length] }} />{KIND_LABEL[k] ?? k} {n}</span>
            ))}
          </div>
          <div className="segment-bar stacked" role="img" aria-label="状态堆叠条">
            {statuses.map(([s, n], idx) => (
              <i key={s} title={`${STATUS_LABEL[s] ?? s} ${n}`}
                style={{ width: `${(n / total) * 100}%`, background: COLORS[(idx + 2) % COLORS.length] }} />
            ))}
          </div>
          <div className="legend">
            {statuses.map(([s, n]) => (
              <button key={s} className="chip chip-btn" onClick={() => onPickStatus(s)}>
                {STATUS_LABEL[s] ?? s} {n}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/** 参考项目：种子条目（GitHub 上接近的 Muse 面板项目），总览与全部展示。 */
export function ReferenceProjects({ items, onOpen }: {
  items: PanelItem[]; onOpen: (it: PanelItem) => void;
}) {
  const refs = items.filter((i) => i.kind === 'reference' && !i.hidden);
  if (refs.length === 0) return null;
  return (
    <section className="reference-panel">
      <h2 className="section-title">🔗 参考项目<span className="count">{refs.length} 个</span></h2>
      <div className="list-grid">
        {refs.map((it) => (
          <article key={it.id} className="card item-card compact-row" onClick={() => onOpen(it)}>
            <div className="item-icon" aria-hidden>🔗</div>
            <div className="item-main">
              <div className="item-title">{it.title}<span className="chip">参考项目</span></div>
              {it.description && <p className="item-desc desc">{it.description}</p>}
              {it.url
                ? <a className="ref-link" href={it.url} target="_blank" rel="noreferrer"
                    onClick={(e) => e.stopPropagation()}>{it.url} ↗</a>
                : <span className="item-meta">链接占位</span>}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

/** widget 小组件：环形进度 + 关键计数，一眼扫读（与作者面板小组件一致）。 */
export function WidgetPreview({ snapshot, metrics, onJump }: {
  snapshot: PanelSnapshot; metrics: ResourceMetrics; onJump: (s: SectionId) => void;
}) {
  const c = snapshot.counts;
  return (
    <section className="card widget-preview" aria-label="小组件预览">
      <div className="ring ring-sm" style={{ '--pct': metrics.memory.usedPercentOfEffective } as React.CSSProperties}>
        <div>{metrics.memory.usedPercentOfEffective}%</div>
      </div>
      <div className="widget-stats">
        <button onClick={() => onJump('spaces')}>空间 {c.spaces}</button>
        <button onClick={() => onJump('capabilities')}>技能 {c.skills} · 连接器 {c.connectors}</button>
        <button onClick={() => onJump('automation')}>我的自动化 {c.automationsMine}</button>
        <span>有效内存占用 · 实时采样</span>
      </div>
    </section>
  );
}
