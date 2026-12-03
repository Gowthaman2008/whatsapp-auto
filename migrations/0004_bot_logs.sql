CREATE TABLE IF NOT EXISTS wa_bot_logs (
  id TEXT PRIMARY KEY,
  jid TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  reply TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS wa_bot_logs_created ON wa_bot_logs(created_at DESC);
