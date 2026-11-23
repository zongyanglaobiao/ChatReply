import type Database from 'better-sqlite3';
import {SCHEMA_VERSION} from './db/migrate';

export function readiness(db: Database.Database, now = Date.now()) {
    if (db.pragma('user_version', {simple: true}) !== SCHEMA_VERSION) return false;
    return !!db.prepare('SELECT id FROM worker_heartbeats WHERE last_seen>? LIMIT 1').get(now - 60000);
}
