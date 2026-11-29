ALTER TABLE support_cases ADD COLUMN reporter_followup_round INTEGER NOT NULL DEFAULT 0;

CREATE TABLE support_website_report_outcomes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL UNIQUE,
  reporter_id TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('no_fix', 'resolved', 'declined')),
  escalated INTEGER NOT NULL DEFAULT 0 CHECK (escalated IN (0, 1))
);
CREATE INDEX support_website_outcomes_reporter ON support_website_report_outcomes(reporter_id, id DESC);

CREATE TABLE support_bug_report_blocks (
  reporter_id TEXT PRIMARY KEY,
  blocked_case_id INTEGER,
  resumed_after_outcome INTEGER NOT NULL DEFAULT 0
);

CREATE TRIGGER support_website_case_outcome
AFTER UPDATE OF state ON support_cases
WHEN OLD.state <> NEW.state AND NEW.intake_key LIKE 'web:%'
  AND NEW.state IN ('no_fix', 'resolved', 'declined')
BEGIN
  INSERT OR IGNORE INTO support_website_report_outcomes (case_id, reporter_id, outcome, escalated)
  VALUES (NEW.id, NEW.reporter_id, NEW.state,
    CASE WHEN NEW.state = 'no_fix' AND NOT EXISTS (
      SELECT 1 FROM support_bug_report_blocks WHERE reporter_id = NEW.reporter_id AND blocked_case_id IS NOT NULL
    ) AND (
      SELECT COUNT(*) FROM (
        SELECT outcome, escalated FROM support_website_report_outcomes
        WHERE reporter_id = NEW.reporter_id AND id > COALESCE((
          SELECT resumed_after_outcome FROM support_bug_report_blocks WHERE reporter_id = NEW.reporter_id
        ), 0)
        ORDER BY id DESC LIMIT 2
      ) WHERE outcome = 'no_fix' AND escalated = 0
    ) = 2 THEN 1 ELSE 0 END);

  INSERT INTO support_bug_report_blocks (reporter_id, blocked_case_id)
  SELECT NEW.reporter_id, NEW.id FROM support_website_report_outcomes
  WHERE case_id = NEW.id AND escalated = 1
  ON CONFLICT(reporter_id) DO UPDATE SET blocked_case_id = excluded.blocked_case_id
  WHERE support_bug_report_blocks.blocked_case_id IS NULL;
END;
