CREATE TABLE jobs (
  id TEXT PRIMARY KEY NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK(kind = 'probe'),
  status TEXT NOT NULL CHECK(status IN ('queued', 'running', 'succeeded')),
  lease_owner TEXT,
  lease_until INTEGER,
  fence INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX jobs_claim ON jobs(status, lease_until, created_at);
CREATE TABLE worker_heartbeats (id TEXT PRIMARY KEY NOT NULL, last_seen INTEGER NOT NULL);
PRAGMA user_version = 1;
