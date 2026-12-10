CREATE TABLE IF NOT EXISTS tag_digger_crews (
  id TEXT PRIMARY KEY,
  telegram_chat_id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tag_digger_crew_choices (
  telegram_id TEXT PRIMARY KEY REFERENCES telegram_users(telegram_id) ON DELETE CASCADE,
  crew_id TEXT NOT NULL REFERENCES tag_digger_crews(id),
  chosen_at INTEGER NOT NULL
);

ALTER TABLE tag_digger_runs ADD COLUMN crew_id TEXT REFERENCES tag_digger_crews(id);
CREATE INDEX IF NOT EXISTS idx_tag_digger_crew_runs ON tag_digger_runs(crew_id, submitted_at, telegram_id, score)
  WHERE crew_id IS NOT NULL;
