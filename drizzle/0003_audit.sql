CREATE TABLE ai_calls (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
 generation_id TEXT NOT NULL REFERENCES generations(id),
 model TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL,
 completed_at INTEGER, error_code TEXT, usage_json TEXT,
 context_manifest_json TEXT NOT NULL
);
CREATE INDEX ai_calls_owner ON ai_calls(user_id,created_at DESC);
ALTER TABLE generations ADD COLUMN parent_id TEXT REFERENCES generations(id);
ALTER TABLE messages ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
ALTER TABLE messages ADD COLUMN important INTEGER NOT NULL DEFAULT 0;
