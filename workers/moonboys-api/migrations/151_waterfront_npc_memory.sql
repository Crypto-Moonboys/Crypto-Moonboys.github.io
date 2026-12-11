CREATE TABLE IF NOT EXISTS waterfront_npc_memory_settings (
  owner TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL CHECK (enabled IN (0,1)),
  generation TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS waterfront_npc_memory_threads (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES waterfront_npc_memory_settings(owner) ON DELETE CASCADE,
  npc TEXT NOT NULL,
  speaker TEXT NOT NULL,
  UNIQUE (owner, npc, speaker)
);

CREATE TABLE IF NOT EXISTS waterfront_npc_memory_turns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  thread TEXT NOT NULL REFERENCES waterfront_npc_memory_threads(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL,
  question TEXT NOT NULL,
  reply TEXT NOT NULL,
  answer TEXT NOT NULL,
  at INTEGER NOT NULL,
  UNIQUE (thread, request_id)
);

CREATE INDEX IF NOT EXISTS waterfront_npc_memory_turns_page
  ON waterfront_npc_memory_turns (thread, id DESC);
CREATE INDEX IF NOT EXISTS waterfront_npc_memory_turns_expiry ON waterfront_npc_memory_turns (at);

ALTER TABLE waterfront_npc_brain_jobs ADD COLUMN memory_thread TEXT;
CREATE INDEX IF NOT EXISTS waterfront_npc_brain_jobs_memory_thread
  ON waterfront_npc_brain_jobs (memory_thread) WHERE memory_thread IS NOT NULL;
