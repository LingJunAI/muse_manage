/**
 * 条目详情弹窗（通用源码，逐字复制）
 * 字段顺序写死：状态 → 描述 → 进度 → 截止日期 → 创建/更新 → meta 逐项。
 */
import type { PanelItem } from '../types';

export const STATUS_LABEL: Record<string, string> = {
  active: '进行中', in_progress: '进行中', completed: '已完成',
  enabled: '已启用', disabled: '已停用', catalog: '目录可用',
  connected: '已连接', empty: '为空', pending_activation: '待生效', read_only: '只读',
};

export default function ItemDetailDialog({ item, onClose, onEdit, onTogglePin, onDelete }: {
  item: PanelItem; onClose: () => void;
  onEdit?: (item: PanelItem) => void;
  onTogglePin?: (item: PanelItem) => void;
  onDelete?: (item: PanelItem) => void;
}) {
  const rows: [string, string][] = [
    ['状态', STATUS_LABEL[item.status] ?? item.status],
    ...(item.description ? [['说明', item.description] as [string, string]] : []),
    ...(item.progressPercent != null ? [['进度', `${item.progressPercent}%`] as [string, string]] : []),
    ...(item.dueDate ? [['截止日期', item.dueDate] as [string, string]] : []),
    ...(item.createdAt ? [['创建时间', item.createdAt] as [string, string]] : []),
    ...(item.updatedAt ? [['最近更新', item.updatedAt] as [string, string]] : []),
    ...Object.entries(item.meta ?? {}),
  ];
  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog" role="dialog" aria-label="条目详情" onClick={(e) => e.stopPropagation()}>
        <div className="dialog-head">
          <h2>{item.title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">✕</button>
        </div>
        {item.progressPercent != null && (
          <div className="bar" style={{ marginBottom: 16 }}>
            <i style={{ width: `${item.progressPercent}%` }} />
          </div>
        )}
        <dl className="detail-rows">
          {rows.map(([k, v]) => (
            <div key={k} className="detail-row"><dt>{k}</dt><dd className="desc">{v}</dd></div>
          ))}
        </dl>
        <div className="dialog-actions" style={{ marginTop: 16 }}>
          {onEdit && <button className="btn btn-primary" onClick={() => onEdit(item)}>编辑</button>}
          {onTogglePin && (
            <button className="btn btn-ghost" onClick={() => onTogglePin(item)}>
              {item.pinned ? '取消置顶' : '置顶'}
            </button>
          )}
          {onDelete && <button className="btn btn-ghost danger" onClick={() => onDelete(item)}>删除</button>}
          <button className="btn btn-link" onClick={onClose}>关闭</button>
        </div>
      </div>
    </div>
  );
}
