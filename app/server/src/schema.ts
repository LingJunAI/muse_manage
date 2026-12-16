// 数据表结构（实机源码脱敏移植 1.0.0）：表结构与作者面板一致，行数据为安装者自己的。
import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const CATEGORIES = [
  "space",
  "project",
  "goal",
  "task",
  "memory",
  "file",
  "skill",
  "connector",
  "automation",
  "activity",
  "reference",
] as const;

export const items = sqliteTable("items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  itemKey: text("item_key").notNull().unique(),
  category: text("category", { enum: CATEGORIES }).notNull(),
  title: text("title").notNull(),
  subtitle: text("subtitle").notNull().default(""),
  detail: text("detail").notNull().default(""),
  status: text("status").notNull().default(""),
  source: text("source").notNull().default(""),
  link: text("link").notNull().default(""),
  origin: text("origin", { enum: ["agent", "manual"] }).notNull().default("agent"),
  updatedLabel: text("updated_label").notNull().default(""),
  /** 0-100 for project/goal/task when a real progress value is known. */
  progress: integer("progress"),
  /** Display date (deadline / scheduled day) as supplied, never parsed. */
  dateLabel: text("date_label").notNull().default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const pins = sqliteTable("pins", {
  itemKey: text("item_key").primaryKey(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export const meta = sqliteTable("meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull().default(""),
});

/**
 * Panel-only removals: agent-inventoried rows the user deleted from the
 * panel. The tombstone survives snapshot refreshes so the row does not
 * resurrect; it never touches the real source (memory, files, cron…).
 */
export const hiddenItems = sqliteTable("hidden_items", {
  itemKey: text("item_key").primaryKey(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

/**
 * Panel-side edits of agent-inventoried rows (title/subtitle/detail/
 * status/progress/date as displayed). Applied on read, preserved across
 * refreshes; the underlying source data is unchanged.
 */
export const itemOverrides = sqliteTable("item_overrides", {
  itemKey: text("item_key").primaryKey(),
  title: text("title"),
  subtitle: text("subtitle"),
  detail: text("detail"),
  status: text("status"),
  progress: integer("progress"),
  dateLabel: text("date_label"),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

/**
 * Automations created from the panel. A row starts as "pending" (panel
 * record only) until the user's agent creates the real scheduled task
 * and confirms via confirmAutomation; edits/toggles/deletes go through
 * "syncing"/"deleting" the same way, so the UI never claims a system
 * task exists before it does.
 */
export const automations = sqliteTable("automations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  itemKey: text("item_key").notNull().unique(),
  name: text("name").notNull(),
  instruction: text("instruction").notNull().default(""),
  freqKind: text("freq_kind", { enum: ["daily", "weekly", "interval"] })
    .notNull()
    .default("daily"),
  /** "HH:MM" for daily/weekly. */
  timeLabel: text("time_label").notNull().default("09:00"),
  /** 1=周一 … 7=周日 for weekly. */
  weekday: integer("weekday").notNull().default(1),
  intervalValue: integer("interval_value").notNull().default(1),
  intervalUnit: text("interval_unit", { enum: ["minute", "hour"] })
    .notNull()
    .default("hour"),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  state: text("state", {
    enum: ["pending", "active", "syncing", "deleting", "failed"],
  })
    .notNull()
    .default("pending"),
  cronId: text("cron_id").notNull().default(""),
  nextRunLabel: text("next_run_label").notNull().default(""),
  syncMessage: text("sync_message").notNull().default(""),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

/**
 * Enable/disable switches flipped from the panel for snapshot (user)
 * automations that the panel did not create. A row starts "pending"
 * until the user's agent flips the real scheduled task and confirms via
 * confirmAutomationToggle; "confirmed" rows overlay the snapshot status
 * until a later snapshot reports the same status, then they are cleared.
 * Built-in/system automations never get rows here — they are read-only.
 */
export const automationToggles = sqliteTable("automation_toggles", {
  itemKey: text("item_key").primaryKey(),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  state: text("state", { enum: ["pending", "confirmed", "failed"] })
    .notNull()
    .default("pending"),
  message: text("message").notNull().default(""),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});
