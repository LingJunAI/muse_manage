/**
 * Muse 全景管理面板 1.0.3 —— 实机源码脱敏移植（仓库 LingJunAI/muse_manage）。
 * 本文件与作者面板实机源码逐字一致，仅版本号与本注释为移植时写入；
 * 不含作者任何数据、账号或凭据。数据接入点：本文件全部动作读取/写入
 * 安装者自己的 Muse 环境（快照由安装者自己的 Muse 盘点回写，
 * 实时指标与目录由 privileged.ts 在安装者主机上读取）。
 * 安装时逐字复制，禁止凭规格重新设计；详见仓库 INSTALL.md / app/CONTRACT.md。
 */
import {
defineAction,
finishBackgroundRefresh,
refreshStatus,
refreshStatusSchema,
startBackgroundRefresh,
z,
type ActionsModule,
type Ctx,
} from "@hatch/space-sdk";
import { asc, eq } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { privileged } from "@space/privileged";
import * as schema from "./schema";

const REFRESH_KEY = "panorama";

/**
 * Disk/workspace figures measured by the user's agent at snapshot time
 * (df on the home volume, du on the workspace). The panel process runs
 * in a restricted mount namespace where statfs reports a quota volume
 * and the workspace walk only sees a subset, so these agent-measured
 * values are the truthful home-volume/workspace numbers; the client
 * labels them as snapshot-measured and falls back to the live quota
 * view (labeled as such) until the first measured snapshot lands.
 */
const measuredSchema = z.object({
  diskTotalBytes: z.number().nonnegative().nullable().default(null),
  diskUsedBytes: z.number().nonnegative().nullable().default(null),
  diskAvailBytes: z.number().nonnegative().nullable().default(null),
  diskPathLabel: z.string().trim().max(120).default(""),
  workspaceBytes: z.number().nonnegative().nullable().default(null),
  workspaceFileCount: z.number().int().nonnegative().nullable().default(null),
  spacesBytes: z.number().nonnegative().nullable().default(null),
});

const categorySchema = z.enum(schema.CATEGORIES);

const itemInput = z.object({
  itemKey: z.string().trim().min(1).max(200),
  category: categorySchema,
  title: z.string().trim().min(1).max(200),
  subtitle: z.string().trim().max(300).default(""),
  detail: z.string().trim().max(2000).default(""),
  status: z.string().trim().max(60).default(""),
  source: z.string().trim().max(120).default(""),
  link: z.string().trim().max(500).default(""),
  updatedLabel: z.string().trim().max(80).default(""),
  progress: z.number().int().min(0).max(100).nullable().default(null),
  dateLabel: z.string().trim().max(80).default(""),
  sortOrder: z.number().int().min(0).max(100000).default(0),
});

const itemOut = z.object({
  id: z.number(),
  itemKey: z.string(),
  category: categorySchema,
  title: z.string(),
  subtitle: z.string(),
  detail: z.string(),
  status: z.string(),
  source: z.string(),
  link: z.string(),
  origin: z.enum(["agent", "manual"]),
  updatedLabel: z.string(),
  progress: z.number().nullable(),
  dateLabel: z.string(),
  pinned: z.boolean(),
});

const automationOut = z.object({
  id: z.number(),
  itemKey: z.string(),
  name: z.string(),
  instruction: z.string(),
  freqKind: z.enum(["daily", "weekly", "interval"]),
  timeLabel: z.string(),
  weekday: z.number(),
  intervalValue: z.number(),
  intervalUnit: z.enum(["minute", "hour"]),
  enabled: z.boolean(),
  state: z.enum(["pending", "active", "syncing", "deleting", "failed"]),
  cronId: z.string(),
  nextRunLabel: z.string(),
  syncMessage: z.string(),
  createdAt: z.string(),
});

const automationInput = z.object({
  name: z.string().trim().min(1, "请填写自动化名称").max(120),
  instruction: z.string().trim().min(1, "请填写执行内容").max(2000),
  freqKind: z.enum(["daily", "weekly", "interval"]),
  timeLabel: z
    .string()
    .trim()
    .regex(/^\d{2}:\d{2}$/, "时间格式应为 HH:MM")
    .default("09:00"),
  weekday: z.number().int().min(1).max(7).default(1),
  intervalValue: z.number().int().min(1).max(999).default(1),
  intervalUnit: z.enum(["minute", "hour"]).default("hour"),
  enabled: z.boolean().default(true),
});

const automationToggleOut = z.object({
  itemKey: z.string(),
  enabled: z.boolean(),
  state: z.enum(["pending", "confirmed", "failed"]),
  message: z.string(),
});

type AutomationRow = typeof schema.automations.$inferSelect;

function automationToOut(row: AutomationRow): z.infer<typeof automationOut> {
  return {
    id: row.id,
    itemKey: row.itemKey,
    name: row.name,
    instruction: row.instruction,
    freqKind: row.freqKind,
    timeLabel: row.timeLabel,
    weekday: row.weekday,
    intervalValue: row.intervalValue,
    intervalUnit: row.intervalUnit,
    enabled: row.enabled,
    state: row.state,
    cronId: row.cronId,
    nextRunLabel: row.nextRunLabel,
    syncMessage: row.syncMessage,
    createdAt: row.createdAt.toISOString(),
  };
}

const WEEKDAY_LABEL = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];

function scheduleLabel(a: {
  freqKind: "daily" | "weekly" | "interval";
  timeLabel: string;
  weekday: number;
  intervalValue: number;
  intervalUnit: "minute" | "hour";
}): string {
  if (a.freqKind === "daily") return `每天 ${a.timeLabel}`;
  if (a.freqKind === "weekly")
    return `每${WEEKDAY_LABEL[a.weekday] ?? "周一"} ${a.timeLabel}`;
  return `每隔 ${a.intervalValue} ${a.intervalUnit === "hour" ? "小时" : "分钟"}`;
}

/**
 * Ask the user's agent to realize a panel automation as a real scheduled
 * task (or update/remove it) and confirm back through confirmAutomation.
 * Until that confirmation lands the row stays pending/syncing/deleting
 * and the UI labels it as such — never as a live system task.
 */
