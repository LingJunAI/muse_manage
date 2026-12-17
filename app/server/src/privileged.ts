// 特权读取层（实机源码脱敏移植 1.0.3）：在安装者自己的 Muse 主机上读聚合指标/目录/空间详情；只读标题与描述元数据，永不读凭据文件。
import {
definePrivilegedContracts,
definePrivilegedHandlers,
z,
} from "@hatch/space-sdk";
import { lstat, readdir, readFile, stat, statfs } from "node:fs/promises";
import type { Dirent } from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

// Live host + workspace resource metrics for the panorama panel. This runs
// on the user's own Muse host (privileged bundle), reading only aggregate
// counters: memory, swap, load, uptime, disk space, and workspace size /
// file counts. No file contents, no process list, no environment, no secrets.

// NOTE: export the handlers exactly once (named `privilegedHandlers`, no
// default export). The daemon runner collects handler entries from every
// module export, so exporting the same object twice makes it fail with
// "duplicate privileged implementation" and the panel reads no metrics.
//
// The contract spec is copied verbatim into the generated descriptor file,
// so the response schema must be inline here (no local references).
export const privileged = definePrivilegedContracts({
  getServerMetrics: {
    request: z.object({}),
    response: z.object({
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
    }),
    timeoutMs: 15000,
  },
  // Every installed skill and catalog connector, itemized. Reads only the
  // public title/description metadata (skill.yaml / connector.yaml) —
  // never manifest.yaml or any credential-bearing file.
  getCapabilityCatalog: {
    request: z.object({}),
    response: z.object({
      skills: z.array(
        z.object({
          id: z.string(),
          title: z.string(),
          description: z.string(),
          group: z.string(),
          custom: z.boolean(),
        }),
      ),
      connectors: z.array(
        z.object({
          id: z.string(),
          title: z.string(),
          description: z.string(),
          group: z.string(),
          custom: z.boolean(),
        }),
      ),
      sampledAt: z.string(),
    }),
    timeoutMs: 15000,
  },
  // Every space on disk with type, timestamps and occupancy.
  getSpacesDetail: {
    request: z.object({}),
    response: z.object({
      spaces: z.array(
        z.object({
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
        }),
      ),
      sampledAt: z.string(),
    }),
    timeoutMs: 15000,
  },
});

async function readMeminfo(): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  try {
    const text = await readFile("/proc/meminfo", "utf8");
    for (const line of text.split("\n")) {
      const match = /^(\w+):\s+(\d+)\s*kB/.exec(line);
      if (match?.[1] && match[2]) out.set(match[1], Number(match[2]) * 1024);
    }
  } catch {
    // Non-Linux host: caller falls back to os.totalmem/freemem.
  }
  return out;
}

interface TreeStats {
  bytes: number;
  files: number;
  truncated: boolean;
  unreadableDirs: number;
}

// Aggregate size/file count of a directory tree. Symlinks are not followed;
// the walk stops at a generous entry cap so a huge tree can never stall the
// panel (the client labels a capped result as partial).
const MAX_TREE_ENTRIES = 60000;

async function treeStats(root: string): Promise<TreeStats> {
  let bytes = 0;
  let files = 0;
  let seen = 0;
  let truncated = false;
  let unreadableDirs = 0;
  const stack: string[] = [root];
  while (stack.length > 0) {
    const dir = stack.pop();
    if (!dir) break;
    let entries: Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      // Permission-restricted directories are invisible to this process;
      // count them so the client can label the walk as partial instead
      // of presenting the readable subset as the whole workspace.
      unreadableDirs += 1;
      continue;
    }
    for (const entry of entries) {
      seen += 1;
      if (seen > MAX_TREE_ENTRIES) {
        truncated = true;
        return { bytes, files, truncated, unreadableDirs };
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        files += 1;
        try {
          bytes += (await lstat(full)).size;
        } catch {
          // Vanished mid-walk; skip it.
        }
      }
    }
  }
  return { bytes, files, truncated, unreadableDirs };
}

async function countChildDirs(root: string): Promise<number | null> {
  try {
    const entries = await readdir(root, { withFileTypes: true });
    return entries.filter(
      (e) => e.isDirectory() && !e.name.startsWith("."),
    ).length;
  } catch (err) {
    // A missing custom-skills/custom-connectors dir simply means none yet.
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return 0;
    return null;
  }
}

