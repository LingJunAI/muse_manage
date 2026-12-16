/**
 * 添加/编辑条目表单（通用源码，逐字复制）
 * 字段顺序写死：类型 → 标题 → 说明 → 状态 → 进度（goal/task）→ 截止日期（goal/task）。
 * 校验写死：标题必填（去空格后非空），进度 0-100 整数。
 */
import { useState } from 'react';
import type { ItemDraft, PanelItem } from '../types';

const KIND_LABEL: Record<ItemDraft['kind'], string> = {
  project: '项目', goal: '目标', task: '任务', memory: '记忆', file: '文件',
};

export function draftFromItem(item: PanelItem): ItemDraft {
  return {
    kind: (['project', 'goal', 'task', 'memory', 'file'].includes(item.kind)
      ? item.kind : 'task') as ItemDraft['kind'],
    title: item.title,
    description: item.description ?? '',
    status: item.status === 'completed' ? 'completed'
      : item.status === 'active' ? 'active' : 'in_progress',
    progressPercent: item.progressPercent ?? null,
    dueDate: item.dueDate ?? '',
  };
}

export const emptyDraft = (kind: ItemDraft['kind'] = 'task'): ItemDraft => ({
  kind, title: '', description: '', status: 'in_progress', progressPercent: null, dueDate: '',
});

export default function ItemFormDialog({ initial, editing, onClose, onSubmit }: {
  initial: ItemDraft; editing: boolean;
  onClose: () => void; onSubmit: (draft: ItemDraft) => void;
}) {
  const [draft, setDraft] = useState<ItemDraft>(initial);
  const [error, setError] = useState('');
  const showProgress = draft.kind === 'goal' || draft.kind === 'task';
  const set = (patch: Partial<ItemDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const submit = () => {
    if (!draft.title.trim()) { setError('标题不能为空'); return; }
    if (draft.progressPercent != null
      && (!Number.isInteger(draft.progressPercent) || draft.progressPercent < 0 || draft.progressPercent > 100)) {
      setError('进度必须是 0-100 的整数'); return;
    }
    onSubmit({ ...draft, title: draft.title.trim() });
  };

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog" role="dialog" aria-label={editing ? '编辑条目' : '添加条目'}
        onClick={(e) => e.stopPropagation()}>
        <div className="dialog-head">
          <h2>{editing ? '编辑条目' : '添加条目'}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">✕</button>
        </div>
        <div className="form">
          <label className="form-field"><span>类型</span>
            <select value={draft.kind} disabled={editing}
              onChange={(e) => set({ kind: e.target.value as ItemDraft['kind'] })}>
              {Object.entries(KIND_LABEL).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </select>
          </label>
          <label className="form-field"><span>标题</span>
            <input value={draft.title} placeholder="必填" autoFocus
              onChange={(e) => set({ title: e.target.value })} />
          </label>
          <label className="form-field"><span>说明</span>
            <textarea rows={3} value={draft.description} placeholder="可选"
              onChange={(e) => set({ description: e.target.value })} />
          </label>
          <label className="form-field"><span>状态</span>
            <select value={draft.status} onChange={(e) => set({ status: e.target.value as ItemDraft['status'] })}>
              <option value="in_progress">进行中</option>
              <option value="completed">已完成</option>
              <option value="active">启用中</option>
            </select>
          </label>
          {showProgress && (
            <label className="form-field"><span>进度（%）</span>
              <input type="number" min={0} max={100} step={1}
                value={draft.progressPercent ?? ''}
                onChange={(e) => set({ progressPercent: e.target.value === '' ? null : Number(e.target.value) })} />
            </label>
          )}
          {showProgress && (
            <label className="form-field"><span>截止日期</span>
              <input type="date" value={draft.dueDate} onChange={(e) => set({ dueDate: e.target.value })} />
            </label>
          )}
          {error && <p className="form-error" role="alert">{error}</p>}
        </div>
        <div className="dialog-actions" style={{ marginTop: 16 }}>
          <button className="btn btn-primary" onClick={submit}>{editing ? '保存' : '添加'}</button>
          <button className="btn btn-link" onClick={onClose}>取消</button>
        </div>
      </div>
    </div>
  );
}
