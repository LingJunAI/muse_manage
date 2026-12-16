/**
 * 数据适配层接口 —— 安装方唯一允许改动的地方。
 *
 * 通用源码协议（见 INSTALL.md / CONTRACT.md）：
 * app/ 其余文件（前端组件、样式、后端动作、契约）必须逐字复制，不得改动
 * 结构、命名、样式与文案；安装方只需实现本文件的 DataAdapter，
 * 把「读自己的环境」接进来，面板即与原版一模一样、只换数据。
 *
 * 实现要求：
 * - 读不到的数据返回 null / 空数组并由上层标「暂无数据」，禁止编造、禁止用 0 冒充。
 * - 不得读取或返回密码、Token、密钥、出口 IP。
 * - 内存必须给出 Balloon 预留；磁盘必须区分配额卷与主目录卷实测。
 */
import type {
  Automation, AutomationDraft, PanelItem, PanelSnapshot, ResourceMetrics, UpdateState,
} from '../src/types';
import type { CatalogEntry } from './schema';

/** 面板持久化状态：快照 + 用户操作记录。存储介质由安装方环境决定。 */
export interface PanelStore {
  snapshot: PanelSnapshot | null;
  update: UpdateState;
  pinnedIds: string[];
  hiddenIds: string[];
  overrides: Record<string, Partial<PanelItem>>;
  manualItems: PanelItem[];
  manualAutomations: Automation[];
}

export interface DataAdapter {
  // ── 实时指标 ──────────────────────────────────────────
  /** 读本机 CPU/内存/磁盘/交换区/运行时长。内存含 Balloon，磁盘含配额卷视图。 */
  readMetrics(): Promise<ResourceMetrics>;

  // ── 目录 ──────────────────────────────────────────────
  /** 全部内置技能与连接器目录逐项（含描述）；自定义技能/连接器单独返回。 */
  readCatalog(): Promise<{
    skills: CatalogEntry[]; connectors: CatalogEntry[];
    customSkills: CatalogEntry[]; customConnectors: CatalogEntry[];
  }>;

  // ── 全景盘点（打开面板与手动刷新调用） ─────────────────
  /**
   * 盘点当前用户全部资源并生成快照条目：空间、项目（跟踪项）、用户目标、
   * 任务、记忆条目、文件条目、自动化（分 mine/builtin/system）、设备。
   * 计数口径见 CONTRACT.md：占位不计数、条目口径标注、两行摘要现算。
   * 条目须填 updatedAt（总览「最近活动」排序）；待处理/异常条目填
   * attentionReason/attentionLevel（总览「需要关注」），无异常不得编造。
   */
  inventory(): Promise<PanelSnapshot>;

  /** 实测主目录卷与工作区（df/du 等价手段）；读不到返回 null，不得用配额卷冒充。 */
  measureDisk(): Promise<ResourceMetrics['disk']['measuredHomeVolume']>;

  // ── 持久化 ────────────────────────────────────────────
  loadStore(): Promise<PanelStore>;
  saveStore(store: PanelStore): Promise<void>;

  // ── 真实世界副作用（由用户自己的 Muse 执行并回写） ───
  /** 把自动化落实为真实定时任务；完成后调用 actions.confirmAutomation 回写。 */
  applyAutomation(automation: Automation, draft: AutomationDraft): Promise<void>;
  /** 启停真实定时任务；builtin/system 不得调用（只读）。 */
  setAutomationEnabled(automation: Automation, enabled: boolean): Promise<void>;
  deleteAutomation(automation: Automation): Promise<void>;
  /** 真正删除一条真实记忆（scope='real' 时）；panel_only 不得调用。 */
  deleteRealMemory(item: PanelItem): Promise<void>;
  /**
   * 直连仓库检查更新失败时的兜底：请 Muse 代查 VERSION/CHANGELOG，
   * 结果经 actions.confirmUpdateCheck 回写。直连成功时不调用。
   */
  checkUpdateViaAgent(): Promise<void>;
  /** 触发升级：拉取仓库新版增量改造面板，保留用户数据，完成后回写确认。 */
  applyUpgrade(instruction: string): Promise<void>;
}

/**
 * 参考占位实现：全部返回示例/空值，仅用于让通用源码开箱可跑通界面。
 * 安装方必须用自己的环境读取替换每个方法，接口签名不得改动。
 */
export function createPlaceholderAdapter(
  mock: { metrics: ResourceMetrics; snapshot: PanelSnapshot; update: UpdateState },
): DataAdapter {
  let store: PanelStore = {
    snapshot: mock.snapshot, update: mock.update,
    pinnedIds: [], hiddenIds: [], overrides: {}, manualItems: [], manualAutomations: [],
  };
  return {
    async readMetrics() { return { ...mock.metrics, sampledAt: new Date().toISOString() }; },
    async readCatalog() { return { skills: [], connectors: [], customSkills: [], customConnectors: [] }; },
    async inventory() { return mock.snapshot; },
    async measureDisk() { return mock.metrics.disk.measuredHomeVolume; },
    async loadStore() { return store; },
    async saveStore(next) { store = next; },
    async applyAutomation() { /* 占位：真实实现落实定时任务后回写 confirmAutomation */ },
    async setAutomationEnabled() { /* 占位 */ },
    async deleteAutomation() { /* 占位 */ },
    async deleteRealMemory() { /* 占位 */ },
    async checkUpdateViaAgent() { /* 占位 */ },
    async applyUpgrade() { /* 占位 */ },
  };
}
