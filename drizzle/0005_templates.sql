CREATE TABLE prompt_templates (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id),
 feature TEXT NOT NULL CHECK(feature IN ('chat','reply')),
 name TEXT NOT NULL,
 current_version INTEGER NOT NULL DEFAULT 1 CHECK(current_version > 0),
 revision INTEGER NOT NULL DEFAULT 1 CHECK(revision > 0),
 created_at INTEGER NOT NULL,
 deleted_at INTEGER,
 UNIQUE(user_id,id)
);
CREATE TABLE prompt_versions (
 user_id TEXT NOT NULL,
 template_id TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version > 0),
 name TEXT NOT NULL,
 body TEXT NOT NULL,
 variables_json TEXT NOT NULL CHECK(json_valid(variables_json)),
 schema_version INTEGER NOT NULL DEFAULT 1 CHECK(schema_version = 1),
 created_at INTEGER NOT NULL,
 PRIMARY KEY(template_id,version),
 FOREIGN KEY(user_id,template_id) REFERENCES prompt_templates(user_id,id)
);
CREATE TRIGGER prompt_versions_immutable_update BEFORE UPDATE ON prompt_versions
 BEGIN SELECT RAISE(ABORT,'IMMUTABLE_VERSION'); END;
CREATE TRIGGER prompt_versions_immutable_delete BEFORE DELETE ON prompt_versions
 BEGIN SELECT RAISE(ABORT,'IMMUTABLE_VERSION'); END;
CREATE INDEX prompt_templates_owner ON prompt_templates(user_id,id) WHERE deleted_at IS NULL;
