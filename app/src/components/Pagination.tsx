/**
 * 分页组件（通用源码，逐字复制，不得改文案与类名）
 * 规则写死：每页条数由调用方传入（面板统一 20，见 CONTRACT.md）；
 * 页码从 1 起；总页数 <= 1 时不渲染；切换分区/搜索/筛选时调用方必须重置到第 1 页。
 */
export const PAGE_SIZE = 20;

export function paginate<T>(list: T[], page: number, pageSize = PAGE_SIZE): T[] {
  const totalPages = Math.max(1, Math.ceil(list.length / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  return list.slice((safePage - 1) * pageSize, safePage * pageSize);
}

export default function Pagination({ page, total, pageSize = PAGE_SIZE, onChange }: {
  page: number; total: number; pageSize?: number; onChange: (page: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  if (totalPages <= 1) return null;
  const safePage = Math.min(Math.max(1, page), totalPages);
  // 页码窗口：当前页前后各 2 页，首尾页始终可见，中间用 … 占位
  const pages: (number | '…')[] = [];
  for (let p = 1; p <= totalPages; p++) {
    if (p === 1 || p === totalPages || Math.abs(p - safePage) <= 2) pages.push(p);
    else if (pages[pages.length - 1] !== '…') pages.push('…');
  }
  return (
    <nav className="pagination" aria-label="分页">
      <button className="page-btn" disabled={safePage <= 1} onClick={() => onChange(safePage - 1)}>上一页</button>
      {pages.map((p, i) => p === '…'
        ? <span key={`gap-${i}`} className="page-gap">…</span>
        : (
          <button key={p} className={`page-btn${p === safePage ? ' active' : ''}`}
            aria-current={p === safePage ? 'page' : undefined} onClick={() => onChange(p)}>{p}</button>
        ))}
      <button className="page-btn" disabled={safePage >= totalPages} onClick={() => onChange(safePage + 1)}>下一页</button>
      <span className="page-info">共 {total} 条 · 第 {safePage} / {totalPages} 页</span>
    </nav>
  );
}
