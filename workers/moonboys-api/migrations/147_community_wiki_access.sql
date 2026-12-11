CREATE TABLE IF NOT EXISTS community_wiki_membership_claims (
  telegram_id TEXT PRIMARY KEY,
  github_login TEXT NOT NULL COLLATE NOCASE,
  code_hash TEXT NOT NULL UNIQUE,
  issued_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  github_user_id TEXT,
  claim_issue INTEGER
);

CREATE UNIQUE INDEX IF NOT EXISTS community_wiki_claimed_login
  ON community_wiki_membership_claims(github_login) WHERE claim_issue IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS community_wiki_claimed_account
  ON community_wiki_membership_claims(github_user_id) WHERE claim_issue IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS community_wiki_claimed_issue
  ON community_wiki_membership_claims(claim_issue) WHERE claim_issue IS NOT NULL;

CREATE TABLE IF NOT EXISTS community_wiki_review_destination (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  chat_id TEXT NOT NULL,
  topic_id INTEGER
);

CREATE TABLE IF NOT EXISTS community_wiki_pr_notices (
  pr_number INTEGER NOT NULL,
  head_sha TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('revision', 'merged')),
  lease_until INTEGER NOT NULL,
  sent_at INTEGER,
  PRIMARY KEY (pr_number, head_sha, kind)
);

CREATE TABLE IF NOT EXISTS community_wiki_abuse_reports (
  pr_number INTEGER NOT NULL,
  head_sha TEXT NOT NULL,
  reporter_id TEXT NOT NULL,
  sent_at INTEGER,
  lease_until INTEGER NOT NULL,
  PRIMARY KEY (pr_number, head_sha, reporter_id)
);