// A space is a directory carrying space.json; hidden staging dirs don't count.
async function countSpaces(root: string): Promise<number | null> {
  try {
    const entries = await readdir(root, { withFileTypes: true });
    let count = 0;
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
      try {
        await lstat(path.join(root, entry.name, "space.json"));
        count += 1;
      } catch {
        // Not a space directory.
      }
    }
    return count;
  } catch {
    return null;
  }
}

interface WorkspaceStats {
  workspaceBytes: number | null;
  workspaceFileCount: number | null;
  workspaceTruncated: boolean;
  workspaceUnreadableDirs: number;
  spacesUnreadableDirs: number;
  spacesBytes: number | null;
  spacesCount: number | null;
  customSkillsCount: number | null;
  customConnectorsCount: number | null;
}

// The client polls every 10s; walking the workspace that often is wasteful,
// so aggregate stats are cached for a minute in this process.
let workspaceCache: { at: number; stats: WorkspaceStats } | null = null;
const WORKSPACE_CACHE_MS = 60_000;

async function workspaceStats(): Promise<WorkspaceStats> {
  const now = Date.now();
  if (workspaceCache && now - workspaceCache.at < WORKSPACE_CACHE_MS) {
    return workspaceCache.stats;
  }
  const workspace = path.join(os.homedir(), "workspace");
  const spacesDir = path.join(workspace, "ts-spaces");
  const [tree, spacesTree, spacesCount, customSkillsCount, customConnectorsCount] =
    await Promise.all([
      treeStats(workspace).catch(() => null),
      treeStats(spacesDir).catch(() => null),
      countSpaces(spacesDir),
      countChildDirs(path.join(workspace, "custom-skills")),
      countChildDirs(path.join(workspace, "custom-connectors")),
    ]);
  const stats: WorkspaceStats = {
    workspaceBytes: tree?.bytes ?? null,
    workspaceFileCount: tree?.files ?? null,
    workspaceTruncated: tree?.truncated ?? false,
    workspaceUnreadableDirs: tree?.unreadableDirs ?? 0,
    spacesUnreadableDirs: spacesTree?.unreadableDirs ?? 0,
    spacesBytes: spacesTree?.bytes ?? null,
    spacesCount,
    customSkillsCount,
    customConnectorsCount,
  };
  workspaceCache = { at: now, stats };
  return stats;
}

/* ---------- Capability catalog (skills + connectors, itemized) ---------- */

interface CatalogEntry {
  id: string;
  title: string;
  description: string;
  group: string;
  custom: boolean;
}

