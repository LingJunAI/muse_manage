ALTER TABLE items ADD COLUMN progress INTEGER;
--> statement-breakpoint
ALTER TABLE items ADD COLUMN date_label TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE hidden_items (
  item_key TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE item_overrides (
  item_key TEXT PRIMARY KEY,
  title TEXT,
  subtitle TEXT,
  detail TEXT,
  status TEXT,
  progress INTEGER,
  date_label TEXT,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE automations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  instruction TEXT NOT NULL DEFAULT '',
  freq_kind TEXT NOT NULL DEFAULT 'daily',
  time_label TEXT NOT NULL DEFAULT '09:00',
  weekday INTEGER NOT NULL DEFAULT 1,
  interval_value INTEGER NOT NULL DEFAULT 1,
  interval_unit TEXT NOT NULL DEFAULT 'hour',
  enabled INTEGER NOT NULL DEFAULT 1,
  state TEXT NOT NULL DEFAULT 'pending',
  cron_id TEXT NOT NULL DEFAULT '',
  next_run_label TEXT NOT NULL DEFAULT '',
  sync_message TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
