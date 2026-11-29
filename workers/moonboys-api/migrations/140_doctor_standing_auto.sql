-- Absence of a control record means normal per-commit approval.
CREATE TABLE doctor_auto_control (
  revision INTEGER PRIMARY KEY,
  mode TEXT NOT NULL CHECK(mode IN ('auto', 'paused')),
  actor_telegram_id TEXT NOT NULL,
  message_id INTEGER UNIQUE,
  recorded_at INTEGER NOT NULL
);

ALTER TABLE doctor_merge_approvals ADD COLUMN standing_mode_revision INTEGER
  REFERENCES doctor_auto_control(revision);
ALTER TABLE doctor_approval_audit ADD COLUMN standing_mode_revision INTEGER
  REFERENCES doctor_auto_control(revision);

-- Preserve the existing exact-commit audit and attach the standing authorization.
DROP TRIGGER doctor_approval_audit_transition;
CREATE TRIGGER doctor_approval_audit_transition
AFTER UPDATE ON doctor_merge_approvals
WHEN NEW.revision > OLD.revision AND NEW.state IN ('approved','rejected','fix_requested','invalidated','merged')
BEGIN
  INSERT INTO doctor_approval_audit
  VALUES (NEW.id, NEW.revision, NEW.state, OLD.revision, NEW.repo, NEW.pr_number,
          NEW.head_sha, NEW.base_sha,
          CASE WHEN NEW.state IN ('approved','rejected','fix_requested') THEN NEW.decision_actor END,
          NEW.merge_sha, NEW.updated_at,
          CASE WHEN NEW.state = 'approved' AND NEW.auto_decision_revision = NEW.revision THEN 'auto'
               WHEN NEW.state IN ('invalidated','merged') AND OLD.state = 'approved'
                    AND NEW.auto_decision_revision = OLD.revision THEN 'auto'
               ELSE 'manual' END,
          CASE WHEN NEW.state = 'invalidated' THEN OLD.standing_mode_revision ELSE NEW.standing_mode_revision END);
END;

DROP TRIGGER doctor_approval_audit_merge_evidence;
CREATE TRIGGER doctor_approval_audit_merge_evidence
AFTER UPDATE OF merge_sha ON doctor_merge_approvals
WHEN OLD.state = 'merged' AND NEW.state = 'merged' AND OLD.merge_sha IS NULL AND NEW.merge_sha IS NOT NULL
BEGIN
  INSERT INTO doctor_approval_audit
  VALUES (NEW.id, NEW.revision, 'merge_evidence', OLD.revision, NEW.repo, NEW.pr_number,
          NEW.head_sha, NEW.base_sha, NULL, NEW.merge_sha, NEW.updated_at,
          CASE WHEN NEW.auto_decision_revision = NEW.revision - 1 THEN 'auto' ELSE 'manual' END,
          NEW.standing_mode_revision);
END;
