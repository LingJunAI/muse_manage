/**
 * 脱敏示例数据：全部为占位值，不是任何真实用户的数据。
 * 安装方 Muse：用你自己的数据读取层替换本文件内容，结构保持不变。
 */
import type { PanelSnapshot, ResourceMetrics, UpdateState } from './types';

const GB = 1024 ** 3;
const MB = 1024 ** 2;

export const mockMetrics: ResourceMetrics = {
  sampledAt: '2026-01-01T09:00:00+08:00',
  cpu: { model: '示例 CPU 型号', cores: 4, load1: 0.42, load5: 0.38, load15: 0.31 },
  memory: {
    nominalTotalBytes: 7.81 * GB,
    balloonReservedBytes: 5.34 * GB,
    effectiveTotalBytes: 2.47 * GB,
    availableBytes: 1.02 * GB,
    appAnonymousBytes: 663 * MB,
    fileCacheBytes: 1.04 * GB,
    usedPercentOfEffective: 59,
  },
  disk: {
    visibleVolume: { totalBytes: 3.91 * GB, availableBytes: 3.91 * GB, path: '/example/quota-volume' },
    measuredHomeVolume: { totalBytes: 150 * GB, usedBytes: 307 * MB, availableBytes: 149 * GB, measuredAt: '2026-01-01T09:00:00+08:00' },
    workspaceBytes: 227 * MB,
    workspaceFileCount: 12000,
    workspaceScopeLabel: '可读部分',
    spacesBytes: 180 * MB,
  },
  swap: { totalBytes: 1024 * MB, usedBytes: 436 * MB },
  uptimeSeconds: 5160,
  host: { hostname: 'example-host', os: 'linux (示例)', arch: 'x64' },
  panelProcessBytes: 47 * MB,
};

export const mockSnapshot: PanelSnapshot = {
  snapshotAt: '2026-01-01T09:00:00+08:00',
  summary: '示例摘要：助手跟踪项 1 · 用户目标 0 · 任务 0 条 · 文件条目 2 · 记忆条目 2 · 自动化 4（我的 1 · 内置 2 · 系统 1 组）· 已连接服务 1 个。',
  summaryLines: [
    '助手跟踪项 1 · 用户目标 0 · 任务 0 条 · 文件条目 2 · 记忆条目 2',
    '自动化 4（我的 1 · 内置 2 · 系统 1 组）· 已连接服务 1 个 · 需要关注 1 项（示例）',
  ],
  counts: {
    spaces: 1, trackedProjects: 1, userGoals: 0, tasks: 0,
    fileEntries: 2, memoryEntries: 2,
    skills: 57, connectors: 348, customSkills: 0, customConnectors: 0,
    automationsMine: 1, automationsBuiltin: 2, automationsSystem: 25,
    connectedServices: 1, devices: 0, referenceProjects: 4,
  },
  items: [
    { id: 'space-1', kind: 'space', title: 'Muse 全景管理面板（示例）', description: '集中查看全部资源', status: 'active', section: 'spaces', meta: { 类型: '交互应用', 占用: '示例 180 MB' }, createdAt: '2026-01-01T08:00:00+08:00', updatedAt: '2026-01-01T09:00:00+08:00' },
    { id: 'mem-1', kind: 'memory', title: '示例记忆：偏好中文交流', status: 'active', section: 'memory', updatedAt: '2026-01-01T08:40:00+08:00' },
    { id: 'mem-2', kind: 'memory', title: '示例记忆：主题色天青 + 薄雾蓝', status: 'active', section: 'memory', updatedAt: '2026-01-01T08:30:00+08:00' },
    { id: 'file-1', kind: 'file', title: '示例文件 template.zip', status: 'active', section: 'memory', updatedAt: '2026-01-01T08:20:00+08:00', attentionReason: '示例：文件较大，建议确认是否归档', attentionLevel: 'info' },
    { id: 'skill-1', kind: 'skill', title: '示例技能 shopping', description: '示例描述：购物比价', status: 'catalog', section: 'capabilities', updatedAt: '2026-01-01T08:10:00+08:00' },
    { id: 'conn-1', kind: 'connector', title: '示例连接器 GitHub', description: '示例描述：已连接', status: 'connected', section: 'capabilities', updatedAt: '2026-01-01T08:50:00+08:00' },
    { id: 'ref-1', kind: 'reference', title: 'Atlas-Agents-Hub/muse-hub', description: '参考项目（种子条目）：面向 Muse 的工具集与空间模板', status: 'catalog', section: 'all', url: 'https://github.com/Atlas-Agents-Hub/muse-hub', meta: { 来源: 'GitHub' } },
    { id: 'ref-2', kind: 'reference', title: 'Changan-Su/Forsion', description: '参考项目（种子条目）：接近的面板实现', status: 'catalog', section: 'all', url: 'https://github.com/Changan-Su/Forsion', meta: { 来源: 'GitHub' } },
    { id: 'ref-3', kind: 'reference', title: 'FlowBoard', description: '参考项目（种子条目）：看板式管理界面', status: 'catalog', section: 'all', meta: { 来源: 'GitHub' } },
    { id: 'ref-4', kind: 'reference', title: 'ClawBoard', description: '参考项目（种子条目）：看板式管理界面', status: 'catalog', section: 'all', meta: { 来源: 'GitHub' } },
  ],
  automations: [
    { id: 'auto-mine-1', name: '示例自动化：整理文件', description: '用户自建自动化示例', category: 'mine', enabled: true, scheduleLabel: '每天 09:03', nextRunAt: '2026-01-02T09:03:00+08:00' },
    { id: 'auto-builtin-1', name: '心跳检查 heartbeat（示例）', description: '内置任务', category: 'builtin', enabled: true, scheduleLabel: '每 30 分钟' },
    { id: 'auto-builtin-2', name: '功能导览（示例）', description: '内置任务', category: 'builtin', enabled: true, scheduleLabel: '每天 11:03' },
    { id: 'auto-system-group', name: 'Feed 每小时更新（24 个，示例）', description: '系统任务成组展示，可展开逐项查看', category: 'system', enabled: true, scheduleLabel: '每小时', groupId: 'feed-pulse', groupLabel: 'Feed 每小时更新' },
  ],
};

export const mockUpdateState: UpdateState = {
  currentVersion: '0.8.0',
  latestVersion: '0.8.0',
  hasUpdate: false,
  changelogExcerpt: null,
  lastCheckedAt: '2026-01-01T09:00:00+08:00',
  lastCheckOk: true,
  ignoredVersion: null,
  upgrading: false,
  previousVersion: null,
  error: null,
};
