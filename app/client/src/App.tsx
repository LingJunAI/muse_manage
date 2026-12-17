/**
 * Muse 全景管理面板 1.0.3 —— 实机源码脱敏移植（仓库 LingJunAI/muse_manage）。
 * 界面结构、命名、文案、版式与取数口径与作者面板实机逐字一致；
 * 显示的数据全部来自安装者自己的环境（server/src/actions.ts 动作），
 * 本文件不含作者任何数据。安装时逐字复制，禁止凭规格重新设计。
 */
import { useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshStatusLine, SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import {
AlarmClock,
Blocks,
Brain,
CalendarClock,
CalendarDays,
Check,
CheckSquare,
ChevronDown,
ChevronRight,
Clock,
Cpu,
Database,
Download,
ExternalLink,
FileText,
FolderKanban,
Gauge,
HardDrive,
LayoutDashboard,
LayoutGrid,
Lock,
MemoryStick,
Pencil,
Pin,
PinOff,
Plug,
Plus,
Puzzle,
RefreshCw,
RotateCcw,
Search,
Server,
Shapes,
Sparkles,
Target,
Timer,
Trash2,
Workflow,
X,
} from "lucide-react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();

type Dashboard = ApiResponse<typeof api, "getDashboard">;
type ServerStatus = ApiResponse<typeof api, "getServerStatus">;
type ServerMetrics = NonNullable<ServerStatus["metrics"]>;
type Catalog = ApiResponse<typeof api, "getCatalog">;
type SpacesResp = ApiResponse<typeof api, "getSpaces">;
type Item = Dashboard["items"][number] & {
  /** Desired/confirmed switch position for automations, when known. */
  toggleEnabled?: boolean;
  /** Panel switch sync state for automations (pending/confirmed/failed). */
  toggleState?: "pending" | "confirmed" | "failed";
};
type Automation = Dashboard["automations"][number];
type Measured = Dashboard["measured"];
type UpdateInfo = ApiResponse<typeof api, "getUpdateStatus">["update"];
type Category = Item["category"];

const CATEGORY_LABEL: Record<Category, string> = {
  space: "空间",
  project: "项目",
  goal: "目标",
  task: "任务",
  memory: "记忆",
  file: "文件",
  skill: "技能",
  connector: "连接器",
  automation: "自动化",
  activity: "动态",
  reference: "参考",
};

const CATEGORY_ICON: Record<Category, typeof LayoutGrid> = {
  space: LayoutGrid,
  project: FolderKanban,
  goal: Target,
  task: CheckSquare,
  memory: Brain,
  file: FileText,
  skill: Sparkles,
  connector: Blocks,
  automation: AlarmClock,
  activity: RefreshCw,
  reference: Puzzle,
};

const CATEGORY_ORDER = Object.keys(CATEGORY_LABEL) as Category[];

/* Azure / mist-blue family, varied enough to tell categories apart. */
const CATEGORY_COLORS: Record<Category, string> = {
  space: "#1479b8",
  project: "#1a9e8f",
  goal: "#5b7fd4",
  task: "#e0a63f",
  memory: "#7a6fd0",
  file: "#4a90c4",
  skill: "#22a7c9",
  connector: "#2c7a9e",
  automation: "#3d6fb8",
  activity: "#7fa8c4",
  reference: "#a9c7de",
};

type TabId =
  | "overview"
  | "resources"
  | "spaces"
  | "memory"
  | "ability"
  | "automation"
  | "all";

const TABS: { id: TabId; label: string; short: string; cats: Category[] | null }[] = [
  { id: "overview", label: "总览", short: "总览", cats: null },
  { id: "resources", label: "资源", short: "资源", cats: [] },
  { id: "spaces", label: "空间与项目", short: "空间", cats: ["space", "project", "goal", "task"] },
  { id: "memory", label: "记忆与文件", short: "记忆", cats: ["memory", "file"] },
  { id: "ability", label: "能力中心", short: "能力", cats: ["skill", "connector"] },
  { id: "automation", label: "自动化", short: "自动", cats: ["automation"] },
  { id: "all", label: "全部", short: "全部", cats: null },
];

const TAB_ICON: Record<TabId, typeof LayoutGrid> = {
  overview: LayoutDashboard,
  resources: Gauge,
  spaces: FolderKanban,
  memory: Brain,
  ability: Sparkles,
  automation: CalendarClock,
  all: Shapes,
};

const EMPTY_HINT: Partial<Record<Category, string>> = {
  space: "磁盘上还没有空间。在对话里让 Muse 创建一个空间后，这里会实时出现。",
  project: "还没有项目。点下方按钮手动添加，或在对话里开始一个项目后刷新。",
  goal: "还没有目标。点下方按钮添加，或在对话里设定目标后刷新。",
  task: "还没有任务。点下方按钮添加一条，或让 Muse 跟踪事项后刷新。",
  memory: "长期记忆还是空的。和 Muse 多聊聊、告诉它你的偏好后，这里会充实起来；也可以手动添加一条。",
  file: "还没有登记的文件。点下方按钮添加，或让 Muse 生成文档后刷新。",
  skill: "还没有读到技能目录。点「刷新全景」或稍后重试。",
  connector: "还没有读到连接器目录。点「刷新全景」或稍后重试。",
  automation: "还没有自动化。点「新建自动化」创建第一个。",
  activity: "暂无最近动态。",
};

/** Categories the user can add by hand from section empty states. */
const ADDABLE: Category[] = ["project", "goal", "task", "memory", "file"];
/** Categories with card-level quick actions （编辑/删除/完成）. */
const MANAGEABLE: Category[] = ["project", "goal", "task", "memory", "file"];

function statusTone(status: string): string {
  if (/失败/.test(status)) return "text-red-700 border-red-300";
  if (/进行|启用|已连接|活跃|运行|自定义/.test(status))
    return "text-[var(--accent)] border-[var(--accent)]";
  if (/停用|暂停|为空|未|待|同步|删除中/.test(status))
    return "text-[var(--amber)] border-[var(--amber)]";
  return "text-[var(--dim)] border-[var(--border)]";
}

function countMatching(items: Item[], pattern: RegExp): number {
  return items.filter((i) => pattern.test(i.status)).length;
}

/**
 * Snapshot placeholder rows ("暂无目标", status 为空) explain an empty
 * category, but they are not resources: counts, charts and lists exclude
 * them, and the section shows an empty state with an add button instead.
 */
function isPlaceholder(item: Item): boolean {
  return item.status.trim() === "为空";
}

/** Legacy catalog/system summary rows are meta entries, not resources. */
function isSummary(item: Item): boolean {
  return item.itemKey.startsWith("summary:");
}

function excludedFromCounts(item: Item): boolean {
  return (
    isPlaceholder(item) ||
    (item.category === "automation" && isSummary(item))
  );
}

function isPanelAutomation(item: Item): boolean {
  return item.itemKey.startsWith("automation:panel:");
}

/** Built-in tasks (heartbeat, feature tour) are not user-created. */
function isBuiltinAutomation(item: Item): boolean {
  return (
    item.category === "automation" &&
    !isPanelAutomation(item) &&
    (item.itemKey.startsWith("automation:builtin:") ||
      item.subtitle.startsWith("内置任务") ||
      /heartbeat|agentic-feature-tour/.test(item.itemKey) ||
      /心跳检查|功能导览/.test(item.title))
  );
}

function isSystemAutomation(item: Item): boolean {
  return (
    item.category === "automation" &&
    (item.itemKey.startsWith("automation:system:") ||
      item.subtitle.startsWith("系统任务"))
  );
}

/**
 * Who owns an automation decides whether its switch works: panel/user
 * automations are switchable (via Muse sync), built-in/system ones are
 * system-managed and read-only in the panel.
 */
type AutomationKind = "panel" | "user" | "builtin" | "system" | "summary";

function automationKind(item: Item): AutomationKind {
  if (isSummary(item)) return "summary";
  if (isPanelAutomation(item)) return "panel";
  if (isSystemAutomation(item)) return "system";
  if (isBuiltinAutomation(item)) return "builtin";
  return "user";
}

function isReadonlyAutomation(item: Item): boolean {
  const kind = automationKind(item);
  return kind === "builtin" || kind === "system";
}

/** feed-pulse-00..23: one system task per hour for the Feed. */
function isFeedPulse(item: Item): boolean {
  return /feed-pulse/.test(item.itemKey) || /feed-pulse/.test(item.title);
}

/** Activity subtitles often repeat the date already shown as updatedLabel. */
function displaySubtitle(item: Item): string {
  const sub = item.subtitle.trim();
  const label = item.updatedLabel.trim();
  if (label && sub.startsWith(label)) {
    return sub.slice(label.length).replace(/^[\s·:：-]+/, "");
  }
  return sub;
}

function formatBytes(bytes: number): string {
  const gib = bytes / 1024 ** 3;
  if (gib >= 1) return `${gib.toFixed(2)} GB`;
  const mib = bytes / 1024 ** 2;
  if (mib >= 1) return `${mib.toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

function formatDateLabel(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

const WEEKDAY_LABEL = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];

function scheduleLabel(a: Automation): string {
  if (a.freqKind === "daily") return `每天 ${a.timeLabel}`;
  if (a.freqKind === "weekly")
    return `每${WEEKDAY_LABEL[a.weekday] ?? "周一"} ${a.timeLabel}`;
  return `每隔 ${a.intervalValue} ${a.intervalUnit === "hour" ? "小时" : "分钟"}`;
}

function automationStatus(a: Automation): string {
  if (a.state === "pending") return "待生效";
  if (a.state === "syncing") return "同步中";
  if (a.state === "deleting") return "删除中";
  if (a.state === "failed") return "同步失败";
  return a.enabled ? "已启用" : "已停用";
}

/** Panel-side estimate of the next run; the agent-confirmed label wins. */
function nextRunEstimate(a: Automation): string {
  if (!a.enabled) return "";
  const now = new Date();
  let next: Date | null = null;
  if (a.freqKind === "interval") {
    const stepMs =
      a.intervalValue * (a.intervalUnit === "hour" ? 3600_000 : 60_000);
    const start = new Date(a.createdAt).getTime();
    if (!Number.isNaN(start) && stepMs > 0) {
      const k = Math.max(1, Math.floor((now.getTime() - start) / stepMs) + 1);
      next = new Date(start + k * stepMs);
    }
  } else {
    const [h = 9, m = 0] = a.timeLabel.split(":").map(Number);
    const candidate = new Date(now);
    candidate.setHours(h, m, 0, 0);
    if (a.freqKind === "daily") {
      if (candidate <= now) candidate.setDate(candidate.getDate() + 1);
      next = candidate;
    } else {
      // JS getDay: 0=周日..6=周六; our weekday: 1=周一..7=周日.
      const targetDay = a.weekday % 7;
      let add = (targetDay - now.getDay() + 7) % 7;
      if (add === 0 && candidate <= now) add = 7;
      candidate.setDate(candidate.getDate() + add);
      next = candidate;
    }
  }
  if (!next) return "";
  const time = next.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const sameDay = next.toDateString() === now.toDateString();
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (sameDay) return `今天 ${time}`;
  if (next.toDateString() === tomorrow.toDateString()) return `明天 ${time}`;
  return `${next.getMonth() + 1}月${next.getDate()}日 ${time}`;
}

interface DerivedServer {
  memUsed: number;
  memPercent: number;
  memEffectiveBytes: number;
  memBalloonBytes: number;
  swapUsed: number;
  diskUsed: number | null;
  diskAvail: number | null;
  diskPercent: number | null;
  diskQuotaUnknown: boolean;
  loadRatioPercent: number;
  health: { label: string; tone: string };
}

function deriveServer(metrics: ServerMetrics): DerivedServer {
  // Balloon memory is reserved/reclaimed by the host hypervisor: it is part
  // of the nominal total but not usable by (or used by) anything here, so
  // usage and health are computed against effective memory instead.
  const balloon = Math.min(
    Math.max(0, metrics.memBalloonBytes),
    Math.max(0, metrics.memTotalBytes - metrics.memAvailableBytes),
  );
  const memEffectiveBytes = Math.max(1, metrics.memTotalBytes - balloon);
  const memUsed = Math.max(0, memEffectiveBytes - metrics.memAvailableBytes);
  const memPercent = (memUsed / memEffectiveBytes) * 100;
  const swapUsed = Math.max(0, metrics.swapTotalBytes - metrics.swapFreeBytes);
  // df accounting: used = total - free (bfree); available (bavail)
  // excludes root-reserved blocks and is shown separately.
  const rawDiskUsed =
    metrics.diskTotalBytes != null && metrics.diskFreeBytes != null
      ? metrics.diskTotalBytes - metrics.diskFreeBytes
      : null;
  const diskAvail = metrics.diskAvailBytes ?? metrics.diskFreeBytes;
  const diskUsed = rawDiskUsed != null && rawDiskUsed > 0 ? rawDiskUsed : null;
  const diskQuotaUnknown =
    rawDiskUsed != null &&
    rawDiskUsed <= 0 &&
    (metrics.diskTotalBytes ?? 0) > 0;
  const diskPercent =
    diskUsed != null && metrics.diskTotalBytes
      ? (diskUsed / metrics.diskTotalBytes) * 100
      : null;
  const health =
    memPercent >= 92
      ? { label: "内存紧张", tone: "text-[#c0392b] border-[#c0392b]" }
      : memPercent >= 80
        ? { label: "内存偏高", tone: "text-[var(--amber)] border-[var(--amber)]" }
        : { label: "运行中", tone: "text-[var(--accent)] border-[var(--accent)]" };
  return {
    memUsed,
    memPercent,
    memEffectiveBytes,
    memBalloonBytes: balloon,
    swapUsed,
    diskUsed,
    diskAvail,
    diskPercent,
    diskQuotaUnknown,
    loadRatioPercent:
      metrics.cpuCores > 0 ? (metrics.load1 / metrics.cpuCores) * 100 : 0,
    health,
  };
}

/**
 * The panel process sees a quota disk view and only a subset of the
 * workspace, so agent-measured snapshot figures (df/du at refresh
 * time) replace those live values when present. Callers label the
 * substitution as 快照实测； without a measured snapshot the live
 * values stay and keep their quota/readable-subset labels.
 */
function effectiveMetrics(
  metrics: ServerMetrics,
  measured: Measured | undefined,
): {
  metrics: ServerMetrics;
  diskFromSnapshot: boolean;
  workspaceFromSnapshot: boolean;
} {
  const live = deriveServer(metrics);
  const diskFromSnapshot = Boolean(
    live.diskQuotaUnknown &&
      measured?.diskTotalBytes != null &&
      measured.diskTotalBytes > 0 &&
      measured.diskUsedBytes != null,
  );
  const workspaceFromSnapshot = measured?.workspaceBytes != null;
  if (!diskFromSnapshot && !workspaceFromSnapshot)
    return { metrics, diskFromSnapshot, workspaceFromSnapshot };
  return {
    diskFromSnapshot,
    workspaceFromSnapshot,
    metrics: {
      ...metrics,
      ...(diskFromSnapshot && measured
        ? {
            diskTotalBytes: measured.diskTotalBytes,
            diskFreeBytes:
              (measured.diskTotalBytes ?? 0) - (measured.diskUsedBytes ?? 0),
            diskAvailBytes: measured.diskAvailBytes,
            diskPath: measured.diskPathLabel || "主目录所在卷",
          }
        : {}),
      ...(workspaceFromSnapshot && measured
        ? {
            workspaceBytes: measured.workspaceBytes,
            workspaceFileCount:
              measured.workspaceFileCount ?? metrics.workspaceFileCount,
            workspaceUnreadableDirs: 0,
            spacesBytes: measured.spacesBytes ?? metrics.spacesBytes,
          }
        : {}),
    },
  };
}

/**
 * Live workspace walk covers only what the panel process can see; when
 * its total is essentially the spaces directory alone, the rest of the
 * workspace is invisible to it and the figure must say so.
 */
function workspaceIsSubset(metrics: ServerMetrics): boolean {
  return (
    metrics.workspaceUnreadableDirs > 0 ||
    (metrics.workspaceBytes != null &&
      metrics.spacesBytes != null &&
      metrics.spacesBytes > 0 &&
      metrics.workspaceBytes <= metrics.spacesBytes * 1.02)
  );
}

/**
 * Merge the snapshot with the live inventories: every space on disk,
 * every skill/connector in the catalog, and panel-created automations
 * become individual items. Snapshot rows for those categories are
 * replaced by the live rows (verified 已连接 snapshot rows overlay onto
 * their catalog entry); panel removals and panel edits still apply.
 */
function buildItems(
  dash: Dashboard | undefined,
  catalog: Catalog | undefined,
  spaces: SpacesResp | undefined,
): Item[] {
  if (!dash) return [];
  const pinned = new Set(dash.pinnedKeys);
  const hidden = new Set(dash.hiddenKeys);
  const overrides = new Map(dash.overrides.map((o) => [o.itemKey, o]));
  const applyOverride = (item: Item): Item => {
    const o = overrides.get(item.itemKey);
    if (!o) return item;
    return {
      ...item,
      title: o.title ?? item.title,
      subtitle: o.subtitle ?? item.subtitle,
      detail: o.detail ?? item.detail,
      status: o.status ?? item.status,
      progress: o.progress ?? item.progress,
      dateLabel: o.dateLabel ?? item.dateLabel,
    };
  };

  const catalogAvailable = Boolean(catalog?.available);
  const spacesAvailable = Boolean(spaces?.available);

  // Verified-connected snapshot rows overlay onto catalog entries by name.
  const connectedOverlay = new Map<string, Item>();
  if (catalogAvailable) {
    for (const i of dash.items) {
      if (
        (i.category === "connector" || i.category === "skill") &&
        /已连接/.test(i.status)
      ) {
        connectedOverlay.set(i.title.trim().toLowerCase(), i);
      }
    }
  }

  const toggles = new Map(dash.automationToggles.map((t) => [t.itemKey, t]));

  const result: Item[] = [];
  for (const i of dash.items) {
    if (spacesAvailable && i.category === "space") continue;
    if (
      catalogAvailable &&
      (i.category === "skill" || i.category === "connector")
    )
      continue;
    const toggle =
      i.category === "automation" ? toggles.get(i.itemKey) : undefined;
    if (!toggle) {
      result.push(i);
      continue;
    }
    // A panel switch flip overlays the snapshot status: pending shows
    // 同步中 (never claims the real task changed yet), confirmed shows
    // the new state until the next snapshot catches up.
    result.push({
      ...i,
      status:
        toggle.state === "pending"
          ? "同步中"
          : toggle.state === "confirmed"
            ? toggle.enabled
              ? "已启用"
              : "已停用"
            : i.status,
      detail: [
        i.detail,
        toggle.state === "pending"
          ? `同步中：正在把真实定时任务切换为${toggle.enabled ? "已启用" : "已停用"}，Muse 确认后状态自动更新。`
          : toggle.state === "confirmed"
            ? `已在面板切换为${toggle.enabled ? "已启用" : "已停用"}并经 Muse 确认。`
            : `上次切换没成功：${toggle.message || "同步失败"}。可以再拨一次开关重试。`,
      ]
        .filter(Boolean)
        .join("\n"),
      toggleEnabled: toggle.enabled,
      toggleState: toggle.state,
    });
  }

  if (spacesAvailable && spaces) {
    spaces.spaces.forEach((s, idx) => {
      const itemKey = `space:${s.slug}`;
      if (hidden.has(itemKey)) return;
      const detailLines = [
        s.description,
        `类型：${s.legacy ? "旧版空间" : s.runtime || "空间"}${s.targets.length ? ` · 平台 ${s.targets.join(" / ")}` : ""}`,
        `标识：${s.slug}`,
        s.createdAt ? `创建时间：${formatDateLabel(s.createdAt)}` : "",
        s.updatedAt ? `最近更新：${formatDateLabel(s.updatedAt)}` : "",
        s.sizeBytes != null
          ? `占用：${formatBytes(s.sizeBytes)}${s.sizeTruncated ? "（部分统计）" : ""}${s.fileCount != null ? ` · ${s.fileCount.toLocaleString("zh-CN")} 个文件` : ""}（含依赖与构建产物）`
          : "",
        s.dbBytes != null ? `数据量：app.db ${formatBytes(s.dbBytes)}` : "数据量：无数据库文件",
      ].filter(Boolean);
      result.push(
        applyOverride({
          id: -1 - idx,
          itemKey,
          category: "space",
          title: s.name,
          subtitle: s.description || s.slug,
          detail: detailLines.join("\n"),
          status: "可用",
          source:
            s.sizeBytes != null ? `占用 ${formatBytes(s.sizeBytes)}` : s.slug,
          link: "",
          origin: "agent",
          updatedLabel: s.updatedAt
            ? `更新于 ${formatDateLabel(s.updatedAt)}`
            : "",
          progress: null,
          dateLabel: s.createdAt ? `创建于 ${formatDateLabel(s.createdAt)}` : "",
          pinned: pinned.has(itemKey),
        }),
      );
    });
  }

  if (catalogAvailable && catalog) {
    const pushCatalog = (
      entries: Catalog["skills"],
      category: "skill" | "connector",
      idBase: number,
    ) => {
      entries.forEach((e, idx) => {
        const itemKey =
          category === "skill"
            ? `skill:${e.custom ? "custom" : "builtin"}:${e.id}`
            : `connector:${e.custom ? "custom" : "catalog"}:${e.id}`;
        if (hidden.has(itemKey)) return;
        const overlay = connectedOverlay.get(e.title.trim().toLowerCase());
        const detailLines = [
          e.description,
          overlay?.subtitle ?? "",
          overlay?.detail ?? "",
          `${e.custom ? "自定义" : "内置"}${CATEGORY_LABEL[category]}${e.group ? ` · 分类 ${e.group}` : ""} · id ${e.id}`,
          overlay
            ? "连接状态由全景盘点验证。"
            : category === "connector"
              ? "目录条目：是否已连接以全景盘点验证为准，未验证前不标已连接。"
              : "",
        ].filter(Boolean);
        result.push(
          applyOverride({
            id: idBase - idx,
            itemKey,
            category,
            title: e.title,
            subtitle: e.description,
            detail: detailLines.join("\n\n"),
            status: overlay
              ? "已连接"
              : e.custom
                ? "自定义"
                : "目录可用",
            source: e.custom
              ? `自定义${CATEGORY_LABEL[category]}`
              : `内置${CATEGORY_LABEL[category]}目录`,
            link: "",
            origin: "agent",
            updatedLabel: "",
            progress: null,
            dateLabel: "",
            pinned: pinned.has(itemKey),
          }),
        );
      });
    };
    pushCatalog(catalog.skills, "skill", -10000);
    pushCatalog(catalog.connectors, "connector", -20000);
  }

  for (const a of dash.automations) {
    if (hidden.has(a.itemKey)) continue;
    const next = a.nextRunLabel || nextRunEstimate(a);
    const stateNote =
      a.state === "pending"
        ? "待生效：已保存为面板记录，Muse 正在创建真实定时任务，确认后状态会自动更新。"
        : a.state === "syncing"
          ? "同步中：变更已提交，Muse 正在更新真实定时任务。"
          : a.state === "deleting"
            ? "删除中：Muse 正在删除真实定时任务，确认后这条会消失。"
            : a.state === "failed"
              ? `同步失败：${a.syncMessage || "落实为定时任务失败"}。可以编辑后重试，或仅删除面板记录。`
              : a.enabled
                ? "已落实为真实定时任务并启用。"
                : "已落实为真实定时任务，当前停用。";
    result.push({
      id: -30000 - a.id,
      itemKey: a.itemKey,
      category: "automation",
      title: a.name,
      subtitle: `${scheduleLabel(a)}${next && a.enabled ? ` · 下次 ${next}` : ""}`,
      detail: [
        `执行内容：${a.instruction}`,
        `节奏：${scheduleLabel(a)}`,
        next && a.enabled
          ? `${a.nextRunLabel ? "下次运行" : "预计下次运行（面板估算）"}：${next}`
          : "",
        stateNote,
        a.cronId ? `定时任务 id：${a.cronId}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
      status: automationStatus(a),
      source: "面板创建",
      link: "",
      origin: "manual",
      updatedLabel: scheduleLabel(a),
      progress: null,
      dateLabel: "",
      pinned: pinned.has(a.itemKey),
      toggleEnabled: a.enabled,
      toggleState:
        a.state === "failed"
          ? "failed"
          : a.state === "active"
            ? "confirmed"
            : "pending",
    });
  }

  return result;
}

