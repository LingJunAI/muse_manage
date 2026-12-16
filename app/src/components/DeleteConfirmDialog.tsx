/**
 * 删除确认弹窗（通用源码，逐字复制）
 * 记忆条目必须让用户选删除范围（仅面板移除 / 同时删除真实记忆）；
 * 其他条目为普通确认。两种文案写死，不得改动。
 */
import type { DeleteScope, PanelItem } from '../types';

export default function DeleteConfirmDialog({ item, onClose, onConfirm }: {
  item: PanelItem; onClose: () => void; onConfirm: (scope: DeleteScope) => void;
}) {
  const isMemory = item.kind === 'memory';
  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog" role="dialog" aria-label={isMemory ? '删除记忆' : '删除条目'}
        onClick={(e) => e.stopPropagation()}>
        <div className="dialog-head">
          <h2>{isMemory ? '删除这条记忆？' : '删除这个条目？'}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">✕</button>
        </div>
        {isMemory ? (
          <>
            <p className="desc">「{item.title}」请选择删除范围，两种方式作用不同：</p>
            <div className="dialog-actions" style={{ marginTop: 16 }}>
              <button className="btn btn-ghost" onClick={() => onConfirm('panel_only')}>仅从面板移除</button>
              <button className="btn btn-primary" onClick={() => onConfirm('real')}>同时删除真实记忆</button>
              <button className="btn btn-link" onClick={onClose}>取消</button>
            </div>
            <p className="footnote desc">仅从面板移除不会删除 Muse 的真实记忆；同时删除将真正忘记这条内容。</p>
          </>
        ) : (
          <>
            <p className="desc">确定删除「{item.title}」吗？删除后计数与筛选会即时更新。</p>
            <div className="dialog-actions" style={{ marginTop: 16 }}>
              <button className="btn btn-primary" onClick={() => onConfirm('panel_only')}>确定删除</button>
              <button className="btn btn-link" onClick={onClose}>取消</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
