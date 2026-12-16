/**
 * 空状态（通用源码，逐字复制）
 * 规则写死：空状态不计入任何数量；有添加入口时必须给明确按钮，不许只有占位卡。
 */
export default function EmptyState({ title, hint, actionLabel, onAction }: {
  title: string; hint?: string; actionLabel?: string; onAction?: () => void;
}) {
  return (
    <div className="card empty-state">
      <div className="empty-icon" aria-hidden>✦</div>
      <div className="item-title">{title}</div>
      {hint && <p className="desc empty-hint">{hint}</p>}
      {actionLabel && onAction && (
        <button className="btn btn-primary" onClick={onAction}>＋ {actionLabel}</button>
      )}
    </div>
  );
}