async function spawnAutomationSync(
  ctx: Ctx,
  row: AutomationRow,
  operation: "create" | "update" | "delete",
): Promise<boolean> {
  const schedule = scheduleLabel(row);
  const cronSpec =
    row.freqKind === "daily"
      ? `schedule kind=daily, time=${row.timeLabel}, timing=exact`
      : row.freqKind === "weekly"
        ? `schedule kind=weekly, dow=[${["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][row.weekday] ?? "Mon"}], time=${row.timeLabel}, timing=exact`
        : `schedule kind=interval, every=${row.intervalValue}${row.intervalUnit === "hour" ? "h" : "m"}`;
  const action =
    operation === "delete"
      ? `删除这个定时任务${row.cronId ? `（cron id: ${row.cronId}）` : "（如能按名称找到）"}。如果它已经不存在，也视为成功。`
      : operation === "create"
        ? `用 cron 创建一个真实的定时任务：${cronSpec}，时区用用户当前时区，enabled=${row.enabled}，标题为「${row.name}」，任务内容（body）为下面「执行内容」的原文。如果创建需要先有 tracked item / goal 归属，按你的常规流程处理。`
        : `把这个已有的定时任务${row.cronId ? `（cron id: ${row.cronId}）` : ""}更新为：${cronSpec}，时区用用户当前时区，enabled=${row.enabled}，标题「${row.name}」，任务内容（body）为下面「执行内容」的原文。如果找不到原任务，就按创建处理。`;
  const message = `用户在「Muse 全景管理面板」的自动化页${
    operation === "create" ? "新建" : operation === "update" ? "修改" : "删除"
  }了一个自动化，请把它落实为真实的定时任务。

名称：${row.name}
节奏：${schedule}（${row.enabled ? "启用" : "停用"}）
执行内容：
${row.instruction}

请执行：${action}

完成后（无论成功失败）调用预期的确认动作回写结果：itemKey 填「${row.itemKey}」，ok 填是否成功，cronId 填定时任务的 id（删除成功或失败时可留空），nextRunLabel 填下次运行时间的人话描述（如「明天 09:00」；停用或删除时留空），message 填一句话结果说明。不要把任何密码、Token 或密钥写进回写内容。`;
  const result = await ctx.agent.spawnTask(message, {
    expectsAction: "confirmAutomation",
    dedupeKey: `automation-sync:${row.itemKey}:${operation}:${row.updatedAt.getTime()}`,
  });
  return result.ok;
}

const REFRESH_MESSAGE = `你正在为用户的「Muse 全景管理面板」刷新一份全景快照。请盘点用户当前的 Muse 全貌，然后通过预期的保存动作写回结果。原则：有哪些东西就逐项展示出来，不要用汇总条代替明细（下面特别说明的除外）。

盘点范围（只写你真实查到的，查不到就不要编造）：
1. 空间 Spaces：面板会实时读取磁盘上的空间详情（名称、类型、创建时间、占用），所以不要写 category=space 的条目。
2. 项目、目标与任务：用户当前的目标（goals，category=goal，这是用户目标）与被跟踪事项（tracked items，category=project，这是助手跟踪项，不要冒充用户目标；两者在 summary 里必须分开说清），逐个列出名称、状态与下一步。有真实进度就填 progress（0-100 整数），有截止/计划日期就填 dateLabel（如「2026-12-20 截止」），没有就留空，不要估算。没有就不要造。
3. 记忆：逐项列出记忆条目（category=memory），每条对应一条明确的记忆要点（一个记忆文件可拆成多条要点），title 写要点名，subtitle 一句话概括，source 写来源文件（如「长期记忆 MEMORY.md」）。注意口径：面板上的记忆数是条目数、不是记忆文件数，summary 里要写「记忆条目 N 条（来自 M 个记忆文件）」并分开报。只写概括，不要逐字抄录大段原文，不要写敏感细节。记忆为空时写一条说明当前为空。
4. 文件：工作区里用户自己的重要文件与文档逐个列出（category=file），列名称、用途概括与来源路径；跳过系统文件、node_modules、构建产物。文件很多时列最重要的 60 个。注意口径：面板上的文件数是登记条目数、不是工作区磁盘文件总数，summary 里写「文件条目 N 条」，不要写成「N 个文件」冒充磁盘文件数。
5. 能力中心：面板会实时逐项读取全部内置技能与连接器目录，所以不要写内置目录汇总，也不要逐个写内置条目。只写两类：(a) 你能验证确实已连接的服务（category=connector，status 写「已连接」，title 必须与目录中的服务名一致，如 GitHub；验证不了就不要写）；(b) 自定义技能/连接器如面板目录读不到时才补写，正常情况下不用写。绝不写任何凭据内容。
6. 自动化：全部定时任务与提醒逐个列出（category=automation），包括系统与内置任务，不要只写汇总，并按来源分类标注：(a) 系统任务（如 feed-pulse、profile 相关）itemKey 用 automation:system:<id>，subtitle 以「系统任务 · 」开头；(b) 内置任务（heartbeat 心跳检查、agentic-feature-tour 功能导览等非用户创建的内置任务）itemKey 用 automation:builtin:<id>，subtitle 以「内置任务 · 」开头；(c) 用户任务（用户或面板为用户创建的）itemKey 用 automation:<id>，subtitle 以「用户任务 · 」开头。title 写名称，subtitle 写节奏与用途，status 写「已启用」或「已停用」，updatedLabel 写节奏（如「每天 11:03」「每 30 分钟」），detail 可写下次运行时间（如知道）。
7. 最近活动：最近几天值得一看的动态（category=activity），如新建的空间、完成或开始的事项；没有明确动态就省略。subtitle 不要以日期开头重复 updatedLabel。
8. 参考项目（category=reference）：保留之前查到的 GitHub 参考项目条目（如有），不要删掉。

每条 item 字段：itemKey 用稳定唯一键（如 automation:<id>、memory:<来源>、file:<路径>）；category 取 project/goal/task/memory/file/connector/automation/activity/reference 之一；title 简短；subtitle 一句话概括；detail 补充说明（可含下一步）；status 如 进行中/已启用/已停用/已连接/为空/已完成；source 写来源；link 仅在有真实 URL 时填，否则留空；updatedLabel 写你知道的时间信息，不知道就留空；progress/dateLabel 见第 2 条；sortOrder 在同类内排序，越重要越小。某类为空时可以写一条说明条目（如「暂无目标」），但 status 必须写「为空」、itemKey 用 summary: 前缀，面板计数会排除这类占位条目；真实条目不要用「为空」状态。

9. 实测磁盘与工作区（measured）：面板进程读到的磁盘是配额卷、工作区只能看到子集，所以请你实测并填 measured：对主目录所在卷跑 df -B1 ~（或等价命令），填 diskTotalBytes/diskUsedBytes/diskAvailBytes（字节整数）与 diskPathLabel（如「主目录所在卷 ~」）；对工作区跑 du -sb ~/workspace（表观字节）填 workspaceBytes，find ~/workspace -type f | wc -l 填 workspaceFileCount，du -sb ~/workspace/ts-spaces 填 spacesBytes。测不到的字段留 null，不要估算、不要用配额卷数字代替主目录卷。

另外给出 summary：一两句话概括用户可支配资源的全貌，数字口径必须分清：项目写「助手跟踪项 N 项」、目标写「用户目标 N 个」、文件写「文件条目 N 条」、记忆写「记忆条目 N 条（来自 M 个记忆文件）」、自动化写总数并拆分「含系统任务 X 个、内置任务 Y 个、用户任务 Z 个」，不要把条目数写成文件/记忆文件数，也不要把跟踪项写成用户目标。

安全边界（硬性）：绝不写入任何密码、Token、密钥、凭据内容或账号标识；连接器只写名称与连接状态。条目总数控制在 300 条以内。`;

