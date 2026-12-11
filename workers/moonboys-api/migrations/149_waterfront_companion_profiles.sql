CREATE TABLE waterfront_companion_journal (
  owner TEXT NOT NULL,
  day TEXT NOT NULL,
  npc TEXT NOT NULL,
  activity TEXT NOT NULL CHECK (activity IN ('task','job','play','spar')),
  completed_at INTEGER NOT NULL,
  PRIMARY KEY (owner, day, npc, activity)
) WITHOUT ROWID;

CREATE TABLE waterfront_companion_presence (
  owner TEXT PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,
  lease TEXT NOT NULL,
  x INTEGER NOT NULL,
  y INTEGER NOT NULL,
  facing INTEGER NOT NULL,
  appearance TEXT NOT NULL CHECK (appearance IN ('moonpet','esp32','pfp','sprite','walker','wiki')),
  expires_at INTEGER NOT NULL,
  wave_to TEXT,
  wave_until INTEGER
) WITHOUT ROWID;

CREATE TABLE waterfront_companion_matches (
  pair_key TEXT PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  inviter TEXT NOT NULL,
  guest TEXT NOT NULL,
  inviter_lease TEXT NOT NULL,
  guest_lease TEXT NOT NULL,
  game TEXT NOT NULL CHECK (game IN ('play','spar')),
  state TEXT NOT NULL CHECK (state IN ('pending','accepted','declined','complete')),
  inviter_moves TEXT,
  guest_moves TEXT,
  expires_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX waterfront_companion_matches_inviter ON waterfront_companion_matches(inviter, expires_at);
CREATE INDEX waterfront_companion_matches_guest ON waterfront_companion_matches(guest, expires_at);
