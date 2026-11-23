CREATE TABLE summaries (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL,
 conversation_id TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','superseded','invalid')),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
 content TEXT NOT NULL,
 parent_summary_ids_json TEXT NOT NULL DEFAULT '[]',
 source_revision_hash TEXT NOT NULL,
 token_estimate INTEGER NOT NULL,
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 UNIQUE(user_id,id),
 FOREIGN KEY(user_id,conversation_id) REFERENCES conversations(user_id,id) ON DELETE CASCADE
);
CREATE INDEX summary_conversation_status ON summaries(user_id,conversation_id,status);
-- Keep exact source identities after message deletion so missing sources invalidate summaries.
-- No copied source text and no cascading deletion of original messages.
CREATE TABLE summary_sources (
 user_id TEXT NOT NULL,
 summary_id TEXT NOT NULL,
 message_id TEXT NOT NULL,
 message_revision INTEGER NOT NULL,
 message_seq INTEGER NOT NULL,
 PRIMARY KEY(summary_id,message_id),
 FOREIGN KEY(user_id,summary_id) REFERENCES summaries(user_id,id) ON DELETE CASCADE
);
CREATE INDEX summary_source_message ON summary_sources(user_id,message_id);
