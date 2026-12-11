CREATE TABLE IF NOT EXISTS waterfront_npc_world (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  revision INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (json_valid(state)),
  heartbeat_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS waterfront_npc_brain_jobs (
  id TEXT PRIMARY KEY,
  npc TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('dialogue', 'plan')),
  slot INTEGER,
  period INTEGER,
  messages TEXT NOT NULL CHECK (json_valid(messages)),
  options TEXT CHECK (options IS NULL OR json_valid(options)),
  state TEXT NOT NULL CHECK (state IN ('queued', 'leased', 'done')),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  lease TEXT,
  lease_until INTEGER,
  reply TEXT,
  CHECK ((kind = 'plan') = (slot IS NOT NULL)),
  UNIQUE (npc, slot)
);

CREATE INDEX IF NOT EXISTS waterfront_npc_brain_jobs_pending
  ON waterfront_npc_brain_jobs (state, expires_at, kind, created_at);