/* ---------- Graphical primitives ---------- */

function RingGauge({
  percent,
  label,
  value,
  sub,
  size = 92,
  color,
  gradient = ["#1479b8", "#22a7c9", "#1a9e8f"],
}: {
  percent: number;
  label: string;
  value: string;
  sub?: string;
  size?: number;
  color?: string;
  gradient?: [string, string, string];
}) {
  const clamped = Math.min(100, Math.max(0, percent));
  const stroke = Math.max(7, Math.round(size / 11));
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const arc = circumference * 0.75; // 270° gauge
  const gradientId = useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      className="gauge-depth relative inline-flex flex-none items-center justify-center"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} aria-hidden className="-rotate-[225deg]">
        <defs>
          <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={gradient[0]} />
            <stop offset="52%" stopColor={gradient[1]} />
            <stop offset="100%" stopColor={gradient[2]} />
          </linearGradient>
        </defs>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--surface-alt)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${arc} ${circumference}`}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color ?? `url(#${gradientId})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${(arc * clamped) / 100} ${circumference}`}
          style={{ transition: "stroke-dasharray 600ms ease" }}
        />
      </svg>
      <span className="absolute inset-0 flex flex-col items-center justify-center px-2 text-center">
        <span className="tnum font-display text-xl leading-none text-[var(--ink)]">
          {value}
        </span>
        {sub && (
          <span className="mt-1 text-[11px] leading-tight text-[var(--dim)]">{sub}</span>
        )}
      </span>
    </span>
  );
}

interface Segment {
  label: string;
  value: number;
  color: string;
  display?: string;
}

function SegmentedBar({
  segments,
  ariaLabel,
  height = 12,
}: {
  segments: Segment[];
  ariaLabel: string;
  height?: number;
}) {
  const total = segments.reduce((sum, s) => sum + Math.max(0, s.value), 0);
  return (
    <span
      role="img"
      aria-label={ariaLabel}
      className="flex w-full gap-[2px] overflow-hidden rounded-full bg-[var(--surface-alt)] shadow-[inset_0_1px_2px_rgb(15_94_143/0.18)]"
      style={{ height }}
    >
      {total > 0 &&
        segments
          .filter((s) => s.value > 0)
          .map((s) => (
            <span
              key={s.label}
              aria-hidden
              className="h-full transition-[flex-grow] duration-500"
              style={{
                flexGrow: s.value,
                flexBasis: 0,
                minWidth: 3,
                backgroundImage: `linear-gradient(180deg, color-mix(in srgb, ${s.color} 55%, white), ${s.color} 55%, color-mix(in srgb, ${s.color} 82%, black))`,
              }}
            />
          ))}
    </span>
  );
}

function SegmentLegend({ segments }: { segments: Segment[] }) {
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1">
      {segments
        .filter((s) => s.value > 0)
        .map((s) => (
          <span key={s.label} className="inline-flex items-center gap-1.5 text-xs text-[var(--dim)]">
            <span
              aria-hidden
              className="h-2.5 w-2.5 flex-none rounded-[4px]"
              style={{ backgroundColor: s.color }}
            />
            {s.label}
            {s.display && <span className="tnum text-[var(--text)]">{s.display}</span>}
          </span>
        ))}
    </span>
  );
}

/**
 * A real automation switch. Operable for panel/user automations;
 * built-in/system ones render it disabled next to a 系统托管·只读 label,
 * so nothing looks tappable that is not.
 */
