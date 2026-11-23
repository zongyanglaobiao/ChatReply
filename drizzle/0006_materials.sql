-- Partial local TXT/MD foundation; no upload, URL, OCR or AI pipeline.
CREATE TABLE materials (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id),
 name TEXT NOT NULL,
 source_type TEXT NOT NULL DEFAULT 'text_paste' CHECK(source_type='text_paste'),
 format TEXT NOT NULL CHECK(format IN ('txt','md')),
 sha256 TEXT NOT NULL,
 character_count INTEGER NOT NULL CHECK(character_count BETWEEN 1 AND 100000),
 text TEXT,
 parsed_json TEXT,
 parser_version TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('ready','deleted')),
 created_at INTEGER NOT NULL,
 deleted_at INTEGER,
 UNIQUE(user_id,id),
 CHECK((status='ready' AND text IS NOT NULL AND parsed_json IS NOT NULL AND deleted_at IS NULL)
    OR (status='deleted' AND text IS NULL AND parsed_json IS NULL AND deleted_at IS NOT NULL))
);
CREATE UNIQUE INDEX material_owner_hash ON materials(user_id,sha256) WHERE status='ready';
CREATE INDEX material_owner_list ON materials(user_id,status,id);
CREATE TABLE material_imports (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL,
 source_id TEXT NOT NULL,
 conversation_id TEXT NOT NULL,
 mapping_json TEXT NOT NULL,
 message_count INTEGER NOT NULL,
 confirmed_at INTEGER NOT NULL,
 UNIQUE(user_id,id),
 UNIQUE(user_id,source_id,conversation_id),
 FOREIGN KEY(user_id,source_id) REFERENCES materials(user_id,id),
 FOREIGN KEY(user_id,conversation_id) REFERENCES conversations(user_id,id) ON DELETE CASCADE
);
-- Deleting a message keeps its import row so retry cannot resurrect it.
-- Source deletion clears source text but never cascades into messages.
CREATE TABLE material_import_items (
 user_id TEXT NOT NULL,
 import_id TEXT NOT NULL,
 row_index INTEGER NOT NULL,
 message_id TEXT REFERENCES messages(id) ON DELETE SET NULL,
 channel TEXT NOT NULL DEFAULT 'external_history' CHECK(channel='external_history'),
 sender TEXT NOT NULL CHECK(sender IN ('self','counterpart','unknown')),
 occurred_at INTEGER,
 PRIMARY KEY(import_id,row_index),
 FOREIGN KEY(user_id,import_id) REFERENCES material_imports(user_id,id) ON DELETE CASCADE
);
CREATE TRIGGER material_import_message_owner BEFORE INSERT ON material_import_items
WHEN NOT EXISTS (
 SELECT 1 FROM messages m JOIN material_imports i ON i.id=NEW.import_id AND i.user_id=NEW.user_id
 WHERE m.id=NEW.message_id AND m.user_id=NEW.user_id AND m.conversation_id=i.conversation_id
)
BEGIN SELECT RAISE(ABORT,'MATERIAL_MESSAGE_OWNER'); END;
