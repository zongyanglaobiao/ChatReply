import type Database from 'better-sqlite3';
import {randomUUID} from 'node:crypto';

export interface Job {
    id: string;
    lease_owner: string;
    lease_until: number;
    fence: number
}

export function enqueue(db: Database.Database, key: string) {
    db.prepare("INSERT INTO jobs(id,idempotency_key,kind,status,created_at) VALUES (?,?,'probe','queued',?) ON CONFLICT(idempotency_key) DO NOTHING").run(randomUUID(), key, Date.now());
    return (db.prepare('SELECT id FROM jobs WHERE idempotency_key=?').get(key) as { id: string }).id;
}

export function claim(db: Database.Database, owner: string, now = Date.now()): Job | undefined {
    return db.transaction(() => {
        const job = db.prepare("SELECT id FROM jobs WHERE status='queued' OR (status='running' AND lease_until<=?) ORDER BY created_at,id LIMIT 1").get(now) as {
            id: string
        } | undefined;
        if (!job) return undefined;
        return db.prepare("UPDATE jobs SET status='running',lease_owner=?,lease_until=?,fence=fence+1 WHERE id=? RETURNING id,lease_owner,lease_until,fence").get(owner, now + 60000, job.id) as Job;
    }).immediate();
}

export function complete(db: Database.Database, job: Job, now = Date.now()) {
    return db.prepare("UPDATE jobs SET status='succeeded' WHERE id=? AND lease_owner=? AND fence=? AND status='running' AND lease_until>?").run(job.id, job.lease_owner, job.fence, now).changes === 1;
}

export function heartbeat(db: Database.Database, job: Job, now = Date.now()) {
    return db.prepare("UPDATE jobs SET lease_until=? WHERE id=? AND lease_owner=? AND fence=? AND status='running' AND lease_until>?").run(now + 60000, job.id, job.lease_owner, job.fence, now).changes === 1;
}
