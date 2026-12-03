CREATE TABLE IF NOT EXISTS pitch_workspaces (
  owner TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  state_key TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS pitch_workspace_parts (
  owner TEXT NOT NULL,
  state_key TEXT NOT NULL,
  part INTEGER NOT NULL,
  payload BLOB NOT NULL,
  PRIMARY KEY (owner, state_key, part)
);
