CREATE TABLE memories (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL,
 conversation_id TEXT NOT NULL,
 category TEXT NOT NULL CHECK(length(trim(category)) BETWEEN 1 AND 80),
 content TEXT NOT NULL CHECK(length(trim(content)) BETWEEN 1 AND 2000),
 source_text TEXT NOT NULL DEFAULT '' CHECK(length(source_text)<=4000),
 fact_kind TEXT NOT NULL CHECK(fact_kind IN ('explicit','inferred')),
 confirmation TEXT NOT NULL CHECK(confirmation IN ('pending','confirmed')),
 important INTEGER NOT NULL DEFAULT 0 CHECK(important IN (0,1)),
 locked INTEGER NOT NULL DEFAULT 0 CHECK(locked IN (0,1)),
 status TEXT NOT NULL CHECK(status IN ('pending','active','conflicted','stale','deleted')),
 version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
 created_at INTEGER NOT NULL,
 updated_at INTEGER NOT NULL,
 CHECK(status!='active' OR confirmation='confirmed'),
 UNIQUE(user_id,id),
 FOREIGN KEY(user_id,conversation_id) REFERENCES conversations(user_id,id) ON DELETE CASCADE
);
CREATE INDEX memories_scope ON memories(user_id,conversation_id,status,updated_at DESC,id);
CREATE TABLE memory_versions (
 user_id TEXT NOT NULL,
 memory_id TEXT NOT NULL,
 version INTEGER NOT NULL,
 snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),
 actor_type TEXT NOT NULL CHECK(actor_type IN ('manual','automatic')),
 change_reason TEXT NOT NULL,
 created_at INTEGER NOT NULL,
 PRIMARY KEY(memory_id,version),
 FOREIGN KEY(user_id,memory_id) REFERENCES memories(user_id,id) ON DELETE CASCADE
);
CREATE TRIGGER memory_versions_immutable BEFORE UPDATE ON memory_versions
 BEGIN SELECT RAISE(ABORT,'IMMUTABLE_VERSION'); END;
