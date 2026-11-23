CREATE TABLE profiles (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id),
 kind TEXT NOT NULL CHECK(kind IN ('self','object')),
 name TEXT NOT NULL,
 current_version INTEGER NOT NULL DEFAULT 1,
 revision INTEGER NOT NULL DEFAULT 1,
 created_at INTEGER NOT NULL,
 UNIQUE(user_id,id)
);
CREATE UNIQUE INDEX profiles_self ON profiles(user_id) WHERE kind='self';
CREATE TABLE self_profile_links (
 user_id TEXT PRIMARY KEY REFERENCES users(id),
 profile_id TEXT NOT NULL UNIQUE,
 FOREIGN KEY(user_id,profile_id) REFERENCES profiles(user_id,id)
);
CREATE TRIGGER self_profile_kind BEFORE INSERT ON self_profile_links
 WHEN NOT EXISTS (SELECT 1 FROM profiles WHERE id=NEW.profile_id AND kind='self')
 BEGIN SELECT RAISE(ABORT,'SELF_REQUIRED'); END;
CREATE TABLE profile_drafts (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL,
 profile_id TEXT NOT NULL,
 base_version INTEGER NOT NULL,
 proposed_json TEXT NOT NULL CHECK(json_valid(proposed_json)),
 status TEXT NOT NULL CHECK(status IN ('pending','confirmed','rejected','stale')),
 created_at INTEGER NOT NULL,
 UNIQUE(user_id,profile_id,id),
 FOREIGN KEY(user_id,profile_id) REFERENCES profiles(user_id,id)
);
CREATE TABLE profile_versions (
 user_id TEXT NOT NULL,
 profile_id TEXT NOT NULL,
 version INTEGER NOT NULL,
 dimensions_json TEXT NOT NULL CHECK(json_valid(dimensions_json)),
 accepted_by TEXT NOT NULL REFERENCES users(id),
 draft_id TEXT,
 created_at INTEGER NOT NULL,
 PRIMARY KEY(profile_id,version),
 CHECK(accepted_by=user_id),
 FOREIGN KEY(user_id,profile_id) REFERENCES profiles(user_id,id),
 FOREIGN KEY(user_id,profile_id,draft_id) REFERENCES profile_drafts(user_id,profile_id,id)
);
CREATE TRIGGER profile_versions_immutable BEFORE UPDATE ON profile_versions
 BEGIN SELECT RAISE(ABORT,'IMMUTABLE_VERSION'); END;
CREATE TABLE conversation_profile_links (
 user_id TEXT NOT NULL,
 conversation_id TEXT PRIMARY KEY,
 profile_id TEXT NOT NULL,
 FOREIGN KEY(user_id,conversation_id) REFERENCES conversations(user_id,id) ON DELETE CASCADE,
 FOREIGN KEY(user_id,profile_id) REFERENCES profiles(user_id,id)
);
CREATE TRIGGER conversation_profile_kind BEFORE INSERT ON conversation_profile_links
 WHEN NOT EXISTS (SELECT 1 FROM profiles WHERE id=NEW.profile_id AND kind='object')
 BEGIN SELECT RAISE(ABORT,'OBJECT_REQUIRED'); END;
CREATE TRIGGER conversation_profile_kind_update BEFORE UPDATE ON conversation_profile_links
 WHEN NOT EXISTS (SELECT 1 FROM profiles WHERE id=NEW.profile_id AND kind='object')
 BEGIN SELECT RAISE(ABORT,'OBJECT_REQUIRED'); END;
CREATE TABLE relationship_history (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL,
 profile_id TEXT NOT NULL,
 version INTEGER NOT NULL,
 old_state TEXT NOT NULL,
 new_state TEXT NOT NULL,
 confirmed_at INTEGER NOT NULL,
 FOREIGN KEY(user_id,profile_id) REFERENCES profiles(user_id,id),
 FOREIGN KEY(profile_id,version) REFERENCES profile_versions(profile_id,version)
);
CREATE INDEX profile_drafts_owner ON profile_drafts(user_id,profile_id,created_at DESC);
CREATE INDEX profile_links_owner ON conversation_profile_links(user_id,profile_id);
