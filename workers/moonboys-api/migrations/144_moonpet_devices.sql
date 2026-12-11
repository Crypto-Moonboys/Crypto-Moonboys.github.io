CREATE TABLE IF NOT EXISTS moonpet_devices (
  device_id TEXT PRIMARY KEY NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  pair_code_hash TEXT UNIQUE,
  telegram_id TEXT,
  created_at INTEGER NOT NULL,
  pair_expires_at INTEGER NOT NULL,
  paired_at INTEGER,
  CHECK (
    (telegram_id IS NULL AND paired_at IS NULL AND pair_code_hash IS NOT NULL)
    OR (telegram_id IS NOT NULL AND paired_at IS NOT NULL AND pair_code_hash IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_moonpet_devices_owner
  ON moonpet_devices (telegram_id, paired_at DESC) WHERE telegram_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_moonpet_devices_pending_expiry
  ON moonpet_devices (pair_expires_at) WHERE telegram_id IS NULL;

CREATE TABLE IF NOT EXISTS moonpet_device_care_plans (
  device_id TEXT PRIMARY KEY NOT NULL REFERENCES moonpet_devices(device_id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL,
  owner_telegram_id TEXT NOT NULL,
  pet_id TEXT NOT NULL,
  utc_day TEXT NOT NULL,
  actions TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  claimed_at INTEGER
);
