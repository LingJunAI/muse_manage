/**
 * 总览双栏与分区速览（与作者面板一致，不得简化删除）。
 * - 最近活动：全部条目按 updatedAt（缺省 createdAt）倒序取最近 6 条；
 * - 需要关注：带 attentionReason 的条目 + 待生效/已停用的我的自动化；
 * - 分区速览：一行各分区计数，点击跳转到对应分区。
 * 数据全部由 snapshot 现算，不写死、不编造；无数据时如实显示空状态文案。
 */
import type { PanelItem, PanelSnapshot, SectionId } from '../types';
import { STATUS_LABEL } from './ItemDetailDialog';

export const SECTION_LABEL: Record<SectionId, string> = {
  overview: '总览', resources: '资源', spaces: '空间与项目', memory: '记忆与文件',
  capabilities: '能力中心', automation: '自动化', all: '全部',
};

const fmtTime = (iso?: string) => (iso ? iso.slice(5, 16).replace('T', ' ') : '—');
const activityTime = (it: PanelItem) => it.updatedAt ?? it.createdAt ?? '';

export function recentActivity(snapshot: PanelSnapshot, limit = 6): PanelItem[] {
  return [...snapshot.items]
    .filter((it) => it.status !== 'empty')
    .sort((a, b) => activityTime(b).localeCompare(activityTime(a)))
    .slice(0, limit);
}

export interface AttentionEntry {
  id: string; title: string; reason: string;
  level: 'warn' | 'danger' | 'info'; section: SectionId; item?: PanelItem;
}

export function attentionEntries(snapshot: PanelSnapshot): AttentionEntry[] {
  const fromItems: AttentionEntry[] = snapshot.items
    .filter((it) => it.attentionReason)
    .map((it) => ({
      id: `att-${it.id}`, title: it.title, reason: it.attentionReason as string,
      level: it.attentionLevel ?? 'warn', section: it.section, item: it,
    }));
  const fromAutomations: AttentionEntry[] = snapshot.automations
    .filter((a) => a.category === 'mine' && (a.pendingActivation || !a.enabled))
    .map((a) => ({
      id: `att-${a.id}`, title: a.name,
      reason: a.pendingActivation ? '自动化待生效，等待落实为真实定时任务' : '我的自动化已停用',
      level: a.pendingActivation ? 'warn' as const : 'info' as const, section: 'automation' as SectionId,
    }));
  return [...fromItems, ...fromAutomations];
}

export default function OverviewPanels({ snapshot, onOpenItem, onJump }: {
  snapshot: PanelSnapshot;
  onOpenItem: (it: PanelItem) => void;
  onJump: (section: SectionId) => void;
}) {
  const recent = recentActivity(snapshot);
  const attention = attentionEntries(snapshot);
  const c = snapshot.counts;
  const overview: { section: SectionId; label: string; count: number }[] = [
    { section: 'resources', label: '资源', count: c.spaces },
    { section: 'spaces', label: '空间与项目', count: c.spaces + c.trackedProjects + c.userGoals + c.tasks },
    { section: 'memory', label: '记忆与文件', count: c.memoryEntries + c.fileEntries },
    { section: 'capabilities', label: '能力中心', count: c.skills + c.connectors },
    { section: 'automation', label: '自动化', count: c.automationsMine + c.automationsBuiltin + c.automationsSystem },
    { section: 'all', label: '全部', count: snapshot.items.filter((it) => it.status !== 'empty').length + snapshot.automations.length },
  ];
  return (
    <>
      <section className="overview-grid" aria-label="最近活动与需要关注">
        <div className="card overview-panel">
          <h3>最近活动<span className="chip">按更新时间</span></h3>
          {recent.length === 0
            ? <p className="desc overview-empty">暂无活动记录。</p>
            : (
              <ul className="activity-list">
                {recent.map((it) => (
                  <li key={it.id}>
                    <button className="activity-row" onClick={() => onOpenItem(it)}>
                      <span className="activity-main">
                        <span className="activity-title">{it.title}</span>
                        <span className="activity-meta">
                          {SECTION_LABEL[it.section]} · {STATUS_LABEL[it.status] ?? it.status}
                        </span>
                      </span>
                      <time className="activity-time">{fmtTime(activityTime(it))}</time>
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </div>

        <div className="card overview-panel">
          <h3>需要关注<span className={`chip${attention.length ? ' warn' : ' ok'}`}>{attention.length} 项</span></h3>
          {attention.length === 0
            ? <p className="desc overview-empty">暂无需要关注的事项，一切正常。</p>
            : (
              <ul className="activity-list">
                {attention.map((a) => (
                  <li key={a.id}>
                    <button className="activity-row"
                      onClick={() => (a.item ? onOpenItem(a.item) : onJump(a.section))}>
                      <span className={`attention-dot ${a.level}`} aria-hidden />
                      <span className="activity-main">
                        <span className="activity-title">{a.title}</span>
                        <span className="activity-meta">{a.reason}</span>
                      </span>
                      <span className="activity-time">{SECTION_LABEL[a.section]} ›</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </div>
      </section>

      <nav className="section-overview" aria-label="分区速览">
        <span className="section-overview-label">分区速览</span>
        {overview.map((o) => (
          <button key={o.section} className="section-overview-chip" onClick={() => onJump(o.section)}>
            {o.label}<strong>{o.count}</strong>
          </button>
        ))}
      </nav>
    </>
  );
}
