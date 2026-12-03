CREATE TABLE IF NOT EXISTS wa_contacts (
  phone TEXT PRIMARY KEY,
  allowed INTEGER NOT NULL,
  evidence TEXT NOT NULL,
  recorded_at INTEGER NOT NULL,
  opted_out INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS wa_consent_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT NOT NULL,
  action TEXT NOT NULL,
  evidence TEXT NOT NULL,
  recorded_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS wa_queue_control (
  id INTEGER PRIMARY KEY CHECK(id=1),
  running INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS wa_sends (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL UNIQUE,
  lead_id TEXT NOT NULL,
  name TEXT NOT NULL,
  body TEXT NOT NULL,
  template_name TEXT NOT NULL,
  language TEXT NOT NULL,
  params TEXT NOT NULL,
  state TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  provider_id TEXT UNIQUE,
  delivery TEXT NOT NULL DEFAULT '',
  delivery_at INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS wa_sends_state_created ON wa_sends(state, created_at);
