import type Database from 'better-sqlite3';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

export const SCHEMA_VERSION = 7;

export function migrate(db: Database.Database, overrideSql?: string) {
    const migrations = overrideSql !== undefined ? [overrideSql] : ['drizzle/0000_foundation.sql', 'drizzle/0001_business.sql', 'drizzle/0002_profiles.sql', 'drizzle/0003_audit.sql', 'drizzle/0004_memories.sql', 'drizzle/0005_templates.sql', 'drizzle/0006_materials.sql'].map(path => readFileSync(path, 'utf8'));
    migrations.forEach((sql, index) => apply(db, sql, index + 1));
}

function apply(db: Database.Database, sql: string, version: number) {
    const checksum = createHash('sha256').update(sql).digest('hex');
    db.transaction(() => {
        db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, checksum TEXT NOT NULL)');
        const applied = db.prepare('SELECT checksum FROM schema_migrations WHERE version=?').get(version) as {
            checksum: string
        } | undefined;
        if (applied) {
            if (applied.checksum !== checksum) throw new Error('MIGRATION_CHECKSUM');
            return;
        }
        db.exec(sql);
        db.pragma(`user_version = ${version}`);
        db.prepare('INSERT INTO schema_migrations VALUES (?, ?)').run(version, checksum);
    }).immediate();
}
