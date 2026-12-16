/**
 * 自动化创建/编辑表单（通用源码，逐字复制）
 * 字段顺序写死：名称 → 执行内容 → 频率 → 时间/星期/间隔 → 启用开关。
 * 新建保存后先标「待生效」，由 Muse 落实为真实定时任务并回写确认，
 * 不得在表单提交时假装已生效（见 CONTRACT.md 状态机）。
 */
import { useState } from 'react';
import type { AutomationDraft } from '../types';

export const emptyAutomationDraft = (): AutomationDraft => ({
  name: '', instruction: '', frequency: 'daily', time: '09:00', weekday: 1, intervalHours: 6, enabled: true,
});

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export default function AutomationFormDialog({ initial, editing, onClose, onSubmit }: {
  initial: AutomationDraft; editing: boolean;
  onClose: () => void; onSubmit: (draft: AutomationDraft) => void;
}) {
  const [draft, setDraft] = useState<AutomationDraft>(initial);
  const [error, setError] = useState('');
  const set = (patch: Partial<AutomationDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const submit = () => {
    if (!draft.name.trim()) { setError('名称不能为空'); return; }
    if (!draft.instruction.trim()) { setError('执行内容不能为空'); return; }
    if ((draft.frequency === 'daily' || draft.frequency === 'weekly') && !/^\d{2}:\d{2}$/.test(draft.time ?? '')) {
      setError('时间格式应为 HH:mm'); return;
    }
    if (draft.frequency === 'interval'
      && (!draft.intervalHours || draft.intervalHours < 1 || draft.intervalHours > 168)) {
      setError('间隔小时数应在 1-168 之间'); return;
    }
    onSubmit({ ...draft, name: draft.name.trim(), instruction: draft.instruction.trim() });
  };

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog" role="dialog" aria-label={editing ? '编辑自动化' : '新建自动化'}
        onClick={(e) => e.stopPropagation()}>
        <div className="dialog-head">
          <h2>{editing ? '编辑自动化' : '新建自动化'}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="关闭">✕</button>
        </div>
        <div className="form">
          <label className="form-field"><span>名称</span>
            <input value={draft.name} placeholder="必填" autoFocus
              onChange={(e) => set({ name: e.target.value })} />
          </label>
          <label className="form-field"><span>执行内容</span>
            <textarea rows={3} value={draft.instruction} placeholder="到时让 Muse 做什么，必填"
              onChange={(e) => set({ instruction: e.target.value })} />
          </label>
          <label className="form-field"><span>频率</span>
            <select value={draft.frequency}
              onChange={(e) => set({ frequency: e.target.value as AutomationDraft['frequency'] })}>
              <option value="daily">每天</option>
              <option value="weekly">每周</option>
              <option value="interval">每隔几小时</option>
            </select>
          </label>
          {draft.frequency === 'weekly' && (
            <label className="form-field"><span>星期</span>
              <select value={draft.weekday ?? 1} onChange={(e) => set({ weekday: Number(e.target.value) })}>
                {WEEKDAYS.map((label, i) => <option key={label} value={i}>{label}</option>)}
              </select>
            </label>
          )}
          {(draft.frequency === 'daily' || draft.frequency === 'weekly') && (
            <label className="form-field"><span>时间</span>
              <input type="time" value={draft.time ?? '09:00'} onChange={(e) => set({ time: e.target.value })} />
            </label>
          )}
          {draft.frequency === 'interval' && (
            <label className="form-field"><span>间隔（小时）</span>
              <input type="number" min={1} max={168} step={1} value={draft.intervalHours ?? 6}
                onChange={(e) => set({ intervalHours: Number(e.target.value) })} />
            </label>
          )}
          <div className="setting-card">
            <div className="grow">
              <div className="item-title">启用</div>
              <p className="desc" style={{ color: 'var(--text-secondary)', margin: '4px 0 0' }}>
                保存后先标「待生效」，Muse 落实为真实定时任务并确认后才变已启用。
              </p>
            </div>
            <label className="switch">
              <input type="checkbox" checked={draft.enabled}
                onChange={(e) => set({ enabled: e.target.checked })} />
              <span className="track" />
            </label>
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
        </div>
        <div className="dialog-actions" style={{ marginTop: 16 }}>
          <button className="btn btn-primary" onClick={submit}>{editing ? '保存' : '创建'}</button>
          <button className="btn btn-link" onClick={onClose}>取消</button>
        </div>
      </div>
    </div>
  );
}