/** Minimal top-level `key: value` YAML reader for catalog metadata files. */
function parseYamlFields(text: string): Map<string, string> {
  const out = new Map<string, string>();
  let currentKey: string | null = null;
  for (const line of text.split("\n")) {
    const match = /^([A-Za-z_][\w-]*):\s?(.*)$/.exec(line);
    if (match?.[1]) {
      currentKey = match[1];
      out.set(currentKey, (match[2] ?? "").trim());
    } else if (currentKey && /^\s+\S/.test(line)) {
      // Folded continuation of the previous value.
      out.set(currentKey, `${out.get(currentKey) ?? ""} ${line.trim()}`.trim());
    } else if (line.trim() === "") {
      currentKey = null;
    }
  }
  for (const [key, value] of out) {
    let v = value;
    if (v.startsWith('"') && v.endsWith('"') && v.length >= 2) {
      try {
        v = JSON.parse(v) as string;
      } catch {
        v = v.slice(1, -1).replace(/\\"/g, '"');
      }
    } else if (v.startsWith("'") && v.endsWith("'") && v.length >= 2) {
      v = v.slice(1, -1).replace(/''/g, "'");
    }
    out.set(key, v.trim());
  }
  return out;
}

async function readCatalogDir(
  root: string,
  metaFile: string,
  custom: boolean,
): Promise<CatalogEntry[]> {
  let entries: Dirent[];
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const dirs = entries.filter(
    (e) => e.isDirectory() && !e.name.startsWith("."),
  );
  const results = await Promise.all(
    dirs.map(async (dir): Promise<CatalogEntry | null> => {
      try {
        const text = await readFile(path.join(root, dir.name, metaFile), "utf8");
        const fields = parseYamlFields(text);
        const title = fields.get("title") || fields.get("name") || dir.name;
        return {
          id: fields.get("id") || fields.get("name") || dir.name,
          title,
          description: (fields.get("description") ?? "").slice(0, 800),
          group: fields.get("category") ?? "",
          custom,
        };
      } catch {
        // A custom skill/connector may only carry SKILL.md/CONNECTOR.md;
        // still list it by directory name rather than hiding it.
        if (!custom) return null;
        return { id: dir.name, title: dir.name, description: "", group: "", custom };
      }
    }),
  );
  return results.filter((r): r is CatalogEntry => r !== null);
}

async function capabilityCatalog(): Promise<{
  skills: CatalogEntry[];
  connectors: CatalogEntry[];
}> {
  const home = os.homedir();
  const [builtinSkills, customSkills, builtinConnectors, customConnectors] =
    await Promise.all([
      readCatalogDir("/opt/muse/skills", "skill.yaml", false),
      readCatalogDir(
        path.join(home, "workspace", "custom-skills"),
        "skill.yaml",
        true,
      ),
      readCatalogDir("/opt/hatch/connectors", "connector.yaml", false),
      readCatalogDir(
        path.join(home, "workspace", "custom-connectors"),
        "connector.yaml",
        true,
      ),
    ]);
  const sortEntries = (list: CatalogEntry[]) =>
    list.sort(
      (a, b) =>
        Number(b.custom) - Number(a.custom) ||
        a.title.localeCompare(b.title, "en"),
    );
  return {
    skills: sortEntries([...customSkills, ...builtinSkills]),
    connectors: sortEntries([...customConnectors, ...builtinConnectors]),
  };
}

/* ---------- Spaces detail ---------- */

interface SpaceDetail {
  slug: string;
  name: string;
  description: string;
  runtime: string;
  targets: string[];
  legacy: boolean;
  sizeBytes: number | null;
  fileCount: number | null;
  sizeTruncated: boolean;
  dbBytes: number | null;
  createdAt: string;
  updatedAt: string;
}

async function readSpacesDir(
  root: string,
  legacy: boolean,
): Promise<SpaceDetail[]> {
  let entries: Dirent[];
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const dirs = entries.filter(
    (e) => e.isDirectory() && !e.name.startsWith("."),
  );
  const results = await Promise.all(
    dirs.map(async (dir): Promise<SpaceDetail | null> => {
      const full = path.join(root, dir.name);
      const manifestPath = path.join(full, "space.json");
      let manifest: Record<string, unknown>;
      try {
        manifest = JSON.parse(await readFile(manifestPath, "utf8")) as Record<
          string,
          unknown
        >;
      } catch {
        return null; // Not a space directory.
      }
      const [dirStat, manifestStat, dbStat, tree] = await Promise.all([
        stat(full).catch(() => null),
        stat(manifestPath).catch(() => null),
        stat(path.join(full, "app.db")).catch(() => null),
        treeStats(full).catch(() => null),
      ]);
      const createdMs =
        (dirStat?.birthtimeMs && dirStat.birthtimeMs > 0
          ? dirStat.birthtimeMs
          : manifestStat?.birthtimeMs && manifestStat.birthtimeMs > 0
            ? manifestStat.birthtimeMs
            : manifestStat?.mtimeMs) ?? 0;
      const updatedMs = Math.max(
        dirStat?.mtimeMs ?? 0,
        manifestStat?.mtimeMs ?? 0,
        dbStat?.mtimeMs ?? 0,
      );
      const targets = Array.isArray(manifest.targets)
        ? manifest.targets.filter((t): t is string => typeof t === "string")
        : [];
      return {
        slug:
          typeof manifest.slug === "string" && manifest.slug
            ? manifest.slug
            : dir.name,
        name:
          typeof manifest.name === "string" && manifest.name
            ? manifest.name
            : dir.name,
        description:
          typeof manifest.description === "string" ? manifest.description : "",
        runtime:
          typeof manifest.runtime === "string" && manifest.runtime
            ? manifest.runtime
            : legacy
              ? "legacy"
              : "",
        targets,
        legacy,
        sizeBytes: tree?.bytes ?? null,
        fileCount: tree?.files ?? null,
        sizeTruncated: tree?.truncated ?? false,
        dbBytes: dbStat?.size ?? null,
        createdAt: createdMs > 0 ? new Date(createdMs).toISOString() : "",
        updatedAt: updatedMs > 0 ? new Date(updatedMs).toISOString() : "",
      };
    }),
  );
  return results.filter((r): r is SpaceDetail => r !== null);
}

export const privilegedHandlers = definePrivilegedHandlers(privileged, {
  getServerMetrics: async () => {
    const mem = await readMeminfo();
    const total = mem.get("MemTotal") ?? os.totalmem();
    const free = mem.get("MemFree") ?? os.freemem();
    const available = mem.get("MemAvailable") ?? free;
    const cached = (mem.get("Cached") ?? 0) + (mem.get("Buffers") ?? 0);
    const [load1 = 0, load5 = 0, load15 = 0] = os.loadavg();
    const cpus = os.cpus();

    // Disk figures must describe the volume the user's home directory
    // lives on (the df view), not a workspace quota mount: a quota
    // mount reports free == total (e.g. 3.91 GB) and masquerades as the
    // home volume. Try home first; if that view is quota-like
    // (free >= total despite real usage), fall back to other paths and
    // always report which path was actually read so the client can
    // label it honestly. Used = total - free (bfree), available =
    // bavail, matching df. Block counts are frsize units (POSIX).
    let diskTotalBytes: number | null = null;
    let diskFreeBytes: number | null = null;
    let diskAvailBytes: number | null = null;
    let diskPath = "";
    // Never fall back to "/" — that is the runner's root overlay, not
    // the user's home volume, and showing it as "磁盘" would mislead.
    const diskCandidates = [os.homedir(), path.join(os.homedir(), "workspace")];
    for (const candidate of diskCandidates) {
      try {
        const stats = await statfs(candidate);
        if (!(stats.blocks > 0)) continue;
        const unit = stats.frsize || stats.bsize;
        const totalBytes = unit * stats.blocks;
        const freeBytes = unit * stats.bfree;
        const availBytes = unit * stats.bavail;
        const quotaLike = freeBytes >= totalBytes;
        if (diskTotalBytes == null) {
          diskTotalBytes = totalBytes;
          diskFreeBytes = freeBytes;
          diskAvailBytes = availBytes;
          diskPath = candidate;
        }
        if (!quotaLike) {
          diskTotalBytes = totalBytes;
          diskFreeBytes = freeBytes;
          diskAvailBytes = availBytes;
          diskPath = candidate;
          break;
        }
      } catch {
        // Try the next candidate path.
      }
    }

    const ws = await workspaceStats();

    return {
      hostname: os.hostname(),
      platform: `${os.platform()} ${os.release()}`,
      arch: os.arch(),
      uptimeSeconds: Math.round(os.uptime()),
      cpuCores: cpus.length,
      cpuModel: cpus[0]?.model.trim() ?? "",
      load1,
      load5,
      load15,
      memTotalBytes: total,
      memAvailableBytes: available,
      memFreeBytes: free,
      memCachedBytes: cached,
      memBalloonBytes: mem.get("Balloon") ?? 0,
      memAnonBytes: mem.get("AnonPages") ?? 0,
      swapTotalBytes: mem.get("SwapTotal") ?? 0,
      swapFreeBytes: mem.get("SwapFree") ?? 0,
      diskTotalBytes,
      diskFreeBytes,
      diskAvailBytes,
      diskPath,
      workspaceBytes: ws.workspaceBytes,
      workspaceFileCount: ws.workspaceFileCount,
      workspaceTruncated: ws.workspaceTruncated,
      workspaceUnreadableDirs: ws.workspaceUnreadableDirs,
      spacesUnreadableDirs: ws.spacesUnreadableDirs,
      spacesBytes: ws.spacesBytes,
      spacesCount: ws.spacesCount,
      customSkillsCount: ws.customSkillsCount,
      customConnectorsCount: ws.customConnectorsCount,
      processRssBytes: process.memoryUsage().rss,
      sampledAt: new Date().toISOString(),
    };
  },

  getCapabilityCatalog: async () => {
    const catalog = await capabilityCatalog();
    return { ...catalog, sampledAt: new Date().toISOString() };
  },

  getSpacesDetail: async () => {
    const workspace = path.join(os.homedir(), "workspace");
    const [current, legacy] = await Promise.all([
      readSpacesDir(path.join(workspace, "ts-spaces"), false),
      readSpacesDir(path.join(workspace, "spaces"), true),
    ]);
    const spaces = [...current, ...legacy].sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt),
    );
    return { spaces, sampledAt: new Date().toISOString() };
  },
});