const serverMetricsOut = z.object({
  hostname: z.string(),
  platform: z.string(),
  arch: z.string(),
  uptimeSeconds: z.number(),
  cpuCores: z.number(),
  cpuModel: z.string(),
  load1: z.number(),
  load5: z.number(),
  load15: z.number(),
  memTotalBytes: z.number(),
  memAvailableBytes: z.number(),
  memFreeBytes: z.number(),
  memCachedBytes: z.number(),
  memBalloonBytes: z.number(),
  memAnonBytes: z.number(),
  swapTotalBytes: z.number(),
  swapFreeBytes: z.number(),
  diskTotalBytes: z.number().nullable(),
  diskFreeBytes: z.number().nullable(),
  diskAvailBytes: z.number().nullable(),
  diskPath: z.string(),
  workspaceBytes: z.number().nullable(),
  workspaceFileCount: z.number().nullable(),
  workspaceTruncated: z.boolean(),
  workspaceUnreadableDirs: z.number(),
  spacesUnreadableDirs: z.number(),
  spacesBytes: z.number().nullable(),
  spacesCount: z.number().nullable(),
  customSkillsCount: z.number().nullable(),
  customConnectorsCount: z.number().nullable(),
  processRssBytes: z.number(),
  sampledAt: z.string(),
});

const catalogEntryOut = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string(),
  group: z.string(),
  custom: z.boolean(),
});

