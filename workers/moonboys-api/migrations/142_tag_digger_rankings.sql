CREATE TABLE IF NOT EXISTS tag_digger_tokens (
  token_hash TEXT PRIMARY KEY,
  telegram_id TEXT NOT NULL REFERENCES telegram_users(telegram_id) ON DELETE CASCADE,
  challenge TEXT,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tag_digger_token_expiry ON tag_digger_tokens(expires_at);

CREATE TABLE IF NOT EXISTS tag_digger_runs (
  telegram_id TEXT NOT NULL REFERENCES telegram_users(telegram_id) ON DELETE CASCADE,
  run_id TEXT NOT NULL,
  score INTEGER NOT NULL CHECK (score > 0 AND score <= 1000000000),
  submitted_at INTEGER NOT NULL,
  PRIMARY KEY (telegram_id, run_id)
);

CREATE INDEX IF NOT EXISTS idx_tag_digger_runs_by_time ON tag_digger_runs(submitted_at, telegram_id, score);
