CREATE TABLE automation_toggles (
  item_key TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 1,
  state TEXT NOT NULL DEFAULT 'pending',
  message TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);
