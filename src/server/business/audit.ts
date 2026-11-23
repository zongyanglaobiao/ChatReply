import type Database from 'better-sqlite3';
import {randomUUID} from 'node:crypto';

export function startCall(db: Database.Database, user: string, generation: string, model: string, manifest: unknown) {
    const id = randomUUID();
    db.prepare('INSERT INTO ai_calls(id,user_id,generation_id,model,status,created_at,context_manifest_json) VALUES (?,?,?,?,?,?,?)').run(id, user, generation, model, 'running', Date.now(), JSON.stringify(manifest));
    return id;
}

export function endCall(db: Database.Database, id: string, status: string, usage: unknown, error: string | null = null) {
    db.prepare('UPDATE ai_calls SET status=?,completed_at=?,usage_json=?,error_code=? WHERE id=?').run(status, Date.now(), JSON.stringify(usage), error, id);
}

export function listCalls(db: Database.Database, user: string) {
    return db.prepare('SELECT id,generation_id,model,status,created_at,completed_at,error_code,usage_json,context_manifest_json FROM ai_calls WHERE user_id=? ORDER BY created_at DESC LIMIT 100').all(user);
}
