import {randomUUID} from 'node:crypto';
import {setTimeout} from 'node:timers/promises';
import {openDatabase} from '../server/db/connection';
import {claim, complete} from '../server/jobs/queue';
import {runGeneration} from '../server/business/generate';
import {SCHEMA_VERSION} from '../server/db/migrate';

async function main() {
    const db = openDatabase();
    const owner = randomUUID();
    let stopping = false;
    const stop = () => {
        stopping = true;
    };
    process.on('SIGTERM', stop);
    process.on('SIGINT', stop);
    try {
        if (db.pragma('user_version', {simple: true}) !== SCHEMA_VERSION) throw new Error('SCHEMA_NOT_READY');
        const pulse = setInterval(() => db.prepare('INSERT INTO worker_heartbeats VALUES (?,?) ON CONFLICT(id) DO UPDATE SET last_seen=excluded.last_seen').run(owner, Date.now()), 10000);
        try {
            while (!stopping) {
                db.prepare('INSERT INTO worker_heartbeats VALUES (?,?) ON CONFLICT(id) DO UPDATE SET last_seen=excluded.last_seen').run(owner, Date.now());
                const job = claim(db, owner);
                if (job) complete(db, job);
                await runGeneration(db, owner);
                await setTimeout(500);
            }
        } finally {
            clearInterval(pulse);
        }
    } finally {
        db.prepare('DELETE FROM worker_heartbeats WHERE id=?').run(owner);
        db.close();
    }
}

main().catch(() => {
    console.error('WORKER_FAILED');
    process.exitCode = 1;
});