const spaceDetailOut = z.object({
  slug: z.string(),
  name: z.string(),
  description: z.string(),
  runtime: z.string(),
  targets: z.array(z.string()),
  legacy: z.boolean(),
  sizeBytes: z.number().nullable(),
  fileCount: z.number().nullable(),
  sizeTruncated: z.boolean(),
  dbBytes: z.number().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

/* ---------- Panel update (template repo as update source) ---------- */

/**
 * Since 0.6.0 updates are manual only: no daily refresh task, no
 * check-on-open, no auto-upgrade switch. The user taps 检查更新 to read
 * the public template repo LingJunAI/muse_manage VERSION + CHANGELOG.md
 * (read-only; no user data is ever sent) and 立即更新 to upgrade.
 * Upgrading itself is done by the user's own Muse via
 * spawnTask — the panel never rewrites its own code — and the result is
 * written back through confirmUpdate, so the UI only claims the new
 * version after confirmation. State lives in the meta table.
 */
/**
 * Built-in panel version. MUST always equal the template repo's VERSION
 * file (and app/package.json version) for the same release: 1.0.1/1.0.2
 * shipped with PANEL_VERSION still at 1.0.0, so freshly installed panels
 * immediately reported a phantom "new version" and updates never settled.
 * Bump all three together on every release.
 */
const PANEL_VERSION = "1.0.3";
const UPDATE_REPO_URL = "https://github.com/LingJunAI/muse_manage";
const UPDATE_VERSION_URL =
  "https://raw.githubusercontent.com/LingJunAI/muse_manage/main/VERSION";
const UPDATE_CHANGELOG_URL =
  "https://raw.githubusercontent.com/LingJunAI/muse_manage/main/CHANGELOG.md";
/** Non-forced checks are throttled to at most one real fetch per 6h. */
const UPDATE_CHECK_THROTTLE_MS = 6 * 60 * 60 * 1000;

const updateOut = z.object({
  currentVersion: z.string(),
  latestVersion: z.string(),
  hasUpdate: z.boolean(),
  ignoredVersion: z.string(),
  state: z.enum(["idle", "upgrading", "failed"]),
  targetVersion: z.string(),
  previousVersion: z.string(),
  changelog: z.string(),
  lastCheckedAt: z.string(),
  lastCheckOk: z.boolean(),
  checkPending: z.boolean(),
  message: z.string(),
  repoUrl: z.string(),
});

type UpdateState = z.infer<typeof updateOut>;

function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

function extractChangelogSection(md: string, version: string): string {
  const lines = md.split("\n");
  const start = lines.findIndex(
    (l) => /^#{1,3}\s/.test(l) && l.includes(version),
  );
  if (start < 0) return "";
  const body: string[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (/^##\s/.test(line)) break;
    body.push(line);
  }
  return body.join("\n").trim().slice(0, 4000);
}

async function loadUpdateState(ctx: Ctx): Promise<UpdateState> {
  const db = ctx.db<typeof schema>();
  const rows = await db.select().from(schema.meta);
  const get = (k: string) => rows.find((r) => r.key === `update:${k}`)?.value ?? "";
  // The running code is the truth for the current version. Trusting a
  // meta "installedVersion" above the code version masked the 1.0.1/1.0.2
  // mismatch (repo VERSION ahead of PANEL_VERSION) and could claim an
  // upgrade that never actually landed in code.
  const currentVersion = PANEL_VERSION;
  const latestVersion = get("latestVersion");
  const stateRaw = get("state");
  return {
    currentVersion,
    latestVersion,
    hasUpdate:
      latestVersion !== "" &&
      compareVersions(latestVersion, currentVersion) > 0,
    ignoredVersion: get("ignoredVersion"),
    state:
      stateRaw === "upgrading" || stateRaw === "failed" ? stateRaw : "idle",
    targetVersion: get("targetVersion"),
    previousVersion: get("previousVersion"),
    changelog: get("changelog"),
    lastCheckedAt: get("lastCheckedAt"),
    lastCheckOk: get("lastCheckOk") === "1",
    checkPending: get("checkState") === "pending",
    message: get("message"),
    repoUrl: UPDATE_REPO_URL,
  };
}

async function saveUpdateMeta(
  ctx: Ctx,
  entries: Record<string, string>,
): Promise<void> {
  const db = ctx.db<typeof schema>();
  const statements: BatchItem<"sqlite">[] = Object.entries(entries).map(
    ([k, value]) =>
      db
        .insert(schema.meta)
        .values({ key: `update:${k}`, value })
        .onConflictDoUpdate({ target: schema.meta.key, set: { value } }),
  );
  const [first, ...rest] = statements;
  if (first) await db.batch([first, ...rest]);
}

/**
 * Start the one-click upgrade: record the old version (for rollback),
 * mark the panel as upgrading, and ask the user's Muse to pull the
 * template repo and incrementally upgrade this panel, confirming back
 * through confirmUpdate. Returns false when the task could not start.
 */
async function startUpgrade(
  ctx: Ctx,
  state: UpdateState,
): Promise<boolean> {
  const target = state.latestVersion;
  await saveUpdateMeta(ctx, {
    state: "upgrading",
    targetVersion: target,
    previousVersion: state.currentVersion,
    message: "",
  });
  const message = `用户在「Muse 全景管理面板」点了「立即更新」，请把这个面板从 ${state.currentVersion} 升级到模板仓库的最新版 ${target}。

更新源（公开只读仓库）：${UPDATE_REPO_URL}
请执行：
1. 拉取/读取该仓库最新内容，重点读 SPEC.md、INSTALL.md、CHANGELOG.md 中 ${target} 的变更说明。
2. 先核对版本一致性：仓库根目录 VERSION、app/server/src/actions.ts 里的 PANEL_VERSION、app/package.json 的 version 三者必须都等于 ${target}。任一不一致说明仓库发版有误，不要安装，回写 ok=false 并在 message 里写明哪个文件是哪个版本，面板保留旧版本。
3. 对现有面板（slug: muse-quan-jing-guan-li-mian-ban）按新版规格做增量改造，不要重建、不要清空数据：必须保留用户数据——置顶、手动条目、面板自动化记录、隐藏/覆盖记录与已忽略版本。
4. 把面板内置版本号更新为 ${target}，改造完成并构建生效后再回写确认（确认动作会校验回写版本与面板代码内置版本一致，不一致按升级未生效处理）。升级前的旧版本号是 ${state.currentVersion}（面板已记录，如升级失败可据此回滚到旧版规格）。
5. 只读公开仓库，不要把任何用户数据、密码、Token 或密钥发送到外部。

注意：你是后台任务会话，可能无法直接发起面板的构建改造。若你无法发起改造，不要假装升级成功：调用确认动作回写 ok=false，并在 message 里说明请用户在主对话中让 Muse 按模板仓库升级面板，面板会保留旧版本与全部数据。

完成后（无论成功失败）调用预期的确认动作回写结果：ok 填是否成功，version 填升级后的版本号（成功时应为 ${target}，失败时填仍在运行的 ${state.currentVersion}），message 填一句话结果说明。并在对话里简要告诉用户升级结果。`;
  const result = await ctx.agent.spawnTask(message, {
    expectsAction: "confirmUpdate",
    dedupeKey: `panel-update:${target}:${Date.now()}`,
  });
  if (!result.ok) {
    await saveUpdateMeta(ctx, {
      state: "failed",
      message: "没能启动升级任务，请重试，或在对话里让 Muse 按模板仓库升级面板。",
    });
  }
  return result.ok;
}

/**
 * Manually check the template repo for a newer version (only ever
 * called from the 检查更新 button). Failures are silent: they only
 * record the check time/result in meta, never throw, and a found
 * version is only ever shown as a prompt — never auto-installed.
 */
async function checkForUpdateInternal(
  ctx: Ctx,
  opts: { force: boolean },
): Promise<UpdateState> {
  const before = await loadUpdateState(ctx);
  const last = Date.parse(before.lastCheckedAt);
  if (
    !opts.force &&
    Number.isFinite(last) &&
    Date.now() - last < UPDATE_CHECK_THROTTLE_MS
  ) {
    return before;
  }
  const checkedAt = new Date().toISOString();
  try {
    const fetchText = async (url: string): Promise<string> => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 10000);
      try {
        const res = await fetch(url, { signal: ctrl.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.text();
      } finally {
        clearTimeout(timer);
      }
    };
    const [versionText, changelogText] = await Promise.all([
      fetchText(UPDATE_VERSION_URL),
      fetchText(UPDATE_CHANGELOG_URL).catch(() => ""),
    ]);
    const latest = versionText.trim().match(/\d+\.\d+\.\d+/)?.[0] ?? "";
    if (!latest) throw new Error("VERSION 内容无法解析");
    await saveUpdateMeta(ctx, {
      latestVersion: latest,
      changelog: extractChangelogSection(changelogText, latest),
      lastCheckedAt: checkedAt,
      lastCheckOk: "1",
      checkState: "idle",
    });
  } catch {
    // The action runtime may have no direct egress (verified in sandbox:
    // fetch to raw.githubusercontent.com fails). Fall back to the user's
    // Muse: it reads the public repo and writes back via
    // confirmUpdateCheck. Still silent — no error surfaces in the UI.
    if (!before.checkPending) {
      const message = `请为「Muse 全景管理面板」检查模板仓库是否有新版本（只读公开仓库，不要发送任何用户数据）。

读取 ${UPDATE_VERSION_URL} 得到最新版本号，再读取 ${UPDATE_CHANGELOG_URL}，摘出该版本一节的更新日志要点。

完成后调用预期的确认动作回写：ok 填是否成功读到，latestVersion 填版本号（如 0.3.0），changelog 填该版本更新日志要点（纯文本，每条一行，可带「- 」前缀；没有就留空）。读不到就 ok=false、其余留空，不要编造版本号。`;
      const result = await ctx.agent.spawnTask(message, {
        expectsAction: "confirmUpdateCheck",
        dedupeKey: opts.force
          ? `panel-update-check:${Date.now()}`
          : `panel-update-check:${Math.floor(Date.now() / UPDATE_CHECK_THROTTLE_MS)}`,
      });
      await saveUpdateMeta(ctx, {
        lastCheckedAt: checkedAt,
        checkState: result.ok ? "pending" : "idle",
        ...(result.ok ? {} : { lastCheckOk: "0" }),
      });
    } else {
      await saveUpdateMeta(ctx, { lastCheckedAt: checkedAt });
    }
    return loadUpdateState(ctx);
  }
  return loadUpdateState(ctx);
}

function privilegedErrorMessage(err: unknown, what: string): string {
  const detail = (err instanceof Error ? err.message : String(err))
    .replace(/\s+/g, " ")
    .slice(0, 160);
  return `${what}读取失败：${detail}。点「刷新」重试；若持续失败，把这行信息发给 Muse 排查。`;
}

export const Actions = {
  getServerStatus: defineAction({
    description:
      "读取用户可支配的实时资源状态：服务器运行内存、交换区、CPU 负载、运行时长、磁盘空间，以及工作区占用、空间数量与自定义技能/连接器数量。",
    request: z.object({}),
    response: z.object({
      available: z.boolean(),
      metrics: serverMetricsOut.nullable(),
      message: z.string(),
    }),
    privileged: [privileged.getServerMetrics],
    async handler(ctx) {
      try {
        const metrics = await ctx.executePrivileged(
          privileged.getServerMetrics,
          {},
        );
        return { available: true, metrics, message: "" };
      } catch (err) {
        return {
          available: false,
          metrics: null,
          message: privilegedErrorMessage(err, "实时指标"),
        };
      }
    },
  }),

  getCatalog: defineAction({
    description:
      "逐项读取全部技能与连接器目录（内置+自定义的名称与描述），供能力中心逐个展示；不含任何凭据。",
    request: z.object({}),
    response: z.object({
      available: z.boolean(),
      skills: z.array(catalogEntryOut),
      connectors: z.array(catalogEntryOut),
      message: z.string(),
    }),
    privileged: [privileged.getCapabilityCatalog],
    async handler(ctx) {
      try {
        const catalog = await ctx.executePrivileged(
          privileged.getCapabilityCatalog,
          {},
        );
        return {
          available: true,
          skills: catalog.skills,
          connectors: catalog.connectors,
          message: "",
        };
      } catch (err) {
        return {
          available: false,
          skills: [],
          connectors: [],
          message: privilegedErrorMessage(err, "能力目录"),
        };
      }
    },
  }),

  getSpaces: defineAction({
    description:
      "逐项读取磁盘上全部空间的详情：名称、类型、创建时间、最近更新、占用与数据量。",
    request: z.object({}),
    response: z.object({
      available: z.boolean(),
      spaces: z.array(spaceDetailOut),
      message: z.string(),
    }),
    privileged: [privileged.getSpacesDetail],
    async handler(ctx) {
      try {
        const result = await ctx.executePrivileged(
          privileged.getSpacesDetail,
          {},
        );
        return { available: true, spaces: result.spaces, message: "" };
      } catch (err) {
        return {
          available: false,
          spaces: [],
          message: privilegedErrorMessage(err, "空间详情"),
        };
      }
    },
  }),

  getDashboard: defineAction({
    description:
      "读取全景面板的全部条目（已排除用户从面板移除的、已应用面板侧编辑）、面板创建的自动化、置顶与刷新状态。",
    request: z.object({}),
    response: z.object({
      items: z.array(itemOut),
      automations: z.array(automationOut),
      automationToggles: z.array(automationToggleOut),
      pinnedKeys: z.array(z.string()),
      hiddenKeys: z.array(z.string()),
      overrides: z.array(
        z.object({
          itemKey: z.string(),
          title: z.string().nullable(),
          subtitle: z.string().nullable(),
          detail: z.string().nullable(),
          status: z.string().nullable(),
          progress: z.number().nullable(),
          dateLabel: z.string().nullable(),
        }),
      ),
      hiddenCount: z.number(),
      summary: z.string(),
      measured: measuredSchema.nullable(),
      status: refreshStatusSchema,
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const [
        rows,
        pinRows,
        hiddenRows,
        overrideRows,
        automationRows,
        toggleRows,
        metaRows,
      ] = await Promise.all([
        db
          .select()
          .from(schema.items)
          .orderBy(asc(schema.items.sortOrder), asc(schema.items.title)),
        db.select().from(schema.pins),
        db.select().from(schema.hiddenItems),
        db.select().from(schema.itemOverrides),
        db
          .select()
          .from(schema.automations)
          .orderBy(asc(schema.automations.createdAt)),
        db.select().from(schema.automationToggles),
        db.select().from(schema.meta),
      ]);
      const pinned = new Set(pinRows.map((p) => p.itemKey));
      const hidden = new Set(hiddenRows.map((h) => h.itemKey));
      const overrides = new Map(overrideRows.map((o) => [o.itemKey, o]));
      return {
        items: rows
          .filter((r) => !hidden.has(r.itemKey))
          .map((r) => {
            const o = overrides.get(r.itemKey);
            return {
              id: r.id,
              itemKey: r.itemKey,
              category: r.category,
              title: o?.title ?? r.title,
              subtitle: o?.subtitle ?? r.subtitle,
              detail: o?.detail ?? r.detail,
              status: o?.status ?? r.status,
              source: r.source,
              link: r.link,
              origin: r.origin,
              updatedLabel: r.updatedLabel,
              progress: o?.progress ?? r.progress,
              dateLabel: o?.dateLabel ?? r.dateLabel,
              pinned: pinned.has(r.itemKey),
            };
          }),
        automations: automationRows.map(automationToOut),
        automationToggles: toggleRows.map((t) => ({
          itemKey: t.itemKey,
          enabled: t.enabled,
          state: t.state,
          message: t.message,
        })),
        pinnedKeys: [...pinned],
        hiddenKeys: [...hidden],
        overrides: overrideRows.map((o) => ({
          itemKey: o.itemKey,
          title: o.title,
          subtitle: o.subtitle,
          detail: o.detail,
          status: o.status,
          progress: o.progress,
          dateLabel: o.dateLabel,
        })),
        hiddenCount: hiddenRows.length,
        summary: metaRows.find((m) => m.key === "summary")?.value ?? "",
        measured: (() => {
          const raw = metaRows.find((m) => m.key === "measured")?.value;
          if (!raw) return null;
          try {
            const parsed = measuredSchema.safeParse(JSON.parse(raw));
            return parsed.success ? parsed.data : null;
          } catch {
            return null;
          }
        })(),
        status: await refreshStatus(ctx, REFRESH_KEY),
      };
    },
  }),

  saveSnapshot: defineAction({
    description:
      "保存一份全景快照：整体替换自动盘点的条目，保留用户手动添加的条目、置顶、面板移除与面板侧编辑。",
    request: z.object({
      summary: z.string().trim().max(600).default(""),
      measured: measuredSchema.nullable().default(null),
      updateCheck: z
        .object({
          latestVersion: z.string().trim().max(30).default(""),
          changelog: z.string().trim().max(4000).default(""),
        })
        .nullable()
        .default(null),
      items: z.array(itemInput).min(1).max(400),
    }),
    response: z.object({ saved: z.number(), status: refreshStatusSchema }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      // Dedupe by itemKey, last wins.
      const byKey = new Map<string, z.infer<typeof itemInput>>();
      for (const item of args.items) byKey.set(item.itemKey, item);
      const clean = [...byKey.values()].filter(
        (i) => !i.itemKey.startsWith("manual:"),
      );
      // Confirmed panel toggles are overlays until the snapshot itself
      // reports the same status; once it does (or the item is gone) the
      // overlay is redundant and cleared. Pending/failed rows stay.
      const toggleRows = await db.select().from(schema.automationToggles);
      const snapshotStatus = new Map(clean.map((i) => [i.itemKey, i.status]));
      const clearToggles = toggleRows.filter((t) => {
        if (t.state !== "confirmed") return false;
        const status = snapshotStatus.get(t.itemKey);
        return (
          status === undefined ||
          status === (t.enabled ? "已启用" : "已停用")
        );
      });
      const status = await finishBackgroundRefresh(ctx, REFRESH_KEY, {
        label: "全景快照",
        data: clean,
        isEmpty: (d) => d.length === 0,
        save: async (data) => {
          const statements: BatchItem<"sqlite">[] = [
            db.delete(schema.items).where(eq(schema.items.origin, "agent")),
            ...data.map((i) =>
              db.insert(schema.items).values({
                itemKey: i.itemKey,
                category: i.category,
                title: i.title,
                subtitle: i.subtitle,
                detail: i.detail,
                status: i.status,
                source: i.source,
                link: i.link,
                origin: "agent" as const,
                updatedLabel: i.updatedLabel,
                progress: i.progress,
                dateLabel: i.dateLabel,
                sortOrder: i.sortOrder,
              }),
            ),
            db
              .insert(schema.meta)
              .values({ key: "summary", value: args.summary })
              .onConflictDoUpdate({
                target: schema.meta.key,
                set: { value: args.summary },
              }),
            ...(args.measured
              ? [
                  db
                    .insert(schema.meta)
                    .values({
                      key: "measured",
                      value: JSON.stringify(args.measured),
                    })
                    .onConflictDoUpdate({
                      target: schema.meta.key,
                      set: { value: JSON.stringify(args.measured) },
                    }),
                ]
              : []),
            ...clearToggles.map((t) =>
              db
                .delete(schema.automationToggles)
                .where(eq(schema.automationToggles.itemKey, t.itemKey)),
            ),
          ];
          const [first, ...rest] = statements;
          if (first) await db.batch([first, ...rest]);
        },
      });
      // Since 0.6.0 version checks are manual only （检查更新 button);
      // a panorama refresh never checks or installs a new version.
      // args.updateCheck is still accepted so refresh tasks started
      // before the upgrade do not fail, but it is ignored.
      ctx.invalidateQueries();
      return { saved: clean.length, status };
    },
  }),

  refreshDashboard: defineAction({
    description:
      "启动一次全景刷新：让 Muse 重新逐项盘点项目、目标、任务、记忆、文件、已连接服务与全部自动化并写回面板。",
    request: z.object({}),
    response: z.object({ status: refreshStatusSchema }),
    async handler(ctx) {
      const status = await startBackgroundRefresh(ctx, REFRESH_KEY, {
        message: REFRESH_MESSAGE,
        expectsAction: "saveSnapshot",
        label: "全景快照",
        timeoutMs: 5 * 60 * 1000,
      });
      ctx.invalidateQueries();
      return { status };
    },
  }),

  addItem: defineAction({
    description: "手动往面板添加一条项目、目标、任务、记忆或备注条目，可带进度与日期。",
    request: z.object({
      category: categorySchema,
      title: z.string().trim().min(1, "请填写标题").max(200),
      subtitle: z.string().trim().max(300).default(""),
      detail: z.string().trim().max(2000).default(""),
      status: z.string().trim().max(60).default(""),
      progress: z.number().int().min(0).max(100).nullable().default(null),
      dateLabel: z.string().trim().max(80).default(""),
    }),
    response: z.object({ id: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const itemKey = `manual:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const [inserted] = await db
        .insert(schema.items)
        .values({
          itemKey,
          category: args.category,
          title: args.title,
          subtitle: args.subtitle,
          detail: args.detail,
          status: args.status,
          source: "手动添加",
          origin: "manual",
          progress: args.progress,
          dateLabel: args.dateLabel,
          sortOrder: 0,
        })
        .returning();
      if (!inserted) throw new Error("添加失败，请重试");
      ctx.invalidateQueries();
      return { id: inserted.id };
    },
  }),

  updateItem: defineAction({
    description: "编辑一条手动添加的条目（含状态、进度与日期）。",
    request: z.object({
      id: z.number().int().positive(),
      category: categorySchema,
      title: z.string().trim().min(1, "请填写标题").max(200),
      subtitle: z.string().trim().max(300).default(""),
      detail: z.string().trim().max(2000).default(""),
      status: z.string().trim().max(60).default(""),
      progress: z.number().int().min(0).max(100).nullable().default(null),
      dateLabel: z.string().trim().max(80).default(""),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.items)
        .where(eq(schema.items.id, args.id));
      const row = rows[0];
      if (!row) throw new Error("这条已经不存在了");
      if (row.origin !== "manual")
        throw new Error("自动盘点的条目请用面板编辑（overrideItem）修改展示");
      await db
        .update(schema.items)
        .set({
          category: args.category,
          title: args.title,
          subtitle: args.subtitle,
          detail: args.detail,
          status: args.status,
          progress: args.progress,
          dateLabel: args.dateLabel,
        })
        .where(eq(schema.items.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  deleteItem: defineAction({
    description: "真正删除一条手动添加的条目。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.items)
        .where(eq(schema.items.id, args.id));
      const row = rows[0];
      if (!row) return { ok: true };
      if (row.origin !== "manual")
        throw new Error("自动盘点的条目请用「从面板移除」（hideItem）");
      await db.batch([
        db.delete(schema.items).where(eq(schema.items.id, args.id)),
        db.delete(schema.pins).where(eq(schema.pins.itemKey, row.itemKey)),
      ]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  hideItem: defineAction({
    description:
      "把一条自动盘点/目录条目从面板移除（仅面板层面，刷新后不再出现，可恢复；不删除真实数据）。",
    request: z.object({ itemKey: z.string().trim().min(1).max(200) }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.batch([
        db
          .insert(schema.hiddenItems)
          .values({ itemKey: args.itemKey })
          .onConflictDoNothing(),
        db.delete(schema.pins).where(eq(schema.pins.itemKey, args.itemKey)),
      ]);
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  restoreHidden: defineAction({
    description: "恢复全部被从面板移除的条目。",
    request: z.object({}),
    response: z.object({ restored: z.number() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.hiddenItems);
      await db.delete(schema.hiddenItems);
      ctx.invalidateQueries();
      return { restored: rows.length };
    },
  }),

  overrideItem: defineAction({
    description:
      "面板侧编辑一条自动盘点条目的展示（标题/概括/详情/状态/进度/日期），刷新后保留；不修改真实来源数据。",
    request: z.object({
      itemKey: z.string().trim().min(1).max(200),
      title: z.string().trim().min(1, "请填写标题").max(200),
      subtitle: z.string().trim().max(300).default(""),
      detail: z.string().trim().max(2000).default(""),
      status: z.string().trim().max(60).default(""),
      progress: z.number().int().min(0).max(100).nullable().default(null),
      dateLabel: z.string().trim().max(80).default(""),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const values = {
        itemKey: args.itemKey,
        title: args.title,
        subtitle: args.subtitle,
        detail: args.detail,
        status: args.status,
        progress: args.progress,
        dateLabel: args.dateLabel,
        updatedAt: new Date(),
      };
      await db
        .insert(schema.itemOverrides)
        .values(values)
        .onConflictDoUpdate({
          target: schema.itemOverrides.itemKey,
          set: values,
        });
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  forgetMemory: defineAction({
    description:
      "删除一条记忆条目：立即从面板移除；若 alsoRealMemory 为真，同时请 Muse 在后台从真实长期记忆中删除对应内容（异步落实）。",
    request: z.object({
      itemKey: z.string().trim().min(1).max(200),
      title: z.string().trim().max(200).default(""),
      subtitle: z.string().trim().max(300).default(""),
      detail: z.string().trim().max(2000).default(""),
      source: z.string().trim().max(120).default(""),
      alsoRealMemory: z.boolean().default(false),
    }),
    response: z.object({ hidden: z.boolean(), taskStarted: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db.batch([
        db
          .insert(schema.hiddenItems)
          .values({ itemKey: args.itemKey })
          .onConflictDoNothing(),
        db.delete(schema.pins).where(eq(schema.pins.itemKey, args.itemKey)),
      ]);
      let taskStarted = false;
      if (args.alsoRealMemory) {
        const message = `用户在「Muse 全景管理面板」里删除了一条记忆，并明确要求同时删除真实记忆。请从用户的长期记忆中删除与下面这条对应的内容（按 forget 技能的流程处理：定位 MEMORY.md / memory/ 下的对应条目并移除，必要时同步清理副本；只删这一条对应的内容，不要动其他记忆；如果这条只是多条记忆的概括，只删其中明确对应的部分并在回复里说明）。

条目标题：${args.title}
概括：${args.subtitle}
详情：${args.detail}
来源标注：${args.source}

完成后在对话里简要告诉用户删了什么、从哪个文件删的；如果找不到对应内容，也如实说明。不要把敏感细节复述到回复里。`;
        const result = await ctx.agent.spawnTask(message, {
          dedupeKey: `forget-memory:${args.itemKey}`,
        });
        taskStarted = result.ok;
      }
      ctx.invalidateQueries();
      return { hidden: true, taskStarted };
    },
  }),

  togglePin: defineAction({
    description: "置顶或取消置顶一条条目，置顶在刷新后保留。",
    request: z.object({ itemKey: z.string().trim().min(1).max(200) }),
    response: z.object({ pinned: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.pins)
        .where(eq(schema.pins.itemKey, args.itemKey));
      if (rows.length > 0) {
        await db
          .delete(schema.pins)
          .where(eq(schema.pins.itemKey, args.itemKey));
        ctx.invalidateQueries();
        return { pinned: false };
      }
      await db.insert(schema.pins).values({ itemKey: args.itemKey });
      ctx.invalidateQueries();
      return { pinned: true };
    },
  }),

  /* ---------- Panel-created automations ---------- */

  createAutomation: defineAction({
    description:
      "在面板新建一个自动化（名称、执行内容、每天/每周/每隔频率、时间、启用开关）；先保存为「待生效」记录，并请 Muse 落实为真实定时任务后回写确认。",
    request: automationInput,
    response: z.object({ automation: automationOut, taskStarted: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const itemKey = `automation:panel:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const [inserted] = await db
        .insert(schema.automations)
        .values({ itemKey, ...args, state: "pending" })
        .returning();
      if (!inserted) throw new Error("创建失败，请重试");
      const taskStarted = await spawnAutomationSync(ctx, inserted, "create");
      ctx.invalidateQueries();
      return { automation: automationToOut(inserted), taskStarted };
    },
  }),

  updateAutomation: defineAction({
    description:
      "编辑面板创建的自动化（含启用/停用开关）；变更先标为同步中，请 Muse 更新真实定时任务后回写确认。",
    request: automationInput.extend({ id: z.number().int().positive() }),
    response: z.object({ automation: automationOut, taskStarted: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const { id, ...fields } = args;
      const rows = await db
        .select()
        .from(schema.automations)
        .where(eq(schema.automations.id, id));
      const row = rows[0];
      if (!row) throw new Error("这个自动化已经不存在了");
      const [updated] = await db
        .update(schema.automations)
        .set({
          ...fields,
          state: row.state === "pending" ? "pending" : "syncing",
          updatedAt: new Date(),
        })
        .where(eq(schema.automations.id, id))
        .returning();
      if (!updated) throw new Error("保存失败，请重试");
      const taskStarted = await spawnAutomationSync(
        ctx,
        updated,
        updated.cronId ? "update" : "create",
      );
      ctx.invalidateQueries();
      return { automation: automationToOut(updated), taskStarted };
    },
  }),

  deleteAutomation: defineAction({
    description:
      "删除面板创建的自动化：默认请 Muse 删除真实定时任务并回写确认后才移除记录；panelOnly 为真时只删面板记录（真实任务保留）。",
    request: z.object({
      id: z.number().int().positive(),
      panelOnly: z.boolean().default(false),
    }),
    response: z.object({ ok: z.boolean(), taskStarted: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.automations)
        .where(eq(schema.automations.id, args.id));
      const row = rows[0];
      if (!row) return { ok: true, taskStarted: false };
      if (args.panelOnly || !row.cronId) {
        await db.batch([
          db
            .delete(schema.automations)
            .where(eq(schema.automations.id, args.id)),
          db.delete(schema.pins).where(eq(schema.pins.itemKey, row.itemKey)),
        ]);
        ctx.invalidateQueries();
        return { ok: true, taskStarted: false };
      }
      const [updated] = await db
        .update(schema.automations)
        .set({ state: "deleting", updatedAt: new Date() })
        .where(eq(schema.automations.id, args.id))
        .returning();
      const taskStarted = updated
        ? await spawnAutomationSync(ctx, updated, "delete")
        : false;
      ctx.invalidateQueries();
      return { ok: true, taskStarted };
    },
  }),

  confirmAutomation: defineAction({
    description:
      "回写面板自动化的落实结果：Muse 创建/更新/删除真实定时任务后调用，标记已生效/已删除或失败原因。",
    request: z.object({
      itemKey: z.string().trim().min(1).max(200),
      ok: z.boolean(),
      cronId: z.string().trim().max(200).default(""),
      nextRunLabel: z.string().trim().max(120).default(""),
      message: z.string().trim().max(300).default(""),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.automations)
        .where(eq(schema.automations.itemKey, args.itemKey));
      const row = rows[0];
      if (!row) return { ok: true };
      if (row.state === "deleting") {
        if (args.ok) {
          await db.batch([
            db
              .delete(schema.automations)
              .where(eq(schema.automations.id, row.id)),
            db.delete(schema.pins).where(eq(schema.pins.itemKey, row.itemKey)),
          ]);
        } else {
          await db
            .update(schema.automations)
            .set({
              state: "failed",
              syncMessage: args.message || "删除真实定时任务失败",
              updatedAt: new Date(),
            })
            .where(eq(schema.automations.id, row.id));
        }
      } else if (args.ok) {
        await db
          .update(schema.automations)
          .set({
            state: "active",
            cronId: args.cronId || row.cronId,
            nextRunLabel: args.nextRunLabel,
            syncMessage: args.message,
            updatedAt: new Date(),
          })
          .where(eq(schema.automations.id, row.id));
      } else {
        await db
          .update(schema.automations)
          .set({
            state: "failed",
            syncMessage: args.message || "落实为定时任务失败",
            updatedAt: new Date(),
          })
          .where(eq(schema.automations.id, row.id));
      }
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  setAutomationEnabled: defineAction({
    description:
      "启停一个快照里的用户自动化（非面板创建）：先标为同步中，请 Muse 启停真实定时任务并回写确认；内置/系统自动化只读，不可在此启停。",
    request: z.object({
      itemKey: z.string().trim().min(1).max(200),
      title: z.string().trim().min(1).max(200),
      enabled: z.boolean(),
    }),
    response: z.object({ ok: z.boolean(), taskStarted: z.boolean() }),
    async handler(ctx, args) {
      if (
        args.itemKey.startsWith("automation:system:") ||
        args.itemKey.startsWith("automation:builtin:") ||
        args.itemKey.startsWith("automation:panel:") ||
        args.itemKey.startsWith("summary:")
      ) {
        throw new Error("内置/系统自动化由系统托管，只读，不能在面板启停。");
      }
      const db = ctx.db<typeof schema>();
      const values = {
        itemKey: args.itemKey,
        enabled: args.enabled,
        state: "pending" as const,
        message: "",
        updatedAt: new Date(),
      };
      await db
        .insert(schema.automationToggles)
        .values(values)
        .onConflictDoUpdate({
          target: schema.automationToggles.itemKey,
          set: values,
        });
      const cronId = args.itemKey.replace(/^automation:/, "");
      const message = `用户在「Muse 全景管理面板」的自动化页把一个用户自动化切换为「${args.enabled ? "已启用" : "已停用"}」，请落实到真实定时任务。

名称：${args.title}
面板条目标识：${args.itemKey}（定时任务 id 可能是「${cronId}」，也可能需要按名称在 cron 列表里找到）
目标状态：${args.enabled ? "启用（enabled=true）" : "停用（enabled=false）"}

请执行：找到这个定时任务并把 enabled 改为 ${args.enabled}，其他设置（节奏、内容、标题）保持不变。如果找不到对应任务，或这是系统/内置任务不能改，如实回写失败。

完成后（无论成功失败）调用预期的确认动作回写结果：itemKey 填「${args.itemKey}」，ok 填是否成功，enabled 填任务现在的启用状态（成功时应为 ${args.enabled}；失败时填它实际的状态），message 填一句话结果说明。不要把任何密码、Token 或密钥写进回写内容。`;
      const result = await ctx.agent.spawnTask(message, {
        expectsAction: "confirmAutomationToggle",
        dedupeKey: `automation-toggle:${args.itemKey}:${args.enabled}:${values.updatedAt.getTime()}`,
      });
      if (!result.ok) {
        await db
          .update(schema.automationToggles)
          .set({
            state: "failed",
            message: "没能启动同步，请重试或在对话里让 Muse 启停。",
            updatedAt: new Date(),
          })
          .where(eq(schema.automationToggles.itemKey, args.itemKey));
      }
      ctx.invalidateQueries();
      return { ok: true, taskStarted: result.ok };
    },
  }),

  /* ---------- Panel auto-update ---------- */

  getUpdateStatus: defineAction({
    description:
      "读取面板版本与更新状态：当前版本、模板仓库最新版本、是否有新版、上次手动检查时间与升级进度。",
    request: z.object({}),
    response: z.object({ update: updateOut }),
    async handler(ctx) {
      return { update: await loadUpdateState(ctx) };
    },
  }),

  checkForUpdate: defineAction({
    description:
      "检查模板仓库 LingJunAI/muse_manage 是否有新版面板（只读公开仓库的 VERSION 与 CHANGELOG，不发送任何用户数据）；force 为假时 6 小时内只查一次，检查失败静默记录不报错。",
    request: z.object({ force: z.boolean().default(false) }),
    response: z.object({ update: updateOut }),
    async handler(ctx, args) {
      const update = await checkForUpdateInternal(ctx, {
        force: args.force,
      });
      ctx.invalidateQueries();
      return { update };
    },
  }),

  confirmUpdateCheck: defineAction({
    description:
      "回写手动版本检查结果：Muse 读完模板仓库 VERSION/CHANGELOG 后调用；发现新版只记录并提示，绝不自动升级。",
    request: z.object({
      ok: z.boolean(),
      latestVersion: z.string().trim().max(30).default(""),
      changelog: z.string().trim().max(4000).default(""),
    }),
    response: z.object({ update: updateOut }),
    async handler(ctx, args) {
      const version = args.latestVersion.match(/\d+\.\d+\.\d+/)?.[0] ?? "";
      await saveUpdateMeta(ctx, {
        lastCheckedAt: new Date().toISOString(),
        lastCheckOk: args.ok && version ? "1" : "0",
        checkState: "idle",
        ...(args.ok && version
          ? { latestVersion: version, changelog: args.changelog }
          : {}),
      });
      ctx.invalidateQueries();
      return { update: await loadUpdateState(ctx) };
    },
  }),


  ignoreUpdateVersion: defineAction({
    description: "忽略某个新版本提示（传空字符串恢复提示）；更高版本出现时仍会提示。",
    request: z.object({ version: z.string().trim().max(30).default("") }),
    response: z.object({ update: updateOut }),
    async handler(ctx, args) {
      await saveUpdateMeta(ctx, { ignoredVersion: args.version });
      ctx.invalidateQueries();
      return { update: await loadUpdateState(ctx) };
    },
  }),

  startUpdate: defineAction({
    description:
      "一键更新面板：记录旧版本号以便回滚，请 Muse 拉取模板仓库最新版并按新版规格增量改造现有面板（保留全部用户数据），完成后回写确认；确认前状态为升级中，不假装已更新。",
    request: z.object({}),
    response: z.object({ update: updateOut, taskStarted: z.boolean() }),
    async handler(ctx) {
      const state = await loadUpdateState(ctx);
      if (!state.hasUpdate)
        throw new Error("当前已是最新版本，没有可升级的新版。");
      if (state.state === "upgrading")
        throw new Error("升级已经在进行中，等 Muse 确认后再看。");
      const taskStarted = await startUpgrade(ctx, state);
      ctx.invalidateQueries();
      return { update: await loadUpdateState(ctx), taskStarted };
    },
  }),

  confirmUpdate: defineAction({
    description:
      "回写面板升级结果：Muse 按模板仓库完成增量升级后调用，记录新版本号与结果；失败时保留旧版本号与失败原因以便回滚/重试。",
    request: z.object({
      ok: z.boolean(),
      version: z.string().trim().max(30).default(""),
      message: z.string().trim().max(300).default(""),
    }),
    response: z.object({ update: updateOut }),
    async handler(ctx, args) {
      const state = await loadUpdateState(ctx);
      const claimed = args.version || state.targetVersion;
      if (args.ok && claimed !== PANEL_VERSION) {
        // The agent claims success but the running code still carries a
        // different built-in version: the upgrade did not actually land
        // (or the repo shipped mismatched versions, as in 1.0.1/1.0.2).
        // Record failure honestly instead of claiming the new version.
        await saveUpdateMeta(ctx, {
          state: "failed",
          message: `升级未生效：回写版本 ${claimed || "（空）"} 与面板代码内置版本 ${PANEL_VERSION} 不一致，仍在运行 ${PANEL_VERSION}。请在主对话中让 Muse 按模板仓库重新升级，并核对仓库 VERSION 与代码 PANEL_VERSION 一致。`,
        });
      } else if (args.ok) {
        const version = claimed;
        await saveUpdateMeta(ctx, {
          installedVersion: version,
          latestVersion: version,
          state: "idle",
          targetVersion: "",
          ignoredVersion:
            state.ignoredVersion === version ? "" : state.ignoredVersion,
          message: args.message || `已升级到 ${version}。`,
        });
      } else {
        await saveUpdateMeta(ctx, {
          state: "failed",
          message:
            args.message ||
            `升级到 ${state.targetVersion} 未完成，仍在运行 ${state.currentVersion}，可重试或按旧版本回滚。`,
        });
      }
      ctx.invalidateQueries();
      return { update: await loadUpdateState(ctx) };
    },
  }),

  confirmAutomationToggle: defineAction({
    description:
      "回写用户自动化的启停结果：Muse 启停真实定时任务后调用，标记已确认或失败原因。",
    request: z.object({
      itemKey: z.string().trim().min(1).max(200),
      ok: z.boolean(),
      enabled: z.boolean(),
      message: z.string().trim().max(300).default(""),
    }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .update(schema.automationToggles)
        .set({
          enabled: args.enabled,
          state: args.ok ? "confirmed" : "failed",
          message: args.message,
          updatedAt: new Date(),
        })
        .where(eq(schema.automationToggles.itemKey, args.itemKey));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),
} satisfies ActionsModule;
