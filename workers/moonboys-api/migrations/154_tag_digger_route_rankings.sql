-- Historical scores have no route or timing. These columns are for verified replays.
ALTER TABLE tag_digger_runs ADD COLUMN route_id TEXT;
ALTER TABLE tag_digger_runs ADD COLUMN elapsed_ticks INTEGER CHECK (elapsed_ticks BETWEEN 1 AND 4200);
ALTER TABLE tag_digger_runs ADD COLUMN speed_bonus INTEGER CHECK (speed_bonus >= 0);
ALTER TABLE tag_digger_runs ADD COLUMN replay_hash TEXT;

CREATE INDEX idx_tag_digger_route_runs
  ON tag_digger_runs(route_id, submitted_at, telegram_id)
  WHERE route_id IS NOT NULL;
