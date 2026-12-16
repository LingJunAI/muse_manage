/**
 * Muse 全景管理面板 · 数据模型（参考实现，脱敏）
 * 安装方 Muse：把这些类型接到你自己的数据读取层即可，
 * 字段口径见仓库根目录 SPEC.md，不要改口径只改数据源。
 */

/** 实时资源指标。内存必须区分 Balloon 预留，磁盘必须区分配额卷与实测卷。 */
export interface ResourceMetrics {
  sampledAt: string; // ISO 时间，界面标「实时采样」
  cpu: { model: string; cores: number; load1: number; load5: number; load15: number }; // 负载非利用率
  memory: {
    nominalTotalBytes: number;   // 名义总内存
    balloonReservedBytes: number; // 宿主 Balloon 预留，不算应用占用
    effectiveTotalBytes: number;  // 有效内存 = 名义 - Balloon，占用率分母
    availableBytes: number;
    appAnonymousBytes: number;
    fileCacheBytes: number;
    usedPercentOfEffective: number; // 0-100
  };
  disk: {
    /** 面板进程可见卷（可能是配额视图），界面标「面板可见卷配额」 */
    visibleVolume: { totalBytes: number; availableBytes: number; path: string };
    /** 主目录卷实测值（全景刷新 df/du 写回），界面标「快照实测」；未实测时为 null */
    measuredHomeVolume: { totalBytes: number; usedBytes: number; availableBytes: number; measuredAt: string } | null;
    workspaceBytes: number;
    workspaceFileCount: number;
    workspaceScopeLabel: string; // 如「可读部分」，必须标注统计范围
    spacesBytes: number; // 空间目录单独统计，不得用工作区占用冒充
  };
  swap: { totalBytes: number; usedBytes: number };
  uptimeSeconds: number;
  host: { hostname: string; os: string; arch: string };
  panelProcessBytes?: number;
}

export type ItemKind =
  | 'space' | 'project' | 'goal' | 'task' | 'memory' | 'file'
  | 'skill' | 'connector' | 'automation' | 'device' | 'reference';

export type ItemStatus =
  | 'active' | 'in_progress' | 'completed' | 'enabled' | 'disabled'
  | 'catalog' | 'connected' | 'empty' | 'pending_activation' | 'read_only';

/** 逐项展示的统一条目。空占位条目 status='empty' 且不计入数量。 */
export interface PanelItem {
  id: string;
  kind: ItemKind;
  title: string;
  description?: string;
  status: ItemStatus;
  section: SectionId;
  pinned?: boolean;
  createdAt?: string;
  updatedAt?: string;
  /** 展示用附加字段：占用、进度、日期、路径等，键为中文标签 */
  meta?: Record<string, string>;
  progressPercent?: number; // 目标/任务
  dueDate?: string;
  /** 需要关注原因（待处理/异常/临近截止等）；有值时进入总览「需要关注」双栏 */
  attentionReason?: string;
  attentionLevel?: 'warn' | 'danger' | 'info';
  url?: string; // 参考项目链接
  hidden?: boolean; // 隐藏记录叠加后为 true，列表不展示、可恢复
}

export type SectionId = 'overview' | 'resources' | 'spaces' | 'memory' | 'capabilities' | 'automation' | 'all';

/** 自动化分类：mine 可操作，builtin/system 只读。 */
export type AutomationCategory = 'mine' | 'builtin' | 'system';

export interface Automation {
  id: string;
  name: string;
  description: string;
  category: AutomationCategory;
  enabled: boolean;
  scheduleLabel: string; // 如「每天 09:03」「每 30 分钟」
  nextRunAt?: string;
  /** 面板内新建未落实为真实定时任务时为 true，界面标「待生效」 */
  pendingActivation?: boolean;
  /** 系统任务成组展示，如 Feed 每小时更新 24 个 */
  groupId?: string;
  groupLabel?: string;
}

export interface AutomationDraft {
  name: string;
  instruction: string;
  frequency: 'daily' | 'weekly' | 'interval';
  time?: string;        // HH:mm，daily/weekly
  weekday?: number;     // 0-6，weekly
  intervalHours?: number; // interval
  enabled: boolean;
}

/** 更新状态（手动检查）。只读公开仓库 VERSION/CHANGELOG，不发送用户数据。 */
export interface UpdateState {
  currentVersion: string;
  latestVersion: string | null;
  hasUpdate: boolean;
  changelogExcerpt: string | null; // 最新版本段落
  lastCheckedAt: string | null;
  lastCheckOk: boolean;
  ignoredVersion: string | null;   // 忽略此版本，更高版本仍提示
  upgrading: boolean;
  previousVersion: string | null;  // 更新前记录，便于回滚
  error: string | null;
}

export interface PanelSnapshot {
  snapshotAt: string; // 全景快照时间，与实时采样区分标注
  summary: string;    // 顶部摘要，现算生成
  /** 顶部两行摘要：第一行计数摘要，第二行状态/关注提示；现算生成，不得写死 */
  summaryLines: [string, string];
  counts: {
    spaces: number; trackedProjects: number; userGoals: number; tasks: number;
    fileEntries: number; memoryEntries: number; // 条目口径，界面须标注
    skills: number; connectors: number; customSkills: number; customConnectors: number;
    automationsMine: number; automationsBuiltin: number; automationsSystem: number;
    connectedServices: number; devices: number; referenceProjects: number;
  };
  items: PanelItem[];
  automations: Automation[];
}

/** 删除范围：记忆条目必须二选一；其他条目固定 panel_only。见 CONTRACT.md。 */
export type DeleteScope = 'panel_only' | 'real';

/** 添加/编辑条目表单草稿。字段与表单控件一一对应，不得增删。 */
export interface ItemDraft {
  kind: 'project' | 'goal' | 'task' | 'memory' | 'file';
  title: string;
  description: string;
  status: 'in_progress' | 'completed' | 'active';
  progressPercent: number | null; // 0-100，仅 goal/task 显示
  dueDate: string;                // YYYY-MM-DD，可为空串
}