function AutomationSwitch({
  checked,
  disabled,
  label,
  onToggle,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onToggle?: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
      className={`press relative h-11 w-11 flex-none rounded-full transition-colors ${
        disabled ? "cursor-not-allowed opacity-55" : ""
      }`}
    >
      <span
        aria-hidden
        className={`absolute inset-x-0 top-1/2 h-6 -translate-y-1/2 rounded-full shadow-[inset_0_1px_3px_rgb(15_94_143/0.3)] transition-colors ${
          checked ? "bg-grad-azure" : "bg-[var(--surface-alt)]"
        }`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${
            checked ? "left-[22px]" : "left-0.5"
          }`}
        />
      </span>
    </button>
  );
}

/** Switch position + sync state for an automation card. */
function automationSwitchState(item: Item): {
  checked: boolean;
  syncing: boolean;
} {
  return {
    checked: item.toggleEnabled ?? item.status === "已启用",
    syncing:
      item.toggleState === "pending" ||
      item.status === "同步中" ||
      item.status === "待生效" ||
      item.status === "删除中",
  };
}

function chipClass(active: boolean): string {
  return `press rounded-full border px-2.5 py-0.5 text-[13px] ${
    active
      ? "bg-grad-azure border-transparent text-white shadow-sm"
      : "border-[var(--border)] bg-[var(--surface)] text-[var(--dim)] hover:border-[var(--accent)]"
  }`;
}

function useEscapeClose(onClose: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
}

/* ---------- App ---------- */

interface ItemActions {
  onSelect: (i: Item) => void;
  onPin: (itemKey: string) => void;
  onEdit: (i: Item) => void;
  onDelete: (i: Item) => void;
  onToggleDone: (i: Item) => void;
  onToggleAutomation: (i: Item) => void;
}

type FormState =
  | { mode: "add"; presetCategory: Category }
  | { mode: "edit" | "override"; item: Item }
  | null;

export function App() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<TabId>("overview");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [formState, setFormState] = useState<FormState>(null);
  const [deleteTarget, setDeleteTarget] = useState<Item | null>(null);
  const [automationForm, setAutomationForm] = useState<{
    editing: Automation | null;
  } | null>(null);
  const [notice, setNotice] = useState("");
  const [updateSheetOpen, setUpdateSheetOpen] = useState(false);

  const dash = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => api.getDashboard({}),
    refetchInterval: (q) =>
      q.state.data?.status.running ||
      q.state.data?.automations.some((a) =>
        ["pending", "syncing", "deleting"].includes(a.state),
      ) ||
      q.state.data?.automationToggles.some((t) => t.state === "pending")
        ? 5000
        : false,
  });
  const server = useQuery({
    queryKey: ["server-status"],
    queryFn: () => api.getServerStatus({}),
    refetchInterval: 10000,
  });
  const catalog = useQuery({
    queryKey: ["catalog"],
    queryFn: () => api.getCatalog({}),
    staleTime: 5 * 60 * 1000,
  });
  const spaces = useQuery({
    queryKey: ["spaces"],
    queryFn: () => api.getSpaces({}),
    refetchInterval: 60000,
  });
  const updateStatus = useQuery({
    queryKey: ["update-status"],
    queryFn: () => api.getUpdateStatus({}),
    refetchInterval: (q) =>
      q.state.data?.update.state === "upgrading" ||
      q.state.data?.update.checkPending
        ? 5000
        : false,
  });
  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["dashboard"] });
  const invalidateUpdate = () =>
    queryClient.invalidateQueries({ queryKey: ["update-status"] });

  /* Panel update (manual only since 0.6.0): no daily task, no
     check-on-open, no auto-upgrade — the user taps 检查更新 / 立即更新. */
  const checkUpdate = useMutation({
    mutationFn: () => api.checkForUpdate({ force: true }),
    onSuccess: (r) => {
      setNotice(
        r.update.checkPending
          ? "已请 Muse 检查模板仓库，结果出来后这里会自动显示。"
          : !r.update.lastCheckOk
            ? "这次没能连上更新源，已记录检查时间，稍后再试。"
            : r.update.hasUpdate
              ? `发现新版本 ${r.update.latestVersion}，点上方提示查看更新内容。`
              : `已是最新版本（${r.update.currentVersion}）。`,
      );
    },
    onError: () => setNotice("检查更新没能完成，稍后再试。"),
    onSettled: invalidateUpdate,
  });
  const startUpdate = useMutation({
    mutationFn: () => api.startUpdate({}),
    onSuccess: (r) =>
      setNotice(
        r.taskStarted
          ? `已开始升级到 ${r.update.targetVersion}：Muse 会拉取模板仓库增量改造面板并保留你的数据，完成后回写确认。`
          : "升级任务没能启动，请重试或在对话里让 Muse 升级。",
      ),
    onError: () => setNotice("升级没能启动，请稍后再试。"),
    onSettled: invalidateUpdate,
  });
  const ignoreUpdate = useMutation({
    mutationFn: (version: string) => api.ignoreUpdateVersion({ version }),
    onSuccess: (_r, version) =>
      setNotice(
        version
          ? `已忽略 ${version}，更高版本出现时仍会提示。`
          : "已恢复新版本提示。",
      ),
    onError: () => setNotice("操作失败，请重试。"),
    onSettled: invalidateUpdate,
  });
  const update = updateStatus.data?.update;
  const showUpdateBanner =
    !!update &&
    update.hasUpdate &&
    update.ignoredVersion !== update.latestVersion;

  const refresh = useMutation({
    mutationFn: () => api.refreshDashboard({}),
    onSuccess: () => setNotice("已开始重新盘点，完成后这里会自动更新。"),
    onError: () => setNotice("刷新没能启动，请稍后再试。"),
    onSettled: invalidate,
  });
  const pin = useMutation({
    mutationFn: (itemKey: string) => api.togglePin({ itemKey }),
    onError: () => setNotice("置顶操作失败，请重试。"),
    onSettled: invalidate,
  });
  const removeManual = useMutation({
    mutationFn: (id: number) => api.deleteItem({ id }),
    onSuccess: () => {
      setDeleteTarget(null);
      setSelectedKey(null);
      setNotice("已删除这条。");
    },
    onError: () => setNotice("删除失败，请重试。"),
    onSettled: invalidate,
  });
  const hide = useMutation({
    mutationFn: (itemKey: string) => api.hideItem({ itemKey }),
    onSuccess: () => {
      setDeleteTarget(null);
      setSelectedKey(null);
      setNotice("已从面板移除（真实数据未动，可在「全部」页恢复）。");
    },
    onError: () => setNotice("移除失败，请重试。"),
    onSettled: invalidate,
  });
  const forget = useMutation({
    mutationFn: (args: { item: Item; alsoRealMemory: boolean }) =>
      api.forgetMemory({
        itemKey: args.item.itemKey,
        title: args.item.title,
        subtitle: args.item.subtitle,
        detail: args.item.detail,
        source: args.item.source,
        alsoRealMemory: args.alsoRealMemory,
      }),
    onSuccess: (result, args) => {
      setDeleteTarget(null);
      setSelectedKey(null);
      setNotice(
        args.alsoRealMemory
          ? result.taskStarted
            ? "已从面板移除，并已请 Muse 在后台删除真实记忆，完成后会在对话里告诉你。"
            : "已从面板移除；真实记忆删除没能启动，请在对话里让 Muse 删除。"
          : "已从面板移除，真实记忆保留（可在「全部」页恢复显示）。",
      );
    },
    onError: () => setNotice("删除失败，请重试。"),
    onSettled: invalidate,
  });
  const restore = useMutation({
    mutationFn: () => api.restoreHidden({}),
    onSuccess: (r) => setNotice(`已恢复 ${r.restored} 条被移除的条目。`),
    onError: () => setNotice("恢复失败，请重试。"),
    onSettled: invalidate,
  });
  const toggleDone = useMutation({
    mutationFn: async (item: Item) => {
      const done = /完成/.test(item.status);
      const status = done ? "进行中" : "已完成";
      const progress = done ? item.progress : item.progress != null ? 100 : null;
      if (item.origin === "manual" && item.id > 0) {
        return await api.updateItem({
          id: item.id,
          category: item.category,
          title: item.title,
          subtitle: item.subtitle,
          detail: item.detail,
          status,
          progress,
          dateLabel: item.dateLabel,
        });
      }
      return await api.overrideItem({
        itemKey: item.itemKey,
        title: item.title,
        subtitle: item.subtitle,
        detail: item.detail,
        status,
        progress,
        dateLabel: item.dateLabel,
      });
    },
    onSuccess: (_r, item) =>
      setNotice(
        /完成/.test(item.status)
          ? `「${item.title}」已恢复为进行中。`
          : `「${item.title}」已标记完成。`,
      ),
    onError: () => setNotice("状态更新失败，请重试。"),
    onSettled: invalidate,
  });
  const automationByKey = useMemo(
    () => new Map((dash.data?.automations ?? []).map((a) => [a.itemKey, a])),
    [dash.data],
  );
  const toggleAutomation = useMutation({
    mutationFn: async (item: Item) => {
      const a = automationByKey.get(item.itemKey);
      if (a) {
        return await api.updateAutomation({
          id: a.id,
          name: a.name,
          instruction: a.instruction,
          freqKind: a.freqKind,
          timeLabel: a.timeLabel,
          weekday: a.weekday,
          intervalValue: a.intervalValue,
          intervalUnit: a.intervalUnit,
          enabled: !a.enabled,
        });
      }
      // Snapshot user automation: flip via Muse sync + confirmation.
      const checked = item.toggleEnabled ?? item.status === "已启用";
      return await api.setAutomationEnabled({
        itemKey: item.itemKey,
        title: item.title,
        enabled: !checked,
      });
    },
    onSuccess: (_r, item) => {
      const checked = item.toggleEnabled ?? item.status === "已启用";
      setNotice(
        checked
          ? `「${item.title}」停用已提交同步，Muse 确认后生效。`
          : `「${item.title}」启用已提交同步，Muse 确认后生效。`,
      );
    },
    onError: () => setNotice("自动化开关提交失败，请重试。"),
    onSettled: invalidate,
  });
  const deleteAutomation = useMutation({
    mutationFn: (args: { item: Item; panelOnly: boolean }) => {
      const a = automationByKey.get(args.item.itemKey);
      if (!a) throw new Error("not found");
      return api.deleteAutomation({ id: a.id, panelOnly: args.panelOnly });
    },
    onSuccess: (_r, args) => {
      setDeleteTarget(null);
      setSelectedKey(null);
      setNotice(
        args.panelOnly
          ? "已删除面板记录（真实定时任务保留，可在对话里让 Muse 删除）。"
          : "删除已提交，Muse 删除真实定时任务并确认后，这条会消失。",
      );
    },
    onError: () => setNotice("删除自动化失败，请重试。"),
    onSettled: invalidate,
  });

  const items = useMemo(
    () => buildItems(dash.data, catalog.data, spaces.data),
    [dash.data, catalog.data, spaces.data],
  );
  const counts = useMemo(() => {
    const c = new Map<Category, number>();
    for (const i of items) {
      if (excludedFromCounts(i)) continue;
      c.set(i.category, (c.get(i.category) ?? 0) + 1);
    }
    return c;
  }, [items]);

  const searching = query.trim().length > 0;
  const tabCats = TABS.find((t) => t.id === tab)?.cats ?? null;
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items
      .filter((i) => {
        if (isPlaceholder(i)) return false;
        if (searching) {
          // Search spans everything, regardless of tab.
        } else if (tab === "overview" || tab === "resources") {
          return false;
        } else if (tabCats && !tabCats.includes(i.category)) {
          return false;
        }
        if (statusFilter && i.status !== statusFilter) return false;
        if (!q) return true;
        return [
          i.title,
          i.subtitle,
          i.detail,
          i.status,
          i.source,
          CATEGORY_LABEL[i.category],
        ]
          .join(" ")
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => Number(b.pinned) - Number(a.pinned));
  }, [items, tab, tabCats, query, statusFilter, searching]);

  const statusScope = useMemo(
    () =>
      (searching || !tabCats
        ? items
        : items.filter((i) => tabCats.includes(i.category))
      ).filter((i) => !isPlaceholder(i)),
    [items, tabCats, searching],
  );
  const statuses = useMemo(
    () =>
      [...new Set(statusScope.map((i) => i.status).filter(Boolean))].sort(),
    [statusScope],
  );
  const selectedItem = selectedKey
    ? (items.find((i) => i.itemKey === selectedKey) ?? null)
    : null;
  const pinnedItems = items.filter((i) => i.pinned && !isPlaceholder(i));
  const attention = useMemo(() => {
    const seen = new Set<string>();
    const pick = (list: Item[]) =>
      list.filter((i) => {
        if (seen.has(i.itemKey)) return false;
        seen.add(i.itemKey);
        return true;
      });
    return [
      ...pick(pinnedItems),
      ...pick(
        items.filter(
          (i) =>
            ["project", "goal", "task"].includes(i.category) &&
            /进行/.test(i.status),
        ),
      ),
      ...pick(
        items.filter(
          (i) =>
            i.category === "automation" &&
            (/停用|暂停/.test(i.status) || /待生效|同步失败/.test(i.status)) &&
            !isSystemAutomation(i),
        ),
      ),
    ].slice(0, 6);
    // pinnedItems derives from items; items identity covers it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);
  const activity = items.filter((i) => i.category === "activity");
  const references = items.filter((i) => i.category === "reference");
  const hiddenCount = dash.data?.hiddenCount ?? 0;

  const goTab = (id: TabId) => {
    setTab(id);
    setQuery("");
    setStatusFilter("");
  };
  const openAdd = (presetCategory: Category = "project") =>
    setFormState({ mode: "add", presetCategory });
  const openEdit = (item: Item) => {
    if (isPanelAutomation(item)) {
      const a = automationByKey.get(item.itemKey);
      if (a) {
        setSelectedKey(null);
        setAutomationForm({ editing: a });
      }
      return;
    }
    setSelectedKey(null);
    setFormState({
      mode: item.origin === "manual" && item.id > 0 ? "edit" : "override",
      item,
    });
  };

  const itemActions: ItemActions = {
    onSelect: (i) => setSelectedKey(i.itemKey),
    onPin: (k) => pin.mutate(k),
    onEdit: openEdit,
    onDelete: (i) => setDeleteTarget(i),
    onToggleDone: (i) => toggleDone.mutate(i),
    onToggleAutomation: (i) => toggleAutomation.mutate(i),
  };

  const refreshStatusText = {
    refreshing: "正在重新盘点你的 Muse…",
    updated: "全景快照更新于 {time}",
    lastUpdated: "上次全景快照 {time}",
    failed: "上次全景刷新没完成，下面仍是之前的全景快照。",
    slow: "盘点比平时久，完成后会自动更新。",
  };

  const renderCategorySection = (cat: Category) => {
    const rows = visible.filter((i) => i.category === cat);
    if ((tab === "all" || statusFilter) && rows.length === 0) return null;
    return (
      <section key={cat} className="mb-5">
        <SectionHeading
          title={CATEGORY_LABEL[cat]}
          count={rows.length}
          action={
            ADDABLE.includes(cat) && !statusFilter ? (
              <button
                type="button"
                onClick={() => openAdd(cat)}
                aria-label={`添加${CATEGORY_LABEL[cat]}`}
                className="press ml-auto inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-[13px] font-medium text-[var(--accent)] transition-colors hover:border-[var(--accent)]"
              >
                <Plus size={14} aria-hidden />
                <span className="hidden sm:inline">添加</span>{CATEGORY_LABEL[cat]}
              </button>
            ) : undefined
          }
        />
        {rows.length === 0 ? (
          <EmptyState
            hint={EMPTY_HINT[cat] ?? "暂无条目。"}
            actionLabel={
              ADDABLE.includes(cat) ? `添加${CATEGORY_LABEL[cat]}` : undefined
            }
            onAction={ADDABLE.includes(cat) ? () => openAdd(cat) : undefined}
          />
        ) : (
          <PagedItemList
            key={`${tab}-${cat}-${query}-${statusFilter}`}
            items={rows}
            actions={itemActions}
            pageSize={cat === "skill" || cat === "connector" ? 40 : 60}
          />
        )}
      </section>
    );
  };

  const restoreBar = hiddenCount > 0 && (
    <div className="tile mb-5 flex flex-wrap items-center gap-2 p-3.5 text-sm">
      <span className="text-[var(--dim)]">
        有 <span className="tnum font-semibold text-[var(--ink)]">{hiddenCount}</span>{" "}
        条被你从面板移除（真实数据未动）。
      </span>
      <button
        type="button"
        onClick={() => restore.mutate()}
        disabled={restore.isPending}
        className="press ml-auto rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1.5 font-medium text-[var(--accent)] transition-colors hover:border-[var(--accent)] disabled:opacity-50"
      >
        恢复全部
      </button>
    </div>
  );

  return (
    <div className="mist-wash min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--mist-soft)" />

      {/* Navigation on top: title + actions, tabs + search (sticky glass) */}
      <header className="glass-nav sticky top-0 z-40">
        <div className="mx-auto w-full max-w-6xl px-3 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:px-4 sm:pb-2.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h1 className="font-display flex items-center gap-2 text-lg leading-tight text-[var(--ink)] sm:gap-2.5 sm:text-[22px]">
              <span className="icon-medallion h-8 w-8 shadow-sm sm:h-9 sm:w-9" aria-hidden>
                <Gauge size={19} />
              </span>
              我的资源
            </h1>
            {update && (
              <button
                type="button"
                onClick={() => setUpdateSheetOpen(true)}
                aria-label={
                  showUpdateBanner
                    ? `有新版本 ${update.latestVersion}，查看更新`
                    : `面板版本 ${update.currentVersion}，查看更新设置`
                }
                className={`press tnum inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${
                  showUpdateBanner
                    ? "bg-grad-violet text-white shadow-[0_6px_14px_-6px_rgb(122_111_208/0.9)]"
                    : "border border-[var(--border)] bg-[var(--surface)] text-[var(--dim)] hover:border-[var(--accent)] hover:text-[var(--ink)]"
                }`}
              >
                <Download size={12} aria-hidden />
                {update.state === "upgrading"
                  ? `升级到 ${update.targetVersion} 中…`
                  : showUpdateBanner
                    ? `有新版本 ${update.latestVersion}`
                    : `v${update.currentVersion}`}
              </button>
            )}
            <span className="hidden min-w-0 flex-1 sm:block">
              <RefreshStatusLine
                status={dash.data?.status}
                mutation={refresh}
                locale="zh-CN"
                text={refreshStatusText}
                className="text-xs text-[var(--dim)]"
              />
            </span>
            <span className="ml-auto flex gap-2 sm:ml-0">
              <button
                type="button"
                aria-label={dash.data?.status.running ? "正在盘点全景" : "刷新全景"}
                onClick={() => refresh.mutate()}
                disabled={refresh.isPending || dash.data?.status.running}
                className="press bg-grad-azure inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-medium text-white max-sm:w-11 max-sm:justify-center max-sm:px-0 shadow-[0_6px_16px_-6px_rgb(20_121_184/0.7)] disabled:opacity-50 sm:px-3.5"
              >
                <RefreshCw
                  size={14}
                  aria-hidden
                  className={dash.data?.status.running ? "animate-spin" : undefined}
                />
                <span className="hidden sm:inline">
                  {dash.data?.status.running ? "正在盘点…" : "刷新全景"}
                </span>
              </button>
              <button
                type="button"
                aria-label="添加条目"
                onClick={() => openAdd()}
                className="press inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 max-sm:w-11 max-sm:justify-center max-sm:px-0 text-sm font-medium transition-colors hover:border-[var(--accent)] sm:px-3.5"
              >
                <Plus size={14} aria-hidden />
                <span className="hidden sm:inline">添加</span>
              </button>
            </span>
          </div>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-stretch">
            <nav
              aria-label="面板分区"
              className="grid flex-1 grid-cols-7 gap-0.5 rounded-2xl border border-[var(--border)] bg-[var(--mist-soft)] p-1 shadow-[inset_0_1px_3px_rgb(15_94_143/0.12)] sm:flex sm:gap-1"
            >
              {TABS.map((t) => {
                const Icon = TAB_ICON[t.id];
                const active = tab === t.id && !searching;
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => goTab(t.id)}
                    aria-label={t.label}
                    className={`press flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-0.5 py-1.5 text-[13px] min-[480px]:px-2 min-[480px]:text-sm sm:flex-1 sm:px-2 ${
                      active
                        ? "bg-grad-azure font-semibold text-white shadow-[0_6px_14px_-6px_rgb(20_121_184/0.8)]"
                        : "text-[var(--dim)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
                    }`}
                  >
                    <Icon
                      size={15}
                      aria-hidden
                      className="hidden flex-none min-[720px]:block"
                    />
                    <span className="sm:hidden">{t.short}</span>
                    <span className="hidden sm:inline">{t.label}</span>
                  </button>
                );
              })}
            </nav>
            <label className="flex items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3 shadow-sm transition-colors focus-within:border-[var(--accent)] sm:w-60 sm:flex-none sm:px-3.5">
              <Search size={15} aria-hidden className="shrink-0 text-[var(--dim)]" />
              <input
                aria-label="搜索全部条目"
                placeholder="搜索空间、项目、技能、连接器…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full bg-transparent py-2 text-base outline-none placeholder:text-sm placeholder:text-[var(--dim)]"
              />
              {query && (
                <button
                  type="button"
                  aria-label="清空搜索"
                  onClick={() => setQuery("")}
                  className="relative min-h-0 shrink-0 text-[var(--dim)] before:absolute before:-inset-3 before:content-['']"
                >
                  <X size={15} aria-hidden />
                </button>
              )}
            </label>
          </div>
          <p className="mt-0.5 break-words text-[11px] leading-4 sm:hidden">
            <RefreshStatusLine
              status={dash.data?.status}
              mutation={refresh}
              locale="zh-CN"
              text={refreshStatusText}
              className="text-xs text-[var(--dim)]"
            />
          </p>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-3 pb-12 sm:px-4">
        {update && (showUpdateBanner || update.state !== "idle") && (
          <div className="tile mt-3 flex flex-wrap items-center gap-2 p-3.5 text-sm">
            <span className="icon-medallion h-8 w-8" aria-hidden>
              <Download size={15} />
            </span>
            <span className="min-w-0 flex-1">
              {update.state === "upgrading" ? (
                <>
                  正在升级到{" "}
                  <span className="tnum font-semibold text-[var(--ink)]">
                    {update.targetVersion}
                  </span>
                  ：Muse 正在按模板仓库增量改造面板并保留你的数据，确认后这里会更新版本号。
                </>
              ) : update.state === "failed" ? (
                <>
                  升级未完成，仍在运行{" "}
                  <span className="tnum font-semibold text-[var(--ink)]">
                    {update.currentVersion}
                  </span>
                  。{update.message}
                </>
              ) : (
                <>
                  有新版本{" "}
                  <span className="tnum font-semibold text-[var(--ink)]">
                    {update.latestVersion}
                  </span>
                  （当前 {update.currentVersion}），可查看更新日志后一键更新，数据会保留。
                </>
              )}
            </span>
            <button
              type="button"
              onClick={() => setUpdateSheetOpen(true)}
              className="press bg-grad-azure rounded-full px-3.5 py-1.5 font-medium text-white shadow-[0_6px_16px_-6px_rgb(20_121_184/0.7)]"
            >
              查看更新
            </button>
            {showUpdateBanner && update.state === "idle" && (
              <button
                type="button"
                onClick={() => ignoreUpdate.mutate(update.latestVersion)}
                disabled={ignoreUpdate.isPending}
                className="press rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1.5 font-medium text-[var(--dim)] transition-colors hover:border-[var(--accent)] disabled:opacity-50"
              >
                忽略此版本
              </button>
            )}
          </div>
        )}
        {/* Quick display in the middle: summary + four KPI cards */}
        <p className="mt-3 break-words text-sm leading-6 text-[var(--dim)] sm:line-clamp-2">
          {items.length > 0
            ? (() => {
                const autos = items.filter(
                  (i) => i.category === "automation" && !excludedFromCounts(i),
                );
                const sys = autos.filter(isSystemAutomation).length;
                const builtin = autos.filter(isBuiltinAutomation).length;
                const connectedCount = countMatching(
                  items.filter(
                    (i) => i.category === "connector" || i.category === "skill",
                  ),
                  /已连接/,
                );
                return `助手跟踪项 ${counts.get("project") ?? 0} 项 · 用户目标 ${counts.get("goal") ?? 0} 个 · 任务 ${counts.get("task") ?? 0} 条 · 文件条目 ${counts.get("file") ?? 0} 条 · 记忆条目 ${counts.get("memory") ?? 0} 条 · 我的自动化 ${autos.length - sys - builtin} 个 · 内置 ${builtin} · 系统 ${sys}（共 ${autos.length}）${connectedCount > 0 ? ` · 已连接服务 ${connectedCount} 个` : ""}。`;
              })()
            : dash.data?.summary ||
              "计算与存储、内容与项目、能力与自动化——你能支配的资源都在这一张图上。"}
        </p>
        <ResourceCards
          measured={dash.data?.measured}
          server={server.data}
          serverPending={server.isPending}
          counts={counts}
          items={items}
          catalog={catalog.data}
          onNavigate={goTab}
          onFilterAutomation={(status) => {
            setQuery("");
            setTab("automation");
            setStatusFilter(status);
          }}
        />
        {notice && (
          <p role="status" className="mt-2 text-sm text-[var(--dim)]">
            {notice}
          </p>
        )}

        {/* Status filter only where a list is on screen */}
        {statuses.length > 0 &&
          (searching || (tab !== "overview" && tab !== "resources")) && (
            <div
              className="mt-3 flex flex-wrap gap-1.5"
              role="group"
              aria-label="按状态筛选"
            >
              <button
                type="button"
                aria-pressed={statusFilter === ""}
                onClick={() => setStatusFilter("")}
                className={chipClass(statusFilter === "")}
              >
                全部状态
              </button>
              {statuses.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={statusFilter === s}
                  onClick={() => setStatusFilter(statusFilter === s ? "" : s)}
                  className={chipClass(statusFilter === s)}
                >
                  {s}
                  <span className="tnum ml-1 opacity-70">
                    {statusScope.filter((i) => i.status === s).length}
                  </span>
                </button>
              ))}
            </div>
          )}

        {dash.isPending && <p className="py-10 text-sm text-[var(--dim)]">正在打开面板…</p>}
        {dash.error && (
          <div className="py-10">
            <p className="text-sm">面板没能打开。</p>
            <button
              type="button"
              onClick={() => dash.refetch()}
              className="press mt-3 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm"
            >
              重试
            </button>
          </div>
        )}

        {dash.data && searching && (
          <section className="pt-5">
            <h2 className="font-display text-lg text-[var(--ink)]">
              搜索结果 · <span className="tnum">{visible.length}</span> 条
            </h2>
            {visible.length === 0 ? (
              <p className="mt-3 text-sm text-[var(--dim)]">
                没有匹配的条目。换个关键词，或先点「刷新全景」重新盘点。
              </p>
            ) : (
              <PagedItemList
                key={`search-${query}-${statusFilter}`}
                items={visible}
                actions={itemActions}
                pageSize={60}
              />
            )}
          </section>
        )}

        {!searching && tab === "resources" && (
          <div className="space-y-4 pt-4">
            <ServerPanel
              measured={dash.data?.measured}
              status={server.data}
              pending={server.isPending}
              failed={Boolean(server.error)}
              refreshing={server.isFetching}
              onRefresh={() => void server.refetch()}
            />
            <ResourceBreakdown
              items={items}
              counts={counts}
              onPickStatus={(s) => {
                setQuery("");
                setTab("all");
                setStatusFilter(s);
              }}
              onNavigate={goTab}
            />
            <p className="text-xs leading-5 text-[var(--dim)]">
              计算与存储指标来自 Muse 所在服务器，每 10 秒自动刷新；空间与能力目录实时逐项读取；内容、记忆与自动化来自全景快照，点「刷新全景」重新盘点。面板永不展示密码、Token 或密钥。
            </p>
          </div>
        )}

        {dash.data && !searching && tab === "overview" && (
          <div className="pt-5">
            {items.length === 0 && (
              <div className="tile p-5">
                <h2 className="font-display text-lg text-[var(--ink)]">还没有快照</h2>
                <p className="mt-2 text-sm leading-6 text-[var(--dim)]">
                  点上方「刷新全景」，Muse 会逐项盘点你的项目、目标、任务、记忆、文件、已连接服务与全部自动化，并把结果填到这里。空间与能力目录会实时读取。需要时点「刷新全景」重新盘点，面板不会自动刷新。
                </p>
              </div>
            )}

            <div className="mt-4 grid grid-cols-1 items-start gap-4 lg:grid-cols-5">
              <section className="tile min-w-0 p-4 lg:col-span-3" aria-label="最近活动">
                <SectionHeading title="最近活动" count={activity.length} />
                {activity.length === 0 ? (
                  <p className="mt-2 text-sm text-[var(--dim)]">
                    {items.length === 0
                      ? "刷新后，这里会出现最近的动态。"
                      : "这份快照里没有记录到最近动态。"}
                  </p>
                ) : (
                  <ol className="mt-3 border-l border-[var(--border)] pl-5">
                    {activity.slice(0, 6).map((i) => (
                      <li key={i.itemKey} className="relative pb-3 last:pb-0">
                        <span
                          aria-hidden
                          className="absolute -left-[23px] top-1.5 h-2 w-2 rounded-full bg-[var(--accent)] shadow-[0_0_0_3px_var(--azure-soft)]"
                        />
                        <button
                          type="button"
                          onClick={() => setSelectedKey(i.itemKey)}
                          className="w-full text-left"
                          aria-label={`查看动态：${i.title}`}
                        >
                          <span className="flex flex-wrap items-baseline gap-x-2">
                            <span className="font-medium text-[var(--ink)]">{i.title}</span>
                            {i.updatedLabel && (
                              <span className="tnum text-xs text-[var(--dim)]">{i.updatedLabel}</span>
                            )}
                          </span>
                          {displaySubtitle(i) && (
                            <span className="mt-0.5 line-clamp-2 block text-sm leading-5 text-[var(--dim)]">
                              {displaySubtitle(i)}
                            </span>
                          )}
                        </button>
                      </li>
                    ))}
                  </ol>
                )}
              </section>

              <section className="tile min-w-0 p-4 lg:col-span-2" aria-label="需要关注">
                <SectionHeading title="需要关注" count={attention.length} />
                <p className="mt-1 text-xs text-[var(--dim)]">
                  置顶、进行中的项目/目标/任务、停用或待生效的自动化
                </p>
                {attention.length === 0 ? (
                  <p className="mt-3 text-sm leading-6 text-[var(--dim)]">
                    暂时没有需要盯着的事项。置顶一条，或开始一个项目后会出现在这里。
                  </p>
                ) : (
                  <ul className="mt-3 space-y-1.5">
                    {attention.map((r) => {
                      const Icon = CATEGORY_ICON[r.category];
                      return (
                        <li key={r.itemKey}>
                          <button
                            type="button"
                            onClick={() => setSelectedKey(r.itemKey)}
                            className="press flex w-full items-center gap-2.5 bg-grad-mist rounded-xl px-2.5 py-2 text-left text-sm transition-colors hover:bg-[var(--azure-soft)]"
                            aria-label={`查看${CATEGORY_LABEL[r.category]}：${r.title}`}
                          >
                            <Icon
                              size={16}
                              aria-hidden
                              className="flex-none"
                              style={{ color: CATEGORY_COLORS[r.category] }}
                            />
                            <span className="min-w-0 flex-1">
                              <span className="block break-words font-medium text-[var(--ink)]">
                                {r.title}
                              </span>
                              {displaySubtitle(r) && (
                                <span className="line-clamp-2 block break-words text-xs leading-5 text-[var(--dim)]">
                                  {displaySubtitle(r)}
                                </span>
                              )}
                            </span>
                            {r.pinned && (
                              <Pin size={13} aria-hidden className="flex-none text-[var(--azure-deep)]" />
                            )}
                            {r.status && (
                              <span
                                className={`flex-none rounded-full border px-2 py-0.5 text-[11px] ${statusTone(r.status)}`}
                              >
                                {r.status}
                              </span>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>

            <section className="mt-4 grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-4" aria-label="分区速览">
              {(
                [
                  ["spaces", "空间与项目", ["space", "project", "goal", "task"]],
                  ["memory", "记忆与文件", ["memory", "file"]],
                  ["ability", "能力中心", ["skill", "connector"]],
                  ["automation", "自动化", ["automation"]],
                ] as [TabId, string, Category[]][]
              ).map(([id, label, cats]) => {
                const rows = items.filter(
                  (i) => cats.includes(i.category) && !excludedFromCounts(i),
                );
                const Icon = TAB_ICON[id];
                const top = rows[0];
                // Automation headline counts only mine; 内置/系统 (mostly
                // feed-pulse) are in the sub-line, total stays checkable.
                const displayCount =
                  id === "automation"
                    ? rows.filter(
                        (i) =>
                          !isSystemAutomation(i) && !isBuiltinAutomation(i),
                      ).length
                    : rows.length;
                const sub =
                  id === "ability"
                    ? `技能 ${counts.get("skill") ?? 0} · 连接器 ${counts.get("connector") ?? 0}`
                    : id === "automation"
                      ? (() => {
                          const sys = rows.filter(isSystemAutomation).length;
                          const builtin =
                            rows.filter(isBuiltinAutomation).length;
                          return `我的 ${rows.length - sys - builtin} · 内置 ${builtin} · 系统 ${sys}（共 ${rows.length}）`;
                        })()
                      : top
                        ? top.title
                        : "暂无条目";
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => goTab(id)}
                    aria-label={`查看全部${label}，共 ${rows.length} 条`}
                    className="tile tile-interactive flex flex-col gap-1.5 p-3.5 text-left"
                  >
                    <span className="flex w-full items-center gap-2">
                      <span className="icon-medallion h-8 w-8" aria-hidden>
                        <Icon size={16} />
                      </span>
                      <span className="font-display whitespace-nowrap text-base text-[var(--ink)]">
                        {label}
                      </span>
                      <span className="tnum text-sm font-semibold text-[var(--accent)]">
                        {displayCount}
                      </span>
                      <ChevronRight size={16} aria-hidden className="ml-auto flex-none text-[var(--dim)]" />
                    </span>
                    <span className="tnum block w-full break-words text-xs leading-5 text-[var(--dim)]">
                      {sub}
                    </span>
                  </button>
                );
              })}
            </section>

            {references.length > 0 && (
              <section className="mt-5">
                <SectionHeading title="参考项目" count={references.length} />
                <p className="mt-1 text-sm text-[var(--dim)]">
                  搭建这个面板时查到的 GitHub 相关项目，供借鉴结构与功能。
                </p>
                <ItemList items={references} actions={itemActions} />
              </section>
            )}
          </div>
        )}

        {dash.data && !searching && tab === "automation" && (
          <AutomationSection
            items={visible}
            statusFilter={statusFilter}
            onCreate={() => setAutomationForm({ editing: null })}
            actions={itemActions}
          />
        )}

        {dash.data &&
          !searching &&
          tab !== "overview" &&
          tab !== "resources" &&
          tab !== "automation" && (
            <div className="pt-5">
              {(tab === "memory" || tab === "all") && restoreBar}
              {tab === "spaces" && spaces.data && !spaces.data.available && (
                <p className="tile mb-5 p-3.5 text-sm leading-6 text-[var(--dim)]">
                  {spaces.data.message}下面显示的是快照里的空间记录。
                </p>
              )}
              {tab === "ability" && catalog.data && !catalog.data.available && (
                <p className="tile mb-5 p-3.5 text-sm leading-6 text-[var(--dim)]">
                  {catalog.data.message}下面显示的是快照里的能力记录。
                </p>
              )}
              {statusFilter && visible.length === 0 && (
                <div className="tile p-5">
                  <p className="text-sm text-[var(--dim)]">
                    这个分区里没有状态为「{statusFilter}」的条目。
                  </p>
                  <button
                    type="button"
                    onClick={() => setStatusFilter("")}
                    className="press mt-3 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm transition-colors hover:border-[var(--accent)]"
                  >
                    清除状态筛选
                  </button>
                </div>
              )}
              {(TABS.find((t) => t.id === tab)?.cats ?? CATEGORY_ORDER).map(
                renderCategorySection,
              )}
              {tab === "ability" && (
                <p className="text-xs leading-5 text-[var(--dim)]">
                  全部技能与连接器逐项展示（内置目录实时读取，自定义排在前面）；连接器是否已连接以全景盘点验证为准。这里永不展示密码、Token 或密钥内容。
                </p>
              )}
              {tab === "memory" && (
                <p className="text-xs leading-5 text-[var(--dim)]">
                  记忆条目可快速置顶、编辑与删除：编辑只改面板展示；删除时可选择仅从面板移除，或同时请 Muse 删除真实记忆（删除前会说明范围）。
                </p>
              )}
            </div>
          )}
      </main>

      {selectedItem && (
        <DetailSheet
          item={selectedItem}
          automation={automationByKey.get(selectedItem.itemKey)}
          onClose={() => setSelectedKey(null)}
          actions={itemActions}
        />
      )}
      {deleteTarget && (
        <DeleteDialog
          item={deleteTarget}
          automation={automationByKey.get(deleteTarget.itemKey)}
          pending={
            removeManual.isPending ||
            hide.isPending ||
            forget.isPending ||
            deleteAutomation.isPending
          }
          onClose={() => setDeleteTarget(null)}
          onDeleteManual={() => removeManual.mutate(deleteTarget.id)}
          onHideOnly={() => hide.mutate(deleteTarget.itemKey)}
          onForget={(alsoReal) =>
            forget.mutate({ item: deleteTarget, alsoRealMemory: alsoReal })
          }
          onDeleteAutomation={(panelOnly) =>
            deleteAutomation.mutate({ item: deleteTarget, panelOnly })
          }
        />
      )}
      {formState && (
        <ItemForm
          formState={formState}
          onClose={() => setFormState(null)}
          onSaved={(msg) => {
            setFormState(null);
            setNotice(msg);
            invalidate();
          }}
        />
      )}
      {updateSheetOpen && update && (
        <UpdateSheet
          update={update}
          checking={checkUpdate.isPending || !!update.checkPending}
          starting={startUpdate.isPending}
          onClose={() => setUpdateSheetOpen(false)}
          onCheck={() => checkUpdate.mutate()}
          onStart={() => startUpdate.mutate()}
          onIgnore={(v) => ignoreUpdate.mutate(v)}
        />
      )}
      {automationForm && (
        <AutomationForm
          editing={automationForm.editing}
          onClose={() => setAutomationForm(null)}
          onSaved={(msg) => {
            setAutomationForm(null);
            setNotice(msg);
            invalidate();
          }}
        />
      )}
    </div>
  );
}

/**
 * Panel update sheet: current/latest version, changelog for the new
 * version, manual check, one-click upgrade (realized by the user's
 * Muse, confirmed back before the version changes) and
 * ignore-version. No daily/automatic checking or upgrading.
 */
function UpdateSheet({
  update,
  checking,
  starting,
  onClose,
  onCheck,
  onStart,
  onIgnore,
}: {
  update: UpdateInfo;
  checking: boolean;
  starting: boolean;
  onClose: () => void;
  onCheck: () => void;
  onStart: () => void;
  onIgnore: (version: string) => void;
}) {
  useEscapeClose(onClose);
  const lastChecked = update.lastCheckedAt
    ? new Date(update.lastCheckedAt).toLocaleString("zh-CN", {
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
  const ignored =
    update.hasUpdate && update.ignoredVersion === update.latestVersion;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end bg-black/45 backdrop-blur-[2px] sm:items-center sm:justify-center"
      role="dialog"
      aria-modal="true"
      aria-label="面板更新"
      onClick={onClose}
    >
      <div
        className="sheet-glass max-h-[92dvh] w-full overflow-y-auto overscroll-contain rounded-t-[26px] p-4 pb-safe sm:max-h-[88vh] sm:max-w-lg sm:rounded-[26px] sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3.5">
          <span
            className="bg-grad-azure flex h-11 w-11 flex-none items-center justify-center rounded-2xl text-white shadow-[0_10px_20px_-8px_rgb(20_121_184/0.8)]"
            aria-hidden
          >
            <Download size={19} />
          </span>
          <div className="min-w-0 flex-1 pt-0.5">
            <h2 className="font-display text-xl leading-snug text-[var(--ink)]">
              面板更新
            </h2>
            <p className="mt-1 text-[13px] leading-5 text-[var(--dim)]">
              更新源为公开模板仓库{" "}
              <span className="font-medium whitespace-nowrap text-[var(--azure-deep)]">
                LingJunAI/muse_manage
              </span>
            </p>
          </div>
          <button
            type="button"
            aria-label="关闭更新面板"
            onClick={onClose}
            className="press flex-none rounded-full border border-[var(--border)] bg-[var(--surface)] p-1.5 text-[var(--dim)] transition-colors hover:border-[var(--accent)] hover:text-[var(--ink)]"
          >
            <X size={15} aria-hidden />
          </button>
        </div>

        <dl className="mt-5 grid grid-cols-3 gap-2.5">
          {[
            { label: "当前版本", value: update.currentVersion },
            {
              label: "仓库最新",
              value: update.latestVersion || "未检查",
            },
            { label: "上次检查", value: lastChecked || "—" },
          ].map((s) => (
            <div
              key={s.label}
              className="bg-grad-mist rounded-2xl px-3 py-3 text-center shadow-[inset_0_1px_0_rgb(255_255_255/0.5)]"
            >
              <dt className="text-[11px] leading-4 tracking-wide text-[var(--dim)]">
                {s.label}
              </dt>
              <dd className="tnum mt-1 text-[15px] leading-5 font-semibold whitespace-nowrap text-[var(--ink)]">
                {s.value}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 flex items-center gap-2 text-[13px] leading-5">
          <span
            aria-hidden
            className={`h-2 w-2 flex-none rounded-full ${
              update.hasUpdate
                ? "bg-[var(--amber)] shadow-[0_0_0_3px_rgb(168_106_13/0.18)]"
                : "bg-[var(--teal)] shadow-[0_0_0_3px_rgb(26_158_143/0.18)]"
            }`}
          />
          <span className="font-medium text-[var(--ink)]">
            {update.state === "upgrading"
              ? `正在升级到 ${update.targetVersion}`
              : update.hasUpdate
                ? ignored
                  ? `有新版本 ${update.latestVersion}（已忽略）`
                  : `有新版本 ${update.latestVersion} 可更新`
                : update.latestVersion
                  ? "已是最新版本"
                  : "尚未检查更新"}
          </span>
        </p>

        <div className="mt-3.5 space-y-3 text-sm leading-7 text-[var(--text)]">
          {update.state === "upgrading" ? (
            <p>
              正在升级到{" "}
              <span className="tnum font-semibold text-[var(--ink)]">
                {update.targetVersion}
              </span>
              （旧版本 {update.previousVersion} 已记录，可回滚）。Muse
              正在拉取模板仓库、按新版规格增量改造面板并保留你的置顶、手动条目与自动化记录；完成后回写确认，这里才会显示新版本号。
            </p>
          ) : update.hasUpdate ? (
            <>
              <p>
                有新版本{" "}
                <span className="tnum font-semibold text-[var(--ink)]">
                  {update.latestVersion}
                </span>
                {ignored && "（你已忽略此版本，更高版本仍会提示）"}。
                点「立即更新」后，由你的 Muse
                拉取模板仓库增量升级，保留全部用户数据，升级前会记录旧版本号以便回滚。若后台会话无法直接改造面板，这里会如实提示失败原因，届时在主对话中让
                Muse 按模板仓库升级即可，数据不会丢。
              </p>
              {update.changelog && (
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--mist-soft)] p-3.5">
                  <p className="tnum font-semibold text-[var(--ink)]">
                    {update.latestVersion} 更新日志
                  </p>
                  <ul className="mt-1.5 space-y-1">
                    {update.changelog
                      .split("\n")
                      .map((l) => l.replace(/^[-*]\s*/, "").trim())
                      .filter(Boolean)
                      .map((l, i) => (
                        <li key={i} className="flex gap-2">
                          <span aria-hidden className="text-[var(--accent)]">
                            ·
                          </span>
                          <span>{l}</span>
                        </li>
                      ))}
                  </ul>
                </div>
              )}
            </>
          ) : (
            <p>
              点「检查更新」手动查看模板仓库是否有新版；面板不会每天自动检查，也不会自动升级。
            </p>
          )}
          {update.state === "failed" && update.message && (
            <p className="text-[var(--amber)]">{update.message}</p>
          )}
          {update.state === "idle" && !update.hasUpdate && update.message && (
            <p className="text-[var(--dim)]">{update.message}</p>
          )}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2.5">
          {update.hasUpdate && update.state !== "upgrading" && (
            <button
              type="button"
              onClick={onStart}
              disabled={starting}
              className="press bg-grad-azure inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 text-sm font-semibold text-white shadow-[0_10px_22px_-8px_rgb(20_121_184/0.85)] disabled:opacity-50"
            >
              <Download size={15} aria-hidden />
              {starting ? "正在启动…" : `立即更新到 ${update.latestVersion}`}
            </button>
          )}
          <button
            type="button"
            onClick={onCheck}
            disabled={checking || update.state === "upgrading"}
            className={
              update.hasUpdate && update.state !== "upgrading"
                ? "press inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-medium transition-colors hover:border-[var(--accent)] disabled:opacity-50"
                : "press bg-grad-azure inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 text-sm font-semibold text-white shadow-[0_10px_22px_-8px_rgb(20_121_184/0.85)] disabled:opacity-50"
            }
          >
            <RefreshCw
              size={14}
              aria-hidden
              className={checking ? "animate-spin" : undefined}
            />
            {checking ? "检查中…" : "检查更新"}
          </button>
          {update.hasUpdate && update.state === "idle" && (
            <button
              type="button"
              onClick={() => onIgnore(ignored ? "" : update.latestVersion)}
              className="press rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm font-medium text-[var(--dim)] transition-colors hover:border-[var(--accent)] hover:text-[var(--ink)]"
            >
              {ignored ? "恢复提示" : "忽略此版本"}
            </button>
          )}
          <a
            href={update.repoUrl}
            target="_blank"
            rel="noreferrer"
            className="press inline-flex items-center gap-1 rounded-full px-3 py-2.5 text-sm font-medium text-[var(--dim)] transition-colors hover:text-[var(--azure-deep)]"
          >
            模板仓库
            <ExternalLink size={13} aria-hidden />
          </a>
        </div>

        <p className="mt-4 text-xs leading-6 text-[var(--dim)]">
          检查更新只读取仓库的版本号与更新日志，不发送任何用户数据。
        </p>
      </div>
    </div>
  );
}

function SectionHeading({
  title,
  count,
  action,
}: {
  title: string;
  count: number;
  action?: React.ReactNode;
}) {
  return (
    <h2 className="font-display flex items-center gap-2 text-lg text-[var(--ink)]">
      {title}
      <span className="tnum rounded-full bg-[var(--azure-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--azure-deep)]">
        {count} 条
      </span>
      {action}
    </h2>
  );
}

function EmptyState({
  hint,
  actionLabel,
  onAction,
}: {
  hint: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="tile mt-2.5 flex flex-col items-start gap-3 p-4">
      <p className="text-sm leading-6 text-[var(--dim)]">{hint}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="press bg-grad-azure inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium text-white shadow-[0_6px_16px_-6px_rgb(20_121_184/0.7)]"
        >
          <Plus size={15} aria-hidden />
          {actionLabel}
        </button>
      )}
    </div>
  );
}

/* ---------- Resource overview cards (quick display) ---------- */

function usageBarColor(percent: number): string {
  if (percent >= 90) return "#c0392b";
  if (percent >= 75) return "var(--amber)";
  return "var(--accent)";
}

function UsageBar({
  label,
  percent,
  color,
}: {
  label: string;
  percent: number;
  color?: string;
}) {
  const clamped = Math.min(100, Math.max(0, percent));
  return (
    <span
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      className="block h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-alt)] shadow-[inset_0_1px_2px_rgb(15_94_143/0.2)]"
    >
      <span
        className="block h-full rounded-full transition-[width] duration-500"
        style={{
          width: `${clamped}%`,
          ...(color
            ? { backgroundColor: color }
            : clamped >= 75
              ? { backgroundColor: usageBarColor(clamped) }
              : { backgroundImage: "var(--grad-azure)" }),
        }}
      />
    </span>
  );
}

function ResourceCards({
  measured,
  server,
  serverPending,
  counts,
  items,
  catalog,
  onNavigate,
  onFilterAutomation,
}: {
  measured: Measured | undefined;
  server: ServerStatus | undefined;
  serverPending: boolean;
  counts: Map<Category, number>;
  items: Item[];
  catalog: Catalog | undefined;
  onNavigate: (tab: TabId) => void;
  onFilterAutomation: (status: string) => void;
}) {
  const eff = server?.metrics
    ? effectiveMetrics(server.metrics, measured)
    : null;
  const metrics = eff?.metrics ?? null;
  const derived = metrics ? deriveServer(metrics) : null;
  const n = (cat: Category) => counts.get(cat) ?? 0;

  const automations = items.filter(
    (i) => i.category === "automation" && !excludedFromCounts(i),
  );
  const systemCount = automations.filter(isSystemAutomation).length;
  const builtinCount = automations.filter(isBuiltinAutomation).length;
  const userAutoCount = automations.length - systemCount - builtinCount;
  const hasSystemSummary = items.some(
    (i) => i.category === "automation" && isSummary(i),
  );
  const autoOn = countMatching(automations, /^已启用$/);
  const autoOff = countMatching(automations, /^已停用$/);
  const autoPending = countMatching(automations, /待生效|同步中|删除中|同步失败/);
  const myAutoOn = automations.filter(
    (i) =>
      !isSystemAutomation(i) &&
      !isBuiltinAutomation(i) &&
      i.status === "已启用",
  ).length;
  const connected = countMatching(
    items.filter((i) => i.category === "connector" || i.category === "skill"),
    /已连接/,
  );
  const customSkills = catalog?.available
    ? catalog.skills.filter((s) => s.custom).length
    : (metrics?.customSkillsCount ?? null);
  const customConnectors = catalog?.available
    ? catalog.connectors.filter((c) => c.custom).length
    : (metrics?.customConnectorsCount ?? null);
  const contentTotal =
    n("space") + n("project") + n("goal") + n("task") + n("file") + n("memory");
  const inProgress = countMatching(
    items.filter((i) => ["project", "goal", "task"].includes(i.category)),
    /进行/,
  );

  return (
    <div className="mt-3 grid grid-cols-1 gap-2.5 [perspective:1200px] min-[560px]:grid-cols-2 lg:grid-cols-4">
      {/* Compute & storage (live) */}
      <button
        type="button"
        onClick={() => onNavigate("resources")}
        aria-label="查看计算与存储资源详情"
        className="tile tile-interactive kpi-tilt flex flex-col p-3.5 text-left"
      >
        <span className="flex items-center gap-2 whitespace-nowrap text-sm font-medium text-[var(--dim)]">
          <span className="icon-medallion h-8 w-8" aria-hidden><Server size={16} /></span>
          计算与存储
          {derived && (
            <span
              className={`ml-auto rounded-full border px-2 py-0.5 text-xs ${derived.health.tone}`}
            >
              {derived.health.label}
            </span>
          )}
        </span>
        {metrics && derived ? (
          <span className="mt-2 flex flex-1 items-center gap-3">
            <RingGauge
              percent={derived.memPercent}
              label={`有效内存已用 ${derived.memPercent.toFixed(1)}%`}
              value={`${derived.memPercent.toFixed(0)}%`}
              sub="内存已用"
              size={80}
              color={derived.memPercent >= 80 ? usageBarColor(derived.memPercent) : undefined}
            />
            <span className="min-w-0 flex-1 space-y-2.5">
              <span className="block">
                <span className="tnum flex justify-between text-xs text-[var(--dim)]">
                  <span>CPU 负载</span>
                  <span>
                    {metrics.load1.toFixed(2)} / {metrics.cpuCores} 核
                  </span>
                </span>
                <span className="mt-1 block">
                  <UsageBar
                    label={`CPU 1 分钟负载 ${metrics.load1.toFixed(2)}，共 ${metrics.cpuCores} 核（负载不等于利用率）`}
                    percent={derived.loadRatioPercent}
                    color="var(--azure)"
                  />
                </span>
              </span>
              <span className="block">
                <span className="tnum flex justify-between text-xs text-[var(--dim)]">
                  <span>{derived.diskQuotaUnknown ? "面板可见卷配额" : eff?.diskFromSnapshot ? "磁盘已用（快照实测）" : "磁盘已用"}</span>
                  <span>
                    {derived.diskQuotaUnknown && metrics.diskTotalBytes != null
                      ? formatBytes(metrics.diskTotalBytes)
                      : formatDiskPercent(derived.diskPercent)}
                  </span>
                </span>
                <span className="mt-1 block">
                  <UsageBar
                    label={
                      derived.diskQuotaUnknown && metrics.diskTotalBytes != null
                        ? `面板进程读到的卷按配额报告 ${formatBytes(metrics.diskTotalBytes)}，已用量未报告，不等同于主目录所在卷`
                        : `磁盘已用 ${formatDiskPercent(derived.diskPercent)}`
                    }
                    percent={
                      derived.diskPercent ??
                      (derived.diskQuotaUnknown &&
                      metrics.diskFreeBytes != null &&
                      metrics.diskTotalBytes
                        ? (metrics.diskFreeBytes / metrics.diskTotalBytes) * 100
                        : 0)
                    }
                    color="var(--mist)"
                  />
                </span>
              </span>
              <span className="tnum block text-xs leading-5 text-[var(--dim)]">
                {formatBytes(derived.memUsed)} / 有效{" "}
                {formatBytes(derived.memEffectiveBytes)}
                {metrics.workspaceBytes != null &&
                  ` · 工作区${eff?.workspaceFromSnapshot ? "（快照实测）" : workspaceIsSubset(metrics) ? "可读部分" : ""} ${formatBytes(metrics.workspaceBytes)}`}
              </span>
            </span>
          </span>
        ) : (
          <span className="mt-3 block text-sm leading-6 text-[var(--dim)]">
            {serverPending
              ? "正在读取服务器指标…"
              : (server?.message ?? "实时指标暂时读不到，点进资源页可重试。")}
          </span>
        )}
      </button>

      {/* Content assets */}
      <button
        type="button"
        onClick={() => onNavigate("spaces")}
        aria-label="查看空间与项目"
        className="tile tile-interactive kpi-tilt flex flex-col p-3.5 text-left"
      >
        <span className="flex items-center gap-2 whitespace-nowrap text-sm font-medium text-[var(--dim)]">
          <span className="icon-medallion h-8 w-8" aria-hidden><FolderKanban size={16} /></span>
          内容与项目
          {inProgress > 0 && (
            <span className="tnum ml-auto rounded-full border border-[var(--accent)] px-2 py-0.5 text-xs text-[var(--accent)]">
              {inProgress} 项进行中
            </span>
          )}
        </span>
        <span className="mt-2 flex items-baseline gap-2">
          <span className="tnum font-display text-[28px] leading-none text-[var(--ink)]">
            {contentTotal}
          </span>
          <span className="whitespace-nowrap text-sm text-[var(--dim)]">条记录（条目口径）</span>
          {metrics?.spacesCount != null && (
            <span className="tnum ml-auto whitespace-nowrap text-xs text-[var(--dim)]">
              磁盘上 {metrics.spacesCount} 个空间
            </span>
          )}
        </span>
        <span className="mt-2.5 block">
          <SegmentedBar
            ariaLabel={`内容构成（条目口径）：空间 ${n("space")} 个，助手跟踪项 ${n("project")} 项，用户目标 ${n("goal")} 个，任务 ${n("task")} 条，文件条目 ${n("file")} 条，记忆条目 ${n("memory")} 条`}
            segments={(["space", "project", "goal", "task", "file", "memory"] as Category[]).map(
              (c) => ({
                label: CATEGORY_LABEL[c],
                value: n(c),
                color: CATEGORY_COLORS[c],
              }),
            )}
          />
        </span>
        <span className="mt-auto grid grid-cols-3 gap-x-1 gap-y-1.5 pt-2.5">
          {(["space", "project", "goal", "task", "file", "memory"] as Category[]).map(
            (c) => {
              const Icon = CATEGORY_ICON[c];
              return (
                <span
                  key={c}
                  className="flex items-center gap-1 text-xs text-[var(--dim)]"
                >
                  <Icon
                    size={13}
                    aria-hidden
                    className="flex-none"
                    style={{ color: CATEGORY_COLORS[c] }}
                  />
                  {c === "project"
                    ? "跟踪项"
                    : c === "goal"
                      ? "用户目标"
                      : c === "file"
                        ? "文件条目"
                        : c === "memory"
                          ? "记忆条目"
                          : CATEGORY_LABEL[c]}
                  <span className="tnum font-semibold text-[var(--ink)]">{n(c)}</span>
                </span>
              );
            },
          )}
        </span>
      </button>

      {/* Capabilities: every skill/connector itemized */}
      <button
        type="button"
        onClick={() => onNavigate("ability")}
        aria-label="查看能力中心"
        className="tile tile-interactive kpi-tilt flex flex-col p-3.5 text-left"
      >
        <span className="flex items-center gap-2 whitespace-nowrap text-sm font-medium text-[var(--dim)]">
          <span className="icon-medallion h-8 w-8" aria-hidden><Sparkles size={16} /></span>
          能力中心
          <span className="tnum ml-auto rounded-full border border-[var(--border)] px-2 py-0.5 text-xs text-[var(--dim)]">
            {connected > 0 ? `已连接 ${connected}` : "逐项展示"}
          </span>
        </span>
        <span className="mt-2 grid grid-cols-2 gap-2">
          <span className="flex items-center gap-2 bg-grad-mist rounded-xl px-2.5 py-2.5 shadow-[inset_0_1px_0_rgb(255_255_255/0.5)]">
            <Sparkles size={20} aria-hidden className="flex-none" style={{ color: CATEGORY_COLORS.skill }} />
            <span>
              <span className="tnum block text-xl font-semibold leading-none text-[var(--ink)]">
                {n("skill")}
              </span>
              <span className="mt-1 block whitespace-nowrap text-[11px] leading-none text-[var(--dim)]">
                个技能
              </span>
            </span>
          </span>
          <span className="flex items-center gap-2 bg-grad-mist rounded-xl px-2.5 py-2.5 shadow-[inset_0_1px_0_rgb(255_255_255/0.5)]">
            <Plug size={20} aria-hidden className="flex-none" style={{ color: CATEGORY_COLORS.connector }} />
            <span>
              <span className="tnum block text-xl font-semibold leading-none text-[var(--ink)]">
                {n("connector")}
              </span>
              <span className="mt-1 block whitespace-nowrap text-[11px] leading-none text-[var(--dim)]">
                个连接器
              </span>
            </span>
          </span>
        </span>
        <span className="mt-2.5 block">
          <SegmentedBar
            ariaLabel={`技能 ${n("skill")} 个，连接器 ${n("connector")} 个`}
            segments={[
              { label: "技能", value: n("skill"), color: CATEGORY_COLORS.skill },
              {
                label: "连接器",
                value: n("connector"),
                color: CATEGORY_COLORS.connector,
              },
            ]}
          />
        </span>
        <span className="tnum mt-auto block pt-2 text-xs text-[var(--dim)]">
          {customSkills != null && customConnectors != null
            ? `自定义技能 ${customSkills} · 自定义连接器 ${customConnectors}`
            : "自定义技能与连接器见能力中心"}
        </span>
      </button>

      {/* Automation: headline counts only mine; the 已启用/已停用 rows are
          clickable filters into the automation tab, not switches. */}
      <div className="tile kpi-tilt flex flex-col p-3.5">
        <button
          type="button"
          onClick={() => onNavigate("automation")}
          aria-label="查看自动化"
          className="press flex items-center gap-2 whitespace-nowrap text-left text-sm font-medium text-[var(--dim)]"
        >
          <span className="icon-medallion h-8 w-8" aria-hidden><AlarmClock size={16} /></span>
          自动化
          {myAutoOn > 0 && (
            <span className="tnum ml-auto rounded-full border border-[var(--accent)] px-2 py-0.5 text-xs text-[var(--accent)]">
              我的 {myAutoOn} 个运行中
            </span>
          )}
          <ChevronRight size={15} aria-hidden className="flex-none" />
        </button>
        <span className="mt-2 flex items-baseline gap-2">
          <span className="tnum font-display text-[28px] leading-none text-[var(--ink)]">
            {userAutoCount}
          </span>
          <span className="whitespace-nowrap text-sm text-[var(--dim)]">个我的自动化</span>
          {autoPending > 0 && (
            <span className="tnum ml-auto whitespace-nowrap rounded-full border border-[var(--amber)] px-2 py-0.5 text-[11px] text-[var(--amber)]">
              同步中 {autoPending}
            </span>
          )}
        </span>
        <span className="tnum mt-1 block text-xs text-[var(--dim)]">
          {automations.length === 0
            ? "在自动化页新建，或在对话里设提醒"
            : systemCount > 0 || builtinCount > 0
              ? `内置 ${builtinCount} · 系统 ${systemCount}（共 ${automations.length} 个）`
              : hasSystemSummary
                ? "提醒与定时刷新；系统任务另有汇总"
                : "提醒、定时刷新与后台工作"}
        </span>
        <span className="mt-auto block space-y-1 pt-2.5">
          {(
            [
              ["已启用", autoOn, true],
              ["已停用", autoOff, false],
            ] as [string, number, boolean][]
          ).map(([label, count, on]) => (
            <button
              key={label}
              type="button"
              onClick={() => onFilterAutomation(label)}
              aria-label={`筛选${label}的自动化，共 ${count} 个`}
              className="press flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-[var(--mist-soft)]"
            >
              <span
                aria-hidden
                className={`h-2 w-2 flex-none rounded-full ${
                  on ? "bg-[var(--accent)]" : "bg-[var(--border)]"
                }`}
              />
              <span className="text-sm text-[var(--dim)]">{label}</span>
              <span className="tnum ml-auto text-base font-semibold text-[var(--ink)]">
                {count}
              </span>
              <ChevronRight size={14} aria-hidden className="flex-none text-[var(--dim)]" />
            </button>
          ))}
        </span>
      </div>
    </div>
  );
}

/* ---------- Resource breakdown ---------- */

function statusBarColor(status: string): string {
  if (/停用|暂停|为空|未|待|同步/.test(status)) return "#d9a441";
  if (/完成/.test(status)) return "#7fa8c4";
  if (/进行|启用|已连接|活跃|运行|自定义/.test(status)) return "#1a86c9";
  return "#a9c7de";
}

function ResourceBreakdown({
  items,
  counts,
  onPickStatus,
  onNavigate,
}: {
  items: Item[];
  counts: Map<Category, number>;
  onPickStatus: (status: string) => void;
  onNavigate: (tab: TabId) => void;
}) {
  // The catalog (hundreds of skill/connector entries) is itemized in the
  // ability tab; including it here would swamp the composition charts,
  // so it is tallied separately and labeled as such.
  const chartCats = CATEGORY_ORDER.filter(
    (c) => c !== "skill" && c !== "connector",
  );
  const chartData = chartCats
    .filter((c) => (counts.get(c) ?? 0) > 0)
    .map((c) => ({
      category: c,
      label: CATEGORY_LABEL[c],
      count: counts.get(c) ?? 0,
    }));
  const realTotal = chartData.reduce((sum, d) => sum + d.count, 0);
  const statusRows = useMemo(() => {
    const map = new Map<string, number>();
    for (const i of items) {
      if (i.category === "skill" || i.category === "connector") continue;
      if (i.status && !excludedFromCounts(i))
        map.set(i.status, (map.get(i.status) ?? 0) + 1);
    }
    return [...map.entries()]
      .map(([status, count]) => ({ status, count }))
      .sort((a, b) => b.count - a.count);
  }, [items]);
  const statusTotal = statusRows.reduce((sum, r) => sum + r.count, 0);

  if (items.length === 0) {
    return (
      <section className="tile p-5">
        <h2 className="font-display text-lg text-[var(--ink)]">资源分布</h2>
        <p className="mt-2 text-sm leading-6 text-[var(--dim)]">
          还没有快照。点上方「刷新全景」盘点后，这里会按类型与状态汇总你的全部资源。
        </p>
      </section>
    );
  }

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <section aria-label="按类型分布" className="tile p-4 sm:p-5">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-display text-lg text-[var(--ink)]">按类型分布</h2>
          <span className="tnum text-sm text-[var(--dim)]">共 {realTotal} 条</span>
        </div>
        <div className="mt-2 flex flex-col items-center gap-2 min-[480px]:flex-row">
          <div
            className="relative flex-none"
            style={{ width: 168, height: 168 }}
            role="img"
            aria-label={`类型构成：${chartData
              .map((d) => `${d.label} ${d.count} 条`)
              .join("，")}`}
          >
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Tooltip
                  formatter={(value: number, name: string) => [`${value} 条`, name]}
                  contentStyle={{
                    backgroundColor: "var(--surface)",
                    border: "1px solid var(--border)",
                    borderRadius: 10,
                    color: "var(--text)",
                    fontSize: 13,
                  }}
                />
                <Pie
                  data={chartData}
                  dataKey="count"
                  nameKey="label"
                  innerRadius={52}
                  outerRadius={78}
                  paddingAngle={2}
                  cornerRadius={5}
                  stroke="var(--surface)"
                  strokeWidth={2}
                  isAnimationActive={false}
                >
                  {chartData.map((d) => (
                    <Cell key={d.category} fill={CATEGORY_COLORS[d.category]} />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="tnum font-display text-3xl leading-none text-[var(--ink)]">
                {realTotal}
              </span>
              <span className="mt-1 text-xs text-[var(--dim)]">条记录</span>
            </span>
          </div>
          <ul className="grid w-full flex-1 grid-cols-2 gap-1.5 min-[480px]:grid-cols-1">
            {chartData.map((d) => {
              const Icon = CATEGORY_ICON[d.category];
              const percent = realTotal > 0 ? (d.count / realTotal) * 100 : 0;
              return (
                <li
                  key={d.category}
                  className="flex items-center gap-2 bg-grad-mist rounded-xl px-2.5 py-2 text-sm"
                >
                  <span
                    aria-hidden
                    className="flex h-7 w-7 flex-none items-center justify-center rounded-lg text-white shadow-sm"
                    style={{
                      backgroundImage: `linear-gradient(135deg, ${CATEGORY_COLORS[d.category]}, color-mix(in srgb, ${CATEGORY_COLORS[d.category]} 58%, #22a7c9))`,
                    }}
                  >
                    <Icon size={15} />
                  </span>
                  <span className="min-w-0 flex-1 truncate">{d.label}</span>
                  <span className="tnum flex-none font-semibold text-[var(--ink)]">
                    {d.count}
                  </span>
                  <span className="tnum w-10 flex-none text-right text-xs text-[var(--dim)]">
                    {percent.toFixed(0)}%
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
        <p className="tnum mt-2 text-xs leading-5 text-[var(--dim)]">
          能力目录单独统计：技能 {counts.get("skill") ?? 0} 个 · 连接器{" "}
          {counts.get("connector") ?? 0} 个，逐项见能力中心，不计入上图构成。
          上图为条目口径：项目是助手跟踪项、目标是用户目标，文件/记忆是登记条目数（非磁盘文件数/记忆文件数）。
        </p>
        <button
          type="button"
          onClick={() => onNavigate("all")}
          className="press mt-1 inline-flex items-center text-sm font-medium text-[var(--accent)]"
          aria-label="查看全部条目"
        >
          查看全部条目
          <ChevronRight size={15} aria-hidden />
        </button>
      </section>

      <section aria-label="按状态分布" className="tile p-4 sm:p-5">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-display text-lg text-[var(--ink)]">按状态分布</h2>
          <span className="tnum text-sm text-[var(--dim)]">
            {statusTotal} 条有状态
          </span>
        </div>
        {statusRows.length === 0 ? (
          <p className="mt-3 text-sm text-[var(--dim)]">条目还没有状态标记。</p>
        ) : (
          <>
            <div className="mt-4">
              <SegmentedBar
                height={16}
                ariaLabel={`状态构成：${statusRows
                  .map((r) => `${r.status} ${r.count} 条`)
                  .join("，")}`}
                segments={statusRows.map((r) => ({
                  label: r.status,
                  value: r.count,
                  color: statusBarColor(r.status),
                  display: `${r.count} 条`,
                }))}
              />
              <div className="mt-2">
                <SegmentLegend
                  segments={statusRows.map((r) => ({
                    label: r.status,
                    value: r.count,
                    color: statusBarColor(r.status),
                    display: `${r.count} 条`,
                  }))}
                />
              </div>
            </div>
            <ul className="mt-3 space-y-1">
              {statusRows.map((r) => {
                const percent =
                  statusTotal > 0 ? (r.count / statusTotal) * 100 : 0;
                return (
                  <li key={r.status}>
                    <button
                      type="button"
                      onClick={() => onPickStatus(r.status)}
                      aria-label={`筛选状态为${r.status}的条目，共 ${r.count} 条`}
                      className="press w-full rounded-lg px-2 py-2 text-left transition-colors hover:bg-[var(--surface-alt)]"
                    >
                      <span className="flex items-baseline justify-between gap-2 text-sm">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-xs ${statusTone(r.status)}`}
                        >
                          {r.status}
                        </span>
                        <span className="tnum text-[var(--dim)]">
                          {r.count} 条 · {percent.toFixed(0)}%
                        </span>
                      </span>
                      <span className="mt-2 block">
                        <UsageBar
                          label={`${r.status}占 ${percent.toFixed(0)}%`}
                          percent={percent}
                          color={statusBarColor(r.status)}
                        />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        <p className="mt-2 text-xs text-[var(--dim)]">
          点任意状态即可筛选查看对应条目（能力目录状态在能力中心筛选）。
        </p>
      </section>
    </div>
  );
}

/* ---------- Server / compute panel ---------- */

function formatDiskPercent(percent: number | null): string {
  if (percent == null) return "暂无数据";
  if (percent > 0 && percent < 0.1) return "<0.1%";
  return `${percent.toFixed(1)}%`;
}

function formatUptime(totalSeconds: number): string {
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (days > 0) return `${days} 天 ${hours} 小时`;
  if (hours > 0) return `${hours} 小时 ${minutes} 分钟`;
  return `${minutes} 分钟`;
}

function ServerStat({
  icon: Icon,
  label,
  value,
  sub,
}: {
  icon: typeof LayoutGrid;
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="min-w-0 bg-grad-mist rounded-2xl px-3 py-2.5 shadow-[inset_0_1px_0_rgb(255_255_255/0.45)]">
      <p className="flex items-center gap-1.5 text-xs text-[var(--dim)]">
        <Icon size={14} aria-hidden className="flex-none text-[var(--accent)]" />
        {label}
      </p>
      <p className="tnum mt-1 break-words text-base font-semibold text-[var(--ink)]">{value}</p>
      {sub && <p className="tnum mt-0.5 text-xs leading-5 text-[var(--dim)]">{sub}</p>}
    </div>
  );
}

function ServerPanel({
  measured,
  status,
  pending,
  failed,
  refreshing,
  onRefresh,
}: {
  measured: Measured | undefined;
  status: ServerStatus | undefined;
  pending: boolean;
  failed: boolean;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const eff = status?.metrics
    ? effectiveMetrics(status.metrics, measured)
    : null;
  const metrics: ServerMetrics | null = eff?.metrics ?? null;
  const derived = metrics ? deriveServer(metrics) : null;

  return (
    <section aria-label="计算与存储资源" className="tile p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-display flex items-center gap-2 text-lg text-[var(--ink)]">
          <Server size={18} aria-hidden className="text-[var(--accent)]" />
          计算与存储
        </h2>
        {derived && (
          <span
            className={`rounded-full border px-2 py-0.5 text-xs ${derived.health.tone}`}
          >
            {derived.health.label}
          </span>
        )}
        <span className="ml-auto flex items-center gap-2">
          {metrics && (
            <span className="tnum text-xs text-[var(--dim)]">
              实时采样{" "}
              {new Date(metrics.sampledAt).toLocaleTimeString("zh-CN", {
                hour12: false,
              })}
              （每 10 秒）
            </span>
          )}
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            aria-label="刷新服务器状态"
            className="press inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-3 py-1 text-sm text-[var(--dim)] transition-colors hover:border-[var(--accent)] disabled:opacity-50"
          >
            <RefreshCw
              size={14}
              aria-hidden
              className={refreshing ? "animate-spin" : undefined}
            />
            刷新
          </button>
        </span>
      </div>

      {pending && !metrics && (
        <p className="mt-3 text-sm text-[var(--dim)]">正在读取服务器指标…</p>
      )}
      {!pending && !metrics && (
        <p className="mt-3 text-sm leading-6 text-[var(--dim)]">
          {failed
            ? "服务器指标读取失败，点「刷新」重试。"
            : (status?.message ?? "当前读不到服务器指标。")}
        </p>
      )}

      {metrics && derived && (
        <>
          <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            {(
              [
                {
                  icon: MemoryStick,
                  label: "运行内存",
                  percent: derived.memPercent,
                  value: `${derived.memPercent.toFixed(0)}%`,
                  sub: `${formatBytes(derived.memUsed)} / 有效 ${formatBytes(derived.memEffectiveBytes)}`,
                  color: derived.memPercent >= 80 ? usageBarColor(derived.memPercent) : undefined,
                  gradient: ["#1479b8", "#22a7c9", "#1a9e8f"] as [string, string, string],
                },
                {
                  icon: HardDrive,
                  label: derived.diskQuotaUnknown ? "面板可见卷配额" : "磁盘已用",
                  percent:
                    derived.diskPercent ??
                    (derived.diskQuotaUnknown &&
                    metrics.diskFreeBytes != null &&
                    metrics.diskTotalBytes
                      ? (metrics.diskFreeBytes / metrics.diskTotalBytes) * 100
                      : 0),
                  value:
                    derived.diskUsed != null
                      ? formatDiskPercent(derived.diskPercent)
                      : derived.diskQuotaUnknown && metrics.diskTotalBytes != null
                        ? formatBytes(metrics.diskTotalBytes)
                        : "暂无",
                  sub:
                    derived.diskUsed != null && metrics.diskTotalBytes != null
                      ? `已用 ${formatBytes(derived.diskUsed)} / 总量 ${formatBytes(metrics.diskTotalBytes)}`
                      : derived.diskQuotaUnknown
                        ? "配额报告，未扣已用量"
                        : derived.diskAvail != null
                          ? `可用 ${formatBytes(derived.diskAvail)}`
                          : "读不到磁盘指标",
                  color: undefined,
                  gradient: ["#4a90c4", "#22a7c9", "#7a6fd0"] as [string, string, string],
                },
                {
                  icon: Cpu,
                  label: "CPU 负载",
                  percent: derived.loadRatioPercent,
                  value: metrics.load1.toFixed(2),
                  sub: `${metrics.cpuCores} 核 · 1 分钟负载（非利用率）`,
                  color: undefined,
                  gradient: ["#1479b8", "#22a7c9", "#1a9e8f"] as [string, string, string],
                },
                {
                  icon: Database,
                  label: "交换区",
                  percent:
                    metrics.swapTotalBytes > 0
                      ? (derived.swapUsed / metrics.swapTotalBytes) * 100
                      : 0,
                  value:
                    metrics.swapTotalBytes > 0
                      ? `${((derived.swapUsed / metrics.swapTotalBytes) * 100).toFixed(0)}%`
                      : "未启用",
                  sub:
                    metrics.swapTotalBytes > 0
                      ? `${formatBytes(derived.swapUsed)} / ${formatBytes(metrics.swapTotalBytes)}`
                      : "无交换区",
                  color: undefined,
                  gradient: ["#5b7fd4", "#7a6fd0", "#b07fd4"] as [string, string, string],
                },
              ] as const
            ).map((g) => (
              <div
                key={g.label}
                className="bg-grad-mist flex flex-col items-center rounded-2xl px-2 py-3 text-center shadow-[inset_0_1px_0_rgb(255_255_255/0.5),0_10px_20px_-16px_rgb(15_94_143/0.7)]"
              >
                <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--dim)]">
                  <g.icon size={14} aria-hidden style={{ color: g.color ?? g.gradient[0] }} />
                  {g.label}
                </p>
                <div className="mt-1">
                  <RingGauge
                    percent={g.percent}
                    label={`${g.label} ${g.value}，${g.sub}`}
                    value={g.value}
                    size={84}
                    color={g.color}
                    gradient={g.gradient}
                  />
                </div>
                <p className="tnum -mt-1 text-[11px] leading-4 text-[var(--dim)]">
                  {g.sub}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div>
              <p className="flex items-center gap-1.5 text-sm font-medium text-[var(--ink)]">
                <MemoryStick size={15} aria-hidden className="text-[var(--accent)]" />
                内存构成
                <span className="tnum text-xs font-normal text-[var(--dim)]">
                  名义总内存 {formatBytes(metrics.memTotalBytes)}
                </span>
              </p>
              <div className="mt-2.5">
                <SegmentedBar
                  height={18}
                  ariaLabel={`内存构成：应用匿名内存 ${formatBytes(metrics.memAnonBytes)}，其他已用 ${formatBytes(Math.max(0, derived.memUsed - metrics.memAnonBytes))}，可用 ${formatBytes(metrics.memAvailableBytes)}${derived.memBalloonBytes > 0 ? `，Balloon 预留 ${formatBytes(derived.memBalloonBytes)}` : ""}`}
                  segments={[
                    {
                      label: "应用匿名内存",
                      value: metrics.memAnonBytes,
                      color: "#1a86c9",
                      display: formatBytes(metrics.memAnonBytes),
                    },
                    {
                      label: "其他已用",
                      value: Math.max(0, derived.memUsed - metrics.memAnonBytes),
                      color: "#5b7fd4",
                      display: formatBytes(
                        Math.max(0, derived.memUsed - metrics.memAnonBytes),
                      ),
                    },
                    {
                      label: "可用",
                      value: metrics.memAvailableBytes,
                      color: "#a9c7de",
                      display: formatBytes(metrics.memAvailableBytes),
                    },
                    {
                      label: "Balloon 预留",
                      value: derived.memBalloonBytes,
                      color: "#d7e6f1",
                      display: formatBytes(derived.memBalloonBytes),
                    },
                  ]}
                />
              </div>
              <div className="mt-2">
                <SegmentLegend
                  segments={[
                    {
                      label: "应用匿名内存",
                      value: metrics.memAnonBytes,
                      color: "#1a86c9",
                      display: formatBytes(metrics.memAnonBytes),
                    },
                    {
                      label: "其他已用",
                      value: Math.max(0, derived.memUsed - metrics.memAnonBytes),
                      color: "#5b7fd4",
                      display: formatBytes(
                        Math.max(0, derived.memUsed - metrics.memAnonBytes),
                      ),
                    },
                    {
                      label: "可用",
                      value: metrics.memAvailableBytes,
                      color: "#a9c7de",
                      display: formatBytes(metrics.memAvailableBytes),
                    },
                    {
                      label: "Balloon 预留",
                      value: derived.memBalloonBytes,
                      color: "#d7e6f1",
                      display: formatBytes(derived.memBalloonBytes),
                    },
                  ]}
                />
              </div>
              <p className="tnum mt-2 text-xs leading-5 text-[var(--dim)]">
                有效内存 {formatBytes(derived.memEffectiveBytes)} · 空闲{" "}
                {formatBytes(metrics.memFreeBytes)} · 缓存{" "}
                {formatBytes(metrics.memCachedBytes)}
              </p>
              {metrics.memBalloonBytes > 0 && (
                <p className="mt-2 text-xs leading-5 text-[var(--dim)]">
                  为什么看起来占用高：名义总内存 {formatBytes(metrics.memTotalBytes)} 里有{" "}
                  {formatBytes(metrics.memBalloonBytes)} 是宿主通过 Balloon
                  预留回收的内存（上图最浅的一段），不属于你的应用在用；真正能用的有效内存只有{" "}
                  {formatBytes(derived.memEffectiveBytes)}。所以这里按有效内存计算占用（当前{" "}
                  {derived.memPercent.toFixed(0)}%），其中应用匿名内存约{" "}
                  {formatBytes(metrics.memAnonBytes)}，其余包含内核、页表、不可回收缓存及其他系统占用。
                </p>
              )}
            </div>

            <div>
              <p className="flex items-center gap-1.5 text-sm font-medium text-[var(--ink)]">
                <HardDrive size={15} aria-hidden className="text-[var(--accent)]" />
                磁盘构成
                <span className="tnum text-xs font-normal text-[var(--dim)]">
                  {eff?.diskFromSnapshot
                    ? `${metrics.diskPath} · 全景快照 df 实测`
                    : `读取路径 ${metrics.diskPath || "未知"}${derived.diskQuotaUnknown ? "（配额报告，非主目录卷 df 口径）" : ""}`}
                </span>
              </p>
              {derived.diskUsed != null && metrics.diskTotalBytes != null ? (
                <>
                  <div className="mt-2.5">
                    <SegmentedBar
                      height={18}
                      ariaLabel={`磁盘已用 ${formatBytes(derived.diskUsed)}，可用 ${formatBytes(derived.diskAvail ?? 0)}，共 ${formatBytes(metrics.diskTotalBytes)}，读取路径 ${metrics.diskPath}`}
                      segments={[
                        {
                          label: "其他已用",
                          value: Math.max(
                            0,
                            derived.diskUsed - (metrics.workspaceBytes ?? 0),
                          ),
                          color: "#1a86c9",
                          display: formatBytes(derived.diskUsed),
                        },
                        {
                          label: "工作区",
                          value: metrics.workspaceBytes ?? 0,
                          color: "#22a7c9",
                          display:
                            metrics.workspaceBytes != null
                              ? formatBytes(metrics.workspaceBytes)
                              : undefined,
                        },
                        {
                          label: "可用",
                          value: derived.diskAvail ?? 0,
                          color: "#d7e6f1",
                          display: formatBytes(derived.diskAvail ?? 0),
                        },
                      ]}
                    />
                  </div>
                  <div className="mt-2">
                    <SegmentLegend
                      segments={[
                        {
                          label: "已用",
                          value: derived.diskUsed,
                          color: "#1a86c9",
                          display: formatBytes(derived.diskUsed),
                        },
                        {
                          label: workspaceIsSubset(metrics) && !eff?.workspaceFromSnapshot ? "其中工作区可读部分" : "其中工作区",
                          value: metrics.workspaceBytes ?? 0,
                          color: "#22a7c9",
                          display:
                            metrics.workspaceBytes != null
                              ? formatBytes(metrics.workspaceBytes)
                              : undefined,
                        },
                        {
                          label: "可用",
                          value: derived.diskAvail ?? 0,
                          color: "#a9c7de",
                          display: formatBytes(derived.diskAvail ?? 0),
                        },
                      ]}
                    />
                  </div>
                  <p className="tnum mt-2 text-xs leading-5 text-[var(--dim)]">
                    总量 {formatBytes(metrics.diskTotalBytes)} · 已用{" "}
                    {formatBytes(derived.diskUsed)}（
                    {formatDiskPercent(derived.diskPercent)}）· 可用{" "}
                    {formatBytes(derived.diskAvail ?? 0)}
                    {metrics.workspaceBytes != null &&
                      ` · 工作区${eff?.workspaceFromSnapshot ? "（快照实测）" : workspaceIsSubset(metrics) ? "可读部分" : ""} ${formatBytes(metrics.workspaceBytes)}`}
                    {metrics.spacesBytes != null &&
                      ` · 空间目录 ts-spaces 共占 ${formatBytes(metrics.spacesBytes)}`}
                  </p>
                </>
              ) : derived.diskQuotaUnknown && metrics.diskTotalBytes != null ? (
                <>
                  <div className="mt-2.5">
                    <SegmentedBar
                      height={18}
                      ariaLabel={`面板可见卷配额 ${formatBytes(metrics.diskTotalBytes)}，读取路径 ${metrics.diskPath}，工作区占用 ${metrics.workspaceBytes != null ? formatBytes(metrics.workspaceBytes) : "未知"}`}
                      segments={[
                        {
                          label: "工作区",
                          value: metrics.workspaceBytes ?? 0,
                          color: "#22a7c9",
                          display:
                            metrics.workspaceBytes != null
                              ? formatBytes(metrics.workspaceBytes)
                              : undefined,
                        },
                        {
                          label: "其余空间",
                          value: Math.max(
                            0,
                            metrics.diskTotalBytes - (metrics.workspaceBytes ?? 0),
                          ),
                          color: "#d7e6f1",
                          display: formatBytes(
                            Math.max(
                              0,
                              metrics.diskTotalBytes - (metrics.workspaceBytes ?? 0),
                            ),
                          ),
                        },
                      ]}
                    />
                  </div>
                  <div className="mt-2">
                    <SegmentLegend
                      segments={[
                        {
                          label: "工作区",
                          value: metrics.workspaceBytes ?? 0,
                          color: "#22a7c9",
                          display:
                            metrics.workspaceBytes != null
                              ? formatBytes(metrics.workspaceBytes)
                              : undefined,
                        },
                        {
                          label: "其余空间",
                          value: Math.max(
                            0,
                            metrics.diskTotalBytes - (metrics.workspaceBytes ?? 0),
                          ),
                          color: "#a9c7de",
                          display: formatBytes(
                            Math.max(
                              0,
                              metrics.diskTotalBytes - (metrics.workspaceBytes ?? 0),
                            ),
                          ),
                        },
                      ]}
                    />
                  </div>
                  <p className="tnum mt-2 text-xs leading-5 text-[var(--dim)]">
                    面板可见卷配额 {formatBytes(metrics.diskTotalBytes)}
                    {metrics.workspaceBytes != null &&
                      ` · 工作区${eff?.workspaceFromSnapshot ? "（快照实测）" : workspaceIsSubset(metrics) ? "可读部分" : ""} ${formatBytes(metrics.workspaceBytes)}`}
                    {metrics.spacesBytes != null &&
                      ` · 空间目录 ts-spaces 共占 ${formatBytes(metrics.spacesBytes)}`}
                  </p>
                  <p className="mt-1 text-xs leading-5 text-[var(--dim)]">
                    面板进程读到的卷（读取路径 {metrics.diskPath || "未知"}）按配额报告：可用与总量相同、未扣减已用量，这不是主目录所在卷的实际总量/已用（df 口径），所以这里不显示已用百分比，只报该卷配额与工作区占用作参照。
                  </p>
                </>
              ) : (
                <p className="tnum mt-2 text-sm leading-6 text-[var(--dim)]">
                  {derived.diskAvail != null
                    ? `可用 ${formatBytes(derived.diskAvail)}${metrics.diskTotalBytes != null ? ` / 总量 ${formatBytes(metrics.diskTotalBytes)}` : ""}（读取路径 ${metrics.diskPath || "未知"}），但读不到可信的已用量，不以 0% 代替。`
                    : "读不到磁盘指标。"}
                </p>
              )}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-[var(--border)] pt-3.5 sm:grid-cols-4">
            <ServerStat
              icon={Cpu} label="CPU 负载（1 分钟）"
              value={metrics.load1.toFixed(2)}
              sub={`${metrics.cpuCores} 核 · 5/15 分钟负载 ${metrics.load5.toFixed(2)} / ${metrics.load15.toFixed(2)}（负载非利用率）`}
            />
            <ServerStat icon={Timer} label="运行时长" value={formatUptime(metrics.uptimeSeconds)} />
            <ServerStat
              icon={HardDrive}
              label={
                eff?.workspaceFromSnapshot
                  ? "工作区占用（快照实测）"
                  : workspaceIsSubset(metrics)
                    ? "工作区占用（可读部分）"
                    : "工作区占用"
              }
              value={
                metrics.workspaceBytes != null
                  ? formatBytes(metrics.workspaceBytes)
                  : "读不到"
              }
              sub={
                metrics.workspaceFileCount != null
                  ? `${metrics.workspaceFileCount.toLocaleString("zh-CN")} 个文件 · 表观大小${metrics.workspaceTruncated ? "（部分统计）" : ""}${eff?.workspaceFromSnapshot ? " · 整个工作区，随全景快照更新" : metrics.workspaceUnreadableDirs > 0 ? ` · 另有 ${metrics.workspaceUnreadableDirs} 个目录面板进程无权读取，未计入` : workspaceIsSubset(metrics) ? " · 面板进程仅能看到空间目录等子集，整个工作区以刷新全景后的快照实测为准" : ""}`
                  : undefined
              }
            />
            <ServerStat
              icon={LayoutGrid} label="空间（磁盘上）"
              value={
                metrics.spacesCount != null ? `${metrics.spacesCount} 个` : "读不到"
              }
              sub={
                metrics.spacesBytes != null
                  ? `ts-spaces 目录共占 ${formatBytes(metrics.spacesBytes)}（与工作区分别统计）`
                  : undefined
              }
            />
            <ServerStat
              icon={Sparkles} label="自定义技能"
              value={
                metrics.customSkillsCount != null
                  ? `${metrics.customSkillsCount} 个`
                  : "读不到"
              }
            />
            <ServerStat
              icon={Plug} label="自定义连接器"
              value={
                metrics.customConnectorsCount != null
                  ? `${metrics.customConnectorsCount} 个`
                  : "读不到"
              }
            />
            <ServerStat
              icon={Database} label="交换区"
              value={
                metrics.swapTotalBytes > 0
                  ? `${formatBytes(derived.swapUsed)} / ${formatBytes(metrics.swapTotalBytes)}`
                  : "未启用"
              }
              sub={
                metrics.swapTotalBytes > 0
                  ? `已用 ${((derived.swapUsed / metrics.swapTotalBytes) * 100).toFixed(0)}%`
                  : undefined
              }
            />
            <ServerStat
              icon={MemoryStick} label="面板进程内存"
              value={formatBytes(metrics.processRssBytes)}
              sub="本面板服务进程占用"
            />
          </div>

          <div className="mt-4 flex flex-wrap gap-2 border-t border-[var(--border)] pt-4">
            {[
              { icon: Server, text: `主机 ${metrics.hostname}` },
              {
                icon: Workflow,
                text: `系统 ${metrics.platform}（${metrics.arch}）`,
              },
              ...(metrics.cpuModel
                ? [
                    {
                      icon: Cpu,
                      text: `${metrics.cpuModel} · ${metrics.cpuCores} 核`,
                    },
                  ]
                : []),
              {
                icon: Timer,
                text: `已运行 ${formatUptime(metrics.uptimeSeconds)}`,
              },
            ].map((chip) => (
              <span
                key={chip.text}
                className="inline-flex items-center gap-1.5 bg-grad-mist rounded-full px-3 py-1.5 text-xs text-[var(--dim)]"
              >
                <chip.icon size={13} aria-hidden className="text-[var(--accent)]" />
                {chip.text}
              </span>
            ))}
          </div>
          <p className="mt-3 flex items-start gap-1.5 text-xs leading-5 text-[var(--dim)]">
            <Cpu size={14} aria-hidden className="mt-0.5 shrink-0" />
            内存按「有效内存 − 可用」计算（有效内存 = 名义总量 − Balloon 预留），可用内存包含可回收缓存，比单纯空闲更能反映真实压力；磁盘已用按 df 口径（总量 − 空闲）计算并标注读取路径，面板进程实时读到的配额卷不冒充主目录卷，改用全景快照时 df 实测的主目录卷数据（标「快照实测」，随刷新全景更新）；工作区占用为表观大小（文件大小之和，非 du 磁盘块占用），快照实测为整个工作区，实时统计只覆盖面板进程可读部分并会标注。
          </p>
        </>
      )}
    </section>
  );
}

/* ---------- Item cards with quick actions ---------- */

function quickActionClass(danger = false): string {
  return `press inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
    danger
      ? "border-red-200 text-red-700 hover:border-red-400"
      : "border-[var(--border)] text-[var(--dim)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
  }`;
}

function ItemList({
  items,
  actions,
}: {
  items: Item[];
  actions: ItemActions;
}) {
  return (
    <ul className="mt-2.5 grid grid-cols-1 gap-2 lg:grid-cols-2">
      {items.map((i) => {
        const Icon = CATEGORY_ICON[i.category];
        const color = CATEGORY_COLORS[i.category];
        const panelAuto = isPanelAutomation(i);
        const manageable = MANAGEABLE.includes(i.category) || panelAuto;
        const autoKind =
          i.category === "automation" ? automationKind(i) : null;
        const readonlyAuto = autoKind === "builtin" || autoKind === "system";
        const switchableAuto = autoKind === "panel" || autoKind === "user";
        const done = /完成/.test(i.status);
        return (
          <li
            key={i.itemKey}
            className="tile tile-interactive relative overflow-hidden"
          >
            <span
              aria-hidden
              className="absolute inset-y-0 left-0 w-1"
              style={{
                backgroundImage: `linear-gradient(180deg, ${color}, color-mix(in srgb, ${color} 55%, white))`,
              }}
            />
            <button
              type="button"
              onClick={() => actions.onSelect(i)}
              aria-label={`查看${CATEGORY_LABEL[i.category]}：${i.title}`}
              className="flex w-full items-center gap-3 py-2.5 pl-4 pr-11 text-left"
            >
              <span
                aria-hidden
                className="flex h-9 w-9 flex-none items-center justify-center rounded-xl text-white shadow-[0_6px_12px_-6px_rgb(15_94_143/0.8)]"
                style={{
                  backgroundImage: `linear-gradient(135deg, ${color}, color-mix(in srgb, ${color} 58%, #22a7c9))`,
                }}
              >
                <Icon size={17} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 break-words font-medium text-[var(--ink)]">
                    {i.title}
                  </span>
                  {i.status && (
                    <span
                      className={`flex-none rounded-full border px-2 py-0.5 text-[11px] ${statusTone(i.status)}`}
                    >
                      {i.status}
                    </span>
                  )}
                </span>
                {displaySubtitle(i) && (
                  <span className="mt-0.5 line-clamp-2 block break-words text-sm leading-5 text-[var(--dim)]">
                    {displaySubtitle(i)}
                  </span>
                )}
                {i.progress != null && (
                  <span className="mt-1.5 flex items-center gap-2">
                    <span className="min-w-0 flex-1">
                      <UsageBar
                        label={`进度 ${i.progress}%`}
                        percent={i.progress}
                        color={color}
                      />
                    </span>
                    <span className="tnum flex-none text-[11px] font-semibold text-[var(--dim)]">
                      {i.progress}%
                    </span>
                  </span>
                )}
                <span className="mt-0.5 block break-words text-xs leading-5 text-[var(--dim)]">
                  {[
                    CATEGORY_LABEL[i.category],
                    i.origin === "manual" && !panelAuto ? "手动添加" : "",
                    i.dateLabel,
                    i.updatedLabel,
                    i.source === "手动添加" ? "" : i.source,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => actions.onPin(i.itemKey)}
              aria-label={i.pinned ? `取消置顶 ${i.title}` : `置顶 ${i.title}`}
              aria-pressed={i.pinned}
              className={`press absolute right-1.5 top-2.5 flex h-8 min-h-0 w-8 items-center justify-center rounded-full transition-colors before:absolute before:-inset-2 before:content-[''] ${
                i.pinned
                  ? "bg-[var(--azure-soft)] text-[var(--azure-deep)]"
                  : "text-[var(--dim)] hover:bg-[var(--mist-soft)] hover:text-[var(--accent)]"
              }`}
            >
              {i.pinned ? <Pin size={15} aria-hidden /> : <PinOff size={15} aria-hidden />}
            </button>
            {(manageable || switchableAuto || readonlyAuto) && (
              <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border)] px-4 py-2">
                {(switchableAuto || readonlyAuto) &&
                  (() => {
                    const sw = automationSwitchState(i);
                    return (
                      <span className="mr-auto flex flex-wrap items-center gap-2">
                        <AutomationSwitch
                          checked={sw.checked}
                          disabled={readonlyAuto || sw.syncing}
                          label={
                            readonlyAuto
                              ? `「${i.title}」由系统托管，只读，当前${i.status || "未知状态"}`
                              : sw.checked
                                ? `停用自动化「${i.title}」`
                                : `启用自动化「${i.title}」`
                          }
                          onToggle={() => actions.onToggleAutomation(i)}
                        />
                        <span className="text-xs font-medium text-[var(--dim)]">
                          {i.status}
                        </span>
                        {readonlyAuto ? (
                          <span className="inline-flex items-center gap-1 text-xs text-[var(--dim)]">
                            <Lock size={12} aria-hidden />
                            系统托管 · 只读
                          </span>
                        ) : sw.syncing ? (
                          <span className="text-xs text-[var(--amber)]">
                            Muse 落实后自动更新
                          </span>
                        ) : autoKind === "user" ? (
                          <span className="hidden text-xs text-[var(--dim)] min-[560px]:inline">
                            拨动后由 Muse 落实并确认
                          </span>
                        ) : null}
                      </span>
                    );
                  })()}
                {["project", "goal", "task"].includes(i.category) && (
                  <button
                    type="button"
                    onClick={() => actions.onToggleDone(i)}
                    aria-label={
                      done
                        ? `把「${i.title}」恢复为进行中`
                        : `把「${i.title}」标记完成`
                    }
                    className={quickActionClass()}
                  >
                    {done ? (
                      <RotateCcw size={13} aria-hidden />
                    ) : (
                      <Check size={13} aria-hidden />
                    )}
                    {done ? "恢复进行中" : "标记完成"}
                  </button>
                )}
                {manageable && (
                  <>
                    <button
                      type="button"
                      onClick={() => actions.onEdit(i)}
                      aria-label={`编辑「${i.title}」`}
                      className={quickActionClass()}
                    >
                      <Pencil size={13} aria-hidden />
                      编辑
                    </button>
                    <button
                      type="button"
                      onClick={() => actions.onDelete(i)}
                      aria-label={`删除「${i.title}」`}
                      className={quickActionClass(true)}
                    >
                      <Trash2 size={13} aria-hidden />
                      删除
                    </button>
                  </>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Long lists （能力目录） render in pages so hundreds of cards stay smooth. */
function PagedItemList({
  items,
  actions,
  pageSize,
}: {
  items: Item[];
  actions: ItemActions;
  pageSize: number;
}) {
  const [shown, setShown] = useState(pageSize);
  const visibleItems = items.slice(0, shown);
  const remaining = items.length - visibleItems.length;
  return (
    <>
      <ItemList items={visibleItems} actions={actions} />
      {remaining > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShown((s) => s + pageSize)}
            aria-label={`显示更多条目，还有 ${remaining} 条`}
            className="press inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium text-[var(--accent)] transition-colors hover:border-[var(--accent)]"
          >
            <ChevronDown size={15} aria-hidden />
            显示更多（还有 <span className="tnum">{remaining}</span> 条）
          </button>
          <button
            type="button"
            onClick={() => setShown(items.length)}
            aria-label="显示全部条目"
            className="press rounded-full px-3 py-2 text-sm text-[var(--dim)] transition-colors hover:text-[var(--accent)]"
          >
            全部显示
          </button>
          <span className="tnum text-xs text-[var(--dim)]">
            已显示 {visibleItems.length} / {items.length}
          </span>
        </div>
      )}
    </>
  );
}

/* ---------- Automation tab ---------- */

function AutomationSection({
  items,
  statusFilter,
  onCreate,
  actions,
}: {
  items: Item[];
  statusFilter: string;
  onCreate: () => void;
  actions: ItemActions;
}) {
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const [feedExpanded, setFeedExpanded] = useState(false);
  const mine = items.filter(
    (i) => automationKind(i) === "panel" || automationKind(i) === "user",
  );
  const builtin = items.filter((i) => automationKind(i) === "builtin");
  const system = items.filter((i) => automationKind(i) === "system");
  const summary = items.find((i) => isSummary(i));
  // feed-pulse-00..23 is one hourly Feed job split into 24 system tasks;
  // show it as one expandable group instead of 24 near-identical cards.
  const feedPulse = system.filter(isFeedPulse);
  const otherSystem = system.filter((i) => !isFeedPulse(i));
  const feedOn = feedPulse.filter((i) => i.status === "已启用").length;

  return (
    <div className="pt-5">
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <p className="min-w-0 flex-1 text-sm leading-6 text-[var(--dim)]">
          我的自动化 <span className="tnum font-semibold text-[var(--ink)]">{mine.length}</span>
          {" · "}内置 <span className="tnum">{builtin.length}</span>
          {" · "}系统 <span className="tnum">{system.length}</span>
          （共 <span className="tnum">{mine.length + builtin.length + system.length}</span> 个）。
          我的自动化拨动开关即可启停，Muse 落实到真实定时任务并确认后生效；内置与系统任务由系统托管、只读。
        </p>
        <button
          type="button"
          onClick={onCreate}
          className="press bg-grad-azure inline-flex flex-none items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium text-white shadow-[0_6px_16px_-6px_rgb(20_121_184/0.7)]"
        >
          <Plus size={15} aria-hidden />
          新建自动化
        </button>
      </div>

      {statusFilter && items.length === 0 && (
        <div className="tile p-5">
          <p className="text-sm text-[var(--dim)]">
            没有状态为「{statusFilter}」的自动化。
          </p>
        </div>
      )}

      <section className="mb-5">
        <SectionHeading title="我的自动化" count={mine.length} />
        {mine.length === 0 ? (
          <EmptyState
            hint="还没有你的自动化。点「新建自动化」，填名称、执行内容和频率即可；保存后先标为「待生效」，Muse 落实为真实定时任务并确认后变为已启用。"
            actionLabel="新建自动化"
            onAction={onCreate}
          />
        ) : (
          <PagedItemList
            key={`mine-${statusFilter}`}
            items={mine}
            actions={actions}
            pageSize={60}
          />
        )}
      </section>

      {builtin.length > 0 && (
        <section className="mb-5">
          <SectionHeading title="内置自动化（非用户创建）" count={builtin.length} />
          <p className="mt-2 flex items-center gap-1.5 text-sm leading-6 text-[var(--dim)]">
            <Lock size={13} aria-hidden className="flex-none" />
            心跳检查、功能导览等 Muse 内置任务，系统托管、只读，不能在这里启停。
          </p>
          <PagedItemList
            key={`builtin-${statusFilter}`}
            items={builtin}
            actions={actions}
            pageSize={60}
          />
        </section>
      )}

      {(system.length > 0 || summary) && (
        <section className="mb-5">
          <SectionHeading title="系统自动化" count={system.length} />
          <p className="mt-2 flex items-center gap-1.5 text-sm leading-6 text-[var(--dim)]">
            <Lock size={13} aria-hidden className="flex-none" />
            系统托管、只读，不能在这里启停。
            {feedPulse.length > 0 &&
              `其中 ${feedPulse.length} 个是 Feed 每小时更新（每小时一个任务），已合并为一组。`}
          </p>
          {feedPulse.length > 0 && (
            <div className="tile mt-2.5 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  aria-hidden
                  className="flex h-9 w-9 flex-none items-center justify-center rounded-xl text-white shadow-[0_6px_12px_-6px_rgb(15_94_143/0.8)]"
                  style={{
                    backgroundImage: `linear-gradient(135deg, ${CATEGORY_COLORS.automation}, color-mix(in srgb, ${CATEGORY_COLORS.automation} 58%, #22a7c9))`,
                  }}
                >
                  <AlarmClock size={17} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-[var(--ink)]">
                    Feed 每小时更新（<span className="tnum">{feedPulse.length}</span> 个）
                  </span>
                  <span className="mt-0.5 block text-sm text-[var(--dim)]">
                    feed-pulse 每小时一个系统任务
                    {feedOn > 0 && (
                      <>
                        {" · "}
                        <span className="tnum">{feedOn}</span> 个已启用
                      </>
                    )}
                  </span>
                </span>
                <span className="inline-flex flex-none items-center gap-1 text-xs text-[var(--dim)]">
                  <Lock size={12} aria-hidden />
                  系统托管 · 只读
                </span>
                <button
                  type="button"
                  onClick={() => setFeedExpanded((v) => !v)}
                  aria-expanded={feedExpanded}
                  aria-label={
                    feedExpanded
                      ? "收起 Feed 每小时更新明细"
                      : `展开 Feed 每小时更新明细，共 ${feedPulse.length} 个`
                  }
                  className="press inline-flex flex-none items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-[13px] font-medium text-[var(--accent)] transition-colors hover:border-[var(--accent)]"
                >
                  {feedExpanded ? "收起明细" : "展开明细"}
                  <ChevronDown
                    size={14}
                    aria-hidden
                    className={`transition-transform ${feedExpanded ? "rotate-180" : ""}`}
                  />
                </button>
              </div>
              {feedExpanded && (
                <PagedItemList
                  key={`feed-${statusFilter}`}
                  items={feedPulse}
                  actions={actions}
                  pageSize={60}
                />
              )}
            </div>
          )}
          {otherSystem.length > 0 && (
            <PagedItemList
              key={`system-${statusFilter}`}
              items={otherSystem}
              actions={actions}
              pageSize={60}
            />
          )}
          {system.length === 0 && summary && (
            <div className="tile mt-2.5 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-[var(--ink)]">{summary.title}</span>
                {summary.status && (
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[11px] ${statusTone(summary.status)}`}
                  >
                    {summary.status}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setSummaryExpanded((v) => !v)}
                  aria-expanded={summaryExpanded}
                  aria-label={summaryExpanded ? "收起系统自动化汇总明细" : "展开系统自动化汇总明细"}
                  className="press ml-auto inline-flex items-center gap-1 rounded-full border border-[var(--border)] px-3 py-1 text-[13px] font-medium text-[var(--accent)] transition-colors hover:border-[var(--accent)]"
                >
                  {summaryExpanded ? "收起明细" : "展开明细"}
                  <ChevronDown
                    size={14}
                    aria-hidden
                    className={`transition-transform ${summaryExpanded ? "rotate-180" : ""}`}
                  />
                </button>
              </div>
              {displaySubtitle(summary) && (
                <p className="mt-1.5 text-sm leading-6 text-[var(--dim)]">
                  {displaySubtitle(summary)}
                </p>
              )}
              {summaryExpanded && (
                <>
                  {summary.detail && (
                    <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[var(--dim)]">
                      {summary.detail}
                    </p>
                  )}
                  <p className="mt-2 text-xs leading-5 text-[var(--dim)]">
                    这是旧快照的汇总条目；点上方「刷新全景」后，系统任务会逐个列出在这里。
                  </p>
                </>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

/* ---------- Detail sheet & delete dialog ---------- */

function DetailSheet({
  item,
  automation,
  onClose,
  actions,
}: {
  item: Item;
  automation: Automation | undefined;
  onClose: () => void;
  actions: ItemActions;
}) {
  useEscapeClose(onClose);
  const Icon = CATEGORY_ICON[item.category];
  const panelAuto = isPanelAutomation(item);
  const manageable = MANAGEABLE.includes(item.category) || panelAuto;
  const autoKind = item.category === "automation" ? automationKind(item) : null;
  const readonlyAuto = autoKind === "builtin" || autoKind === "system";
  const switchableAuto = autoKind === "panel" || autoKind === "user";
  const done = /完成/.test(item.status);
  const nextRun = automation
    ? automation.nextRunLabel || nextRunEstimate(automation)
    : "";
  const note =
    item.category === "memory"
      ? "这是记忆的面板条目：编辑只改面板展示；删除时可选择仅从面板移除，或同时请 Muse 删除真实记忆。"
      : item.category === "skill" || item.category === "connector"
        ? "目录条目实时读取；连接器是否已连接以全景盘点验证为准。置顶后会出现在总览「需要关注」。"
        : item.category === "space"
          ? "空间详情实时读取磁盘（类型、创建时间、最近更新、占用与数据量）。"
          : panelAuto
            ? "面板创建的自动化：待生效/同步中表示 Muse 还在落实真实定时任务，确认后状态自动更新。"
            : readonlyAuto
              ? "这是系统托管的自动化，只读：开关不能在这里拨动，状态随全景刷新更新。"
              : autoKind === "user"
                ? "这是你的自动化：拨动开关后 Muse 会启停真实定时任务并回写确认，同步中状态会自动更新。"
                : item.origin === "agent"
              ? "这条由自动盘点生成，内容随「刷新全景」更新；面板侧编辑与移除会保留，不改真实数据。"
              : "手动添加的条目不会被刷新覆盖，可以随时编辑或删除。";
  return (
    <div
      className="fixed inset-0 z-50 flex items-end bg-black/45 backdrop-blur-[2px] sm:items-center sm:justify-center"
      role="dialog"
      aria-modal="true"
      aria-label={`${CATEGORY_LABEL[item.category]}详情：${item.title}`}
      onClick={onClose}
    >
      <div
        className="sheet-glass max-h-[92dvh] w-full overflow-y-auto overscroll-contain rounded-t-[26px] p-4 pb-safe sm:max-h-[88vh] sm:max-w-lg sm:rounded-[26px] sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <p className="flex items-center gap-2.5 text-sm text-[var(--dim)]">
            <span
              aria-hidden
              className="flex h-12 w-12 flex-none items-center justify-center rounded-2xl text-white shadow-[0_10px_18px_-8px_rgb(15_94_143/0.8)]"
              style={{
                backgroundImage: `linear-gradient(135deg, ${CATEGORY_COLORS[item.category]}, color-mix(in srgb, ${CATEGORY_COLORS[item.category]} 55%, #22a7c9))`,
              }}
            >
              <Icon size={22} />
            </span>
            <span>
              <span className="block font-medium text-[var(--ink)]">
                {CATEGORY_LABEL[item.category]}
              </span>
              {item.status && (
                <span
                  className={`mt-1 inline-block rounded-full border px-2 py-0.5 text-xs ${statusTone(item.status)}`}
                >
                  {item.status}
                </span>
              )}
            </span>
          </p>
          <button type="button" onClick={onClose} aria-label="关闭详情" className="press text-[var(--dim)]">
            <X size={20} aria-hidden />
          </button>
        </div>
        <h2 className="font-display mt-4 text-2xl leading-snug text-balance text-[var(--ink)]">{item.title}</h2>
        {displaySubtitle(item) && (
          <p className="mt-2 text-base leading-7">{displaySubtitle(item)}</p>
        )}
        {item.progress != null && (
          <div className="mt-3 flex items-center gap-2.5">
            <span className="min-w-0 flex-1">
              <UsageBar
                label={`进度 ${item.progress}%`}
                percent={item.progress}
                color={CATEGORY_COLORS[item.category]}
              />
            </span>
            <span className="tnum flex-none text-sm font-semibold text-[var(--ink)]">
              {item.progress}%
            </span>
          </div>
        )}
        {automation && (
          <div className="bg-grad-mist mt-4 space-y-1.5 rounded-2xl p-3.5 text-sm leading-6">
            <p className="flex items-center gap-2">
              <Clock size={15} aria-hidden className="flex-none text-[var(--accent)]" />
              节奏：{scheduleLabel(automation)}
              {automation.enabled ? "" : "（停用）"}
            </p>
            {nextRun && automation.enabled && (
              <p className="flex items-center gap-2">
                <CalendarDays size={15} aria-hidden className="flex-none text-[var(--accent)]" />
                {automation.nextRunLabel ? "下次运行" : "预计下次运行（面板估算）"}：
                {nextRun}
              </p>
            )}
            <p className="whitespace-pre-wrap">执行内容：{automation.instruction}</p>
            {automation.syncMessage && (
              <p className="text-[var(--dim)]">同步说明：{automation.syncMessage}</p>
            )}
          </div>
        )}
        {item.detail && !automation && (
          <p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-[var(--dim)]">{item.detail}</p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          {[
            item.source && `来源 · ${item.source}`,
            item.dateLabel && `日期 · ${item.dateLabel}`,
            item.updatedLabel && `时间 · ${item.updatedLabel}`,
            panelAuto
              ? "面板创建"
              : item.origin === "manual"
                ? "手动添加"
                : "自动盘点/实时读取",
          ]
            .filter(Boolean)
            .map((chip) => (
              <span
                key={chip as string}
                className="bg-grad-mist rounded-full px-3 py-1.5 text-xs text-[var(--dim)]"
              >
                {chip}
              </span>
            ))}
        </div>
        {item.link && (
          <a
            href={item.link}
            target="_blank"
            rel="noreferrer"
            className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-[var(--accent)]"
          >
            打开链接 <ExternalLink size={14} aria-hidden />
          </a>
        )}
        <div className="mt-6 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => actions.onPin(item.itemKey)}
            className="press inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-4 py-2 text-sm transition-colors hover:border-[var(--accent)]"
          >
            {item.pinned ? <PinOff size={14} aria-hidden /> : <Pin size={14} aria-hidden />}
            {item.pinned ? "取消置顶" : "置顶"}
          </button>
          {["project", "goal", "task"].includes(item.category) && (
            <button
              type="button"
              onClick={() => actions.onToggleDone(item)}
              className="press inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-4 py-2 text-sm transition-colors hover:border-[var(--accent)]"
            >
              {done ? <RotateCcw size={14} aria-hidden /> : <Check size={14} aria-hidden />}
              {done ? "恢复进行中" : "标记完成"}
            </button>
          )}
          {(switchableAuto || readonlyAuto) &&
            (() => {
              const sw = automationSwitchState(item);
              return (
                <span className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] py-1.5 pl-2 pr-3.5 text-sm">
                  <AutomationSwitch
                    checked={sw.checked}
                    disabled={readonlyAuto || sw.syncing}
                    label={
                      readonlyAuto
                        ? `「${item.title}」由系统托管，只读，当前${item.status || "未知状态"}`
                        : sw.checked
                          ? `停用自动化「${item.title}」`
                          : `启用自动化「${item.title}」`
                    }
                    onToggle={() => actions.onToggleAutomation(item)}
                  />
                  <span className="font-medium text-[var(--dim)]">
                    {item.status}
                  </span>
                  {readonlyAuto && (
                    <span className="inline-flex items-center gap-1 text-xs text-[var(--dim)]">
                      <Lock size={12} aria-hidden />
                      系统托管 · 只读
                    </span>
                  )}
                </span>
              );
            })()}
          {manageable && (
            <>
              <button
                type="button"
                onClick={() => actions.onEdit(item)}
                className="press inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-4 py-2 text-sm transition-colors hover:border-[var(--accent)]"
              >
                <Pencil size={14} aria-hidden />
                编辑
              </button>
              <button
                type="button"
                onClick={() => actions.onDelete(item)}
                className="press inline-flex items-center gap-1.5 rounded-full border border-red-300 px-4 py-2 text-sm text-red-700 transition-colors hover:border-red-500"
              >
                <Trash2 size={14} aria-hidden />
                删除
              </button>
            </>
          )}
        </div>
        <p className="mt-4 text-xs leading-5 text-[var(--dim)]">{note}</p>
      </div>
    </div>
  );
}

function DeleteDialog({
  item,
  automation,
  pending,
  onClose,
  onDeleteManual,
  onHideOnly,
  onForget,
  onDeleteAutomation,
}: {
  item: Item;
  automation: Automation | undefined;
  pending: boolean;
  onClose: () => void;
  onDeleteManual: () => void;
  onHideOnly: () => void;
  onForget: (alsoRealMemory: boolean) => void;
  onDeleteAutomation: (panelOnly: boolean) => void;
}) {
  useEscapeClose(onClose);
  const panelAuto = isPanelAutomation(item);
  const isMemory = item.category === "memory" && item.origin === "agent";
  const isManual = item.origin === "manual" && !panelAuto && item.id > 0;

  const body = panelAuto
    ? automation?.cronId
      ? "这个自动化已落实为真实定时任务。默认会请 Muse 删除真实任务并确认后才移除这条记录；也可以只删面板记录、保留真实任务继续运行。"
      : "这个自动化还没落实为真实定时任务（待生效/同步失败），删除只会移除面板记录。"
    : isMemory
      ? "这条是真实记忆在面板里的摘要。请选择删除范围：「仅从面板移除」不会动真实记忆，刷新后也不会再出现，可在「全部」页恢复；「同时删除真实记忆」会请 Muse 在后台从长期记忆中删掉对应内容，不可恢复，完成后会在对话里告诉你。"
      : isManual
        ? "这是你手动添加的条目，删除后不可恢复。"
        : "这条由自动盘点生成。删除只会把它从面板移除（刷新后不再出现，可在「全部」页恢复），不会删除真实数据。";

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end bg-black/50 backdrop-blur-[2px] sm:items-center sm:justify-center"
      role="alertdialog"
      aria-modal="true"
      aria-label={`删除确认：${item.title}`}
      onClick={onClose}
    >
      <div
        className="sheet-glass max-h-[92dvh] w-full overflow-y-auto overscroll-contain rounded-t-[26px] p-4 pb-safe sm:max-h-[88vh] sm:max-w-md sm:rounded-[26px] sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="font-display flex items-start gap-2 text-xl leading-snug text-[var(--ink)]">
          <Trash2 size={19} aria-hidden className="text-red-700" />
          删除「{item.title}」？
        </h2>
        <p className="mt-3 text-sm leading-7 text-[var(--dim)]">{body}</p>
        <div className="mt-5 flex flex-col gap-2">
          {isMemory && (
            <>
              <button
                type="button"
                disabled={pending}
                onClick={() => onForget(false)}
                className="press rounded-full border border-[var(--border)] px-4 py-2.5 text-sm font-medium transition-colors hover:border-[var(--accent)] disabled:opacity-50"
              >
                仅从面板移除（保留真实记忆）
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => onForget(true)}
                className="press rounded-full bg-red-700 px-4 py-2.5 text-sm font-medium text-white shadow-sm disabled:opacity-50"
              >
                同时删除真实记忆（不可恢复）
              </button>
            </>
          )}
          {panelAuto && (
            <>
              {automation?.cronId ? (
                <>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => onDeleteAutomation(false)}
                    className="press rounded-full bg-red-700 px-4 py-2.5 text-sm font-medium text-white shadow-sm disabled:opacity-50"
                  >
                    删除真实任务并移除记录
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => onDeleteAutomation(true)}
                    className="press rounded-full border border-[var(--border)] px-4 py-2.5 text-sm font-medium transition-colors hover:border-[var(--accent)] disabled:opacity-50"
                  >
                    仅删面板记录（保留真实任务）
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => onDeleteAutomation(true)}
                  className="press rounded-full bg-red-700 px-4 py-2.5 text-sm font-medium text-white shadow-sm disabled:opacity-50"
                >
                  确认删除面板记录
                </button>
              )}
            </>
          )}
          {isManual && (
            <button
              type="button"
              disabled={pending}
              onClick={onDeleteManual}
              className="press rounded-full bg-red-700 px-4 py-2.5 text-sm font-medium text-white shadow-sm disabled:opacity-50"
            >
              确认删除
            </button>
          )}
          {!isMemory && !panelAuto && !isManual && (
            <button
              type="button"
              disabled={pending}
              onClick={onHideOnly}
              className="press rounded-full bg-red-700 px-4 py-2.5 text-sm font-medium text-white shadow-sm disabled:opacity-50"
            >
              从面板移除
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="press rounded-full px-4 py-2.5 text-sm text-[var(--dim)] transition-colors hover:text-[var(--ink)]"
          >
            取消
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------- Item form (add / manual edit / panel-side edit) ---------- */

const inputClass =
  "w-full rounded-xl border border-[var(--border)] bg-[var(--mist-soft)] px-3 py-2 text-base outline-none transition-colors focus:border-[var(--accent)]";

function ItemForm({
  formState,
  onClose,
  onSaved,
}: {
  formState: NonNullable<FormState>;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  useEscapeClose(onClose);
  const editing = formState.mode === "add" ? null : formState.item;
  const [category, setCategory] = useState<Category>(
    formState.mode === "add" ? formState.presetCategory : formState.item.category,
  );
  const [title, setTitle] = useState(editing?.title ?? "");
  const [subtitle, setSubtitle] = useState(editing?.subtitle ?? "");
  const [detail, setDetail] = useState(editing?.detail ?? "");
  const [status, setStatus] = useState(editing?.status ?? "进行中");
  const [hasProgress, setHasProgress] = useState(editing?.progress != null);
  const [progress, setProgress] = useState(editing?.progress ?? 0);
  const [dateLabel, setDateLabel] = useState(editing?.dateLabel ?? "");
  const [titleError, setTitleError] = useState("");
  const showProgress = ["project", "goal", "task"].includes(category);

  const save = useMutation({
    mutationFn: async () => {
      const fields = {
        category,
        title,
        subtitle,
        detail,
        status,
        progress: showProgress && hasProgress ? progress : null,
        dateLabel: showProgress ? dateLabel : "",
      };
      if (formState.mode === "add") return await api.addItem(fields);
      if (formState.mode === "edit")
        return await api.updateItem({ id: formState.item.id, ...fields });
      return await api.overrideItem({
        itemKey: formState.item.itemKey,
        title,
        subtitle,
        detail,
        status,
        progress: fields.progress,
        dateLabel: fields.dateLabel,
      });
    },
    onSuccess: () =>
      onSaved(
        formState.mode === "add"
          ? "已添加到面板。"
          : formState.mode === "override"
            ? "已保存面板展示（真实数据未改，刷新后保留）。"
            : "已保存修改。",
      ),
    onError: () => setTitleError("保存失败，请检查内容后重试。"),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setTitleError("请填写标题。");
      return;
    }
    setTitleError("");
    save.mutate();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end bg-black/45 backdrop-blur-[2px] sm:items-center sm:justify-center"
      role="dialog"
      aria-modal="true"
      aria-label={
        formState.mode === "add"
          ? `添加${CATEGORY_LABEL[category]}`
          : `编辑${CATEGORY_LABEL[category]}`
      }
      onClick={onClose}
    >
      <form
        className="sheet-glass max-h-[92dvh] w-full overflow-y-auto overscroll-contain rounded-t-[26px] p-4 pb-safe sm:max-h-[88vh] sm:max-w-lg sm:rounded-[26px] sm:p-6"
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
      >
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl text-[var(--ink)]">
            {formState.mode === "add"
              ? `添加${CATEGORY_LABEL[category]}`
              : formState.mode === "override"
                ? `编辑面板展示 · ${CATEGORY_LABEL[category]}`
                : `编辑${CATEGORY_LABEL[category]}`}
          </h2>
          <button type="button" onClick={onClose} aria-label="关闭表单" className="press text-[var(--dim)]">
            <X size={20} aria-hidden />
          </button>
        </div>

        <fieldset className="mt-4" disabled={formState.mode === "override"}>
          <legend className="text-sm font-medium">类型</legend>
          <div className="mt-2 grid grid-cols-3 gap-2 min-[480px]:grid-cols-5">
            {CATEGORY_ORDER.filter((c) => c !== "activity" && c !== "reference").map(
              (c) => {
                const Icon = CATEGORY_ICON[c];
                const active = category === c;
                return (
                  <label
                    key={c}
                    className={`flex cursor-pointer flex-col items-center gap-1.5 rounded-2xl border px-1 py-2.5 text-center transition-all focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--accent)] ${
                      active
                        ? "border-transparent text-white shadow-[0_8px_16px_-8px_rgb(15_94_143/0.8)]"
                        : "bg-grad-mist border-[var(--border)] text-[var(--dim)] hover:border-[var(--azure)]"
                    }`}
                    style={
                      active
                        ? {
                            backgroundImage: `linear-gradient(135deg, ${CATEGORY_COLORS[c]}, color-mix(in srgb, ${CATEGORY_COLORS[c]} 55%, #22a7c9))`,
                          }
                        : undefined
                    }
                  >
                    <input
                      type="radio"
                      name="item-category"
                      value={c}
                      checked={active}
                      onChange={() => setCategory(c)}
                      className="sr-only"
                      aria-label={`类型：${CATEGORY_LABEL[c]}`}
                    />
                    <Icon
                      size={19}
                      aria-hidden
                      style={active ? undefined : { color: CATEGORY_COLORS[c] }}
                    />
                    <span className="text-xs font-medium">{CATEGORY_LABEL[c]}</span>
                  </label>
                );
              },
            )}
          </div>
        </fieldset>

        <label className="mt-4 block text-sm font-medium" htmlFor="item-title">
          标题
        </label>
        <input
          id="item-title"
          {...FIELDS.addItem.title}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="例如：装修预算项目"
          className={inputClass}
        />
        {titleError && (
          <p role="alert" className="mt-1 text-sm text-red-700">
            {titleError}
          </p>
        )}

        <label className="mt-4 block text-sm font-medium" htmlFor="item-subtitle">
          一句话概括
        </label>
        <input
          id="item-subtitle"
          {...FIELDS.addItem.subtitle}
          value={subtitle}
          onChange={(e) => setSubtitle(e.target.value)}
          placeholder="现在到哪一步了"
          className={inputClass}
        />

        <label className="mt-4 block text-sm font-medium" htmlFor="item-status">
          状态
        </label>
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="常用状态">
          {["进行中", "已完成", "已启用", "已停用", "暂停"].map((preset) => (
            <button
              key={preset}
              type="button"
              aria-pressed={status === preset}
              onClick={() => setStatus(preset)}
              className={chipClass(status === preset)}
            >
              {preset}
            </button>
          ))}
        </div>
        <input
          id="item-status"
          {...FIELDS.addItem.status}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          placeholder="或输入自定义状态"
          className={`${inputClass} mt-2`}
        />

        {showProgress && (
          <>
            <div className="mt-4 flex items-center justify-between">
              <label className="text-sm font-medium" htmlFor="item-progress">
                进度
              </label>
              <label className="flex items-center gap-1.5 text-sm text-[var(--dim)]">
                <input
                  type="checkbox"
                  checked={hasProgress}
                  onChange={(e) => setHasProgress(e.target.checked)}
                  aria-label="记录进度"
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                记录进度
              </label>
            </div>
            {hasProgress && (
              <div className="mt-2 flex items-center gap-3">
                <input
                  id="item-progress"
                  {...FIELDS.addItem.progress}
                  type="range"
                  value={progress}
                  onChange={(e) => setProgress(Number(e.target.value))}
                  aria-label="进度百分比"
                  className="min-w-0 flex-1 accent-[var(--accent)]"
                />
                <span className="tnum w-12 flex-none text-right text-sm font-semibold text-[var(--ink)]">
                  {progress}%
                </span>
              </div>
            )}
            <label className="mt-4 block text-sm font-medium" htmlFor="item-date">
              日期（截止/计划）
            </label>
            <input
              id="item-date"
              {...FIELDS.addItem.dateLabel}
              value={dateLabel}
              onChange={(e) => setDateLabel(e.target.value)}
              placeholder="例如：2026-12-20 截止"
              className={inputClass}
            />
          </>
        )}

        <label className="mt-4 block text-sm font-medium" htmlFor="item-detail">
          详细说明与下一步
        </label>
        <textarea
          id="item-detail"
          {...FIELDS.addItem.detail}
          value={detail}
          onChange={(e) => setDetail(e.target.value)}
          rows={4}
          placeholder="补充背景、下一步、注意事项…"
          className={inputClass}
        />

        <div className="mt-6 flex gap-2">
          <button
            type="submit"
            disabled={save.isPending}
            className="press bg-grad-azure flex-1 rounded-full px-4 py-2.5 font-medium text-white shadow-[0_8px_18px_-8px_rgb(20_121_184/0.8)] disabled:opacity-50"
          >
            {save.isPending
              ? "保存中…"
              : formState.mode === "add"
                ? "添加到面板"
                : "保存修改"}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="press rounded-full border border-[var(--border)] px-4 py-2.5"
          >
            取消
          </button>
        </div>
        <p className="mt-3 text-xs leading-5 text-[var(--dim)]">
          {formState.mode === "override"
            ? "这是面板侧编辑：只改这里的展示，刷新后保留，不修改真实数据（如真实记忆）。"
            : "手动条目不会被刷新覆盖，可以随时编辑或删除。"}
        </p>
      </form>
    </div>
  );
}

/* ---------- Automation create/edit form ---------- */

function AutomationForm({
  editing,
  onClose,
  onSaved,
}: {
  editing: Automation | null;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  useEscapeClose(onClose);
  const [name, setName] = useState(editing?.name ?? "");
  const [instruction, setInstruction] = useState(editing?.instruction ?? "");
  const [freqKind, setFreqKind] = useState<"daily" | "weekly" | "interval">(
    editing?.freqKind ?? "daily",
  );
  const [timeLabel, setTimeLabel] = useState(editing?.timeLabel ?? "09:00");
  const [weekday, setWeekday] = useState(editing?.weekday ?? 1);
  const [intervalValue, setIntervalValue] = useState(
    String(editing?.intervalValue ?? 1),
  );
  const [intervalUnit, setIntervalUnit] = useState<"minute" | "hour">(
    editing?.intervalUnit ?? "hour",
  );
  const [enabled, setEnabled] = useState(editing?.enabled ?? true);
  const [error, setError] = useState("");

  const save = useMutation({
    mutationFn: async () => {
      const fields = {
        name,
        instruction,
        freqKind,
        timeLabel,
        weekday,
        intervalValue: Math.max(1, Number(intervalValue) || 1),
        intervalUnit,
        enabled,
      };
      return editing
        ? await api.updateAutomation({ id: editing.id, ...fields })
        : await api.createAutomation(fields);
    },
    onSuccess: (result) =>
      onSaved(
        editing
          ? result.taskStarted
            ? "已保存，变更同步中：Muse 更新真实定时任务并确认后生效。"
            : "已保存到面板，但同步没能启动；稍后编辑重试，或在对话里让 Muse 处理。"
          : result.taskStarted
            ? "已创建并标为「待生效」：Muse 正在创建真实定时任务，确认后状态会自动更新。"
            : "已保存为面板记录（待生效），但落实任务没能启动；稍后编辑重试。",
      ),
    onError: () => setError("保存失败，请检查内容后重试。"),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("请填写自动化名称。");
      return;
    }
    if (!instruction.trim()) {
      setError("请填写执行内容：到时间 Muse 要做什么。");
      return;
    }
    if (freqKind !== "interval" && !/^\d{2}:\d{2}$/.test(timeLabel)) {
      setError("请选择具体时间。");
      return;
    }
    if (freqKind === "interval" && !(Number(intervalValue) >= 1)) {
      setError("间隔至少为 1。");
      return;
    }
    setError("");
    save.mutate();
  };

  const freqOptions = [
    ["daily", "每天"],
    ["weekly", "每周"],
    ["interval", "每隔"],
  ] as const;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end bg-black/45 backdrop-blur-[2px] sm:items-center sm:justify-center"
      role="dialog"
      aria-modal="true"
      aria-label={editing ? "编辑自动化" : "新建自动化"}
      onClick={onClose}
    >
      <form
        className="sheet-glass max-h-[92dvh] w-full overflow-y-auto overscroll-contain rounded-t-[26px] p-4 pb-safe sm:max-h-[88vh] sm:max-w-lg sm:rounded-[26px] sm:p-6"
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
      >
        <div className="flex items-center justify-between">
          <h2 className="font-display flex items-start gap-2 text-xl leading-snug text-[var(--ink)]">
            <AlarmClock size={20} aria-hidden className="text-[var(--accent)]" />
            {editing ? "编辑自动化" : "新建自动化"}
          </h2>
          <button type="button" onClick={onClose} aria-label="关闭表单" className="press text-[var(--dim)]">
            <X size={20} aria-hidden />
          </button>
        </div>

        <label className="mt-4 block text-sm font-medium" htmlFor="auto-name">
          名称
        </label>
        <input
          id="auto-name"
          {...FIELDS.createAutomation.name}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="例如：晨间日报"
          className={inputClass}
        />

        <label className="mt-4 block text-sm font-medium" htmlFor="auto-instruction">
          执行内容 / 指令
        </label>
        <textarea
          id="auto-instruction"
          {...FIELDS.createAutomation.instruction}
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          rows={4}
          placeholder="到时间 Muse 要做什么，例如：汇总今日新闻和我的待办，发一条简报给我。"
          className={inputClass}
        />

        <fieldset className="mt-4">
          <legend className="text-sm font-medium">频率</legend>
          <div
            className="mt-2 grid grid-cols-3 gap-1 rounded-2xl border border-[var(--border)] bg-[var(--mist-soft)] p-1"
            role="group"
            aria-label="自动化频率"
          >
            {freqOptions.map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={freqKind === value}
                onClick={() => setFreqKind(value)}
                className={`press rounded-xl px-2 py-2 text-sm ${
                  freqKind === value
                    ? "bg-grad-azure font-semibold text-white shadow-sm"
                    : "text-[var(--dim)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </fieldset>

        {freqKind === "weekly" && (
          <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="选择星期">
            {[1, 2, 3, 4, 5, 6, 7].map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={weekday === d}
                aria-label={`每${WEEKDAY_LABEL[d]}`}
                onClick={() => setWeekday(d)}
                className={chipClass(weekday === d)}
              >
                {WEEKDAY_LABEL[d]}
              </button>
            ))}
          </div>
        )}

        {freqKind !== "interval" ? (
          <>
            <label className="mt-4 block text-sm font-medium" htmlFor="auto-time">
              具体时间
            </label>
            <input
              id="auto-time"
              type="time"
              value={timeLabel}
              onChange={(e) => setTimeLabel(e.target.value)}
              aria-label="自动化执行时间"
              className={inputClass}
            />
          </>
        ) : (
          <div className="mt-4">
            <label className="block text-sm font-medium" htmlFor="auto-interval">
              间隔
            </label>
            <div className="mt-2 flex items-center gap-2">
              <span className="text-sm text-[var(--dim)]">每隔</span>
              <input
                id="auto-interval"
                {...FIELDS.createAutomation.intervalValue}
                value={intervalValue}
                onChange={(e) => setIntervalValue(e.target.value)}
                aria-label="间隔数值"
                className={`${inputClass} w-24 text-center`}
              />
              <div
                className="flex gap-1 rounded-full border border-[var(--border)] bg-[var(--mist-soft)] p-1"
                role="group"
                aria-label="间隔单位"
              >
                {(
                  [
                    ["minute", "分钟"],
                    ["hour", "小时"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={intervalUnit === value}
                    onClick={() => setIntervalUnit(value)}
                    className={`press rounded-full px-3 py-1 text-sm ${
                      intervalUnit === value
                        ? "bg-grad-azure font-semibold text-white shadow-sm"
                        : "text-[var(--dim)]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        <div className="mt-5 flex items-center justify-between rounded-2xl bg-[var(--mist-soft)] px-3.5 py-3">
          <span className="text-sm font-medium">
            启用
            <span className="block text-xs font-normal text-[var(--dim)]">
              关闭则先保存为停用状态，之后可随时启用
            </span>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            aria-label="启用自动化"
            onClick={() => setEnabled((v) => !v)}
            className={`press relative h-7 w-12 flex-none rounded-full shadow-[inset_0_1px_3px_rgb(15_94_143/0.3)] transition-colors ${
              enabled ? "bg-grad-azure" : "bg-[var(--surface-alt)]"
            }`}
          >
            <span
              className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${
                enabled ? "left-[22px]" : "left-0.5"
              }`}
            />
          </button>
        </div>

        {error && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {error}
          </p>
        )}

        <div className="mt-6 flex gap-2">
          <button
            type="submit"
            disabled={save.isPending}
            className="press bg-grad-azure flex-1 rounded-full px-4 py-2.5 font-medium text-white shadow-[0_8px_18px_-8px_rgb(20_121_184/0.8)] disabled:opacity-50"
          >
            {save.isPending
              ? "保存中…"
              : editing
                ? "保存并同步"
                : "创建自动化"}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="press rounded-full border border-[var(--border)] px-4 py-2.5"
          >
            取消
          </button>
        </div>
        <p className="mt-3 text-xs leading-5 text-[var(--dim)]">
          保存后先是面板记录（待生效/同步中），Muse
          会创建或更新真实定时任务并回写确认；确认前不会假装已在系统层生效。
        </p>
      </form>
    </div>
  );
}
