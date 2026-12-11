CREATE TABLE IF NOT EXISTS waterfront_story_state (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  revision INTEGER NOT NULL CHECK (revision >= 0),
  state TEXT NOT NULL CHECK (json_valid(state))
);

CREATE TABLE IF NOT EXISTS waterfront_story_events (
  id INTEGER PRIMARY KEY,
  story INTEGER NOT NULL,
  tick INTEGER NOT NULL,
  event TEXT NOT NULL CHECK (json_valid(event))
);

CREATE INDEX IF NOT EXISTS waterfront_story_events_story
  ON waterfront_story_events (story, tick, id);
