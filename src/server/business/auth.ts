import type Database from 'better-sqlite3';
import {createHash, randomBytes, randomUUID, scrypt, timingSafeEqual} from 'node:crypto';
import {z} from 'zod';

export const credentials = z.object({
    email: z.string().trim().toLowerCase().email().max(254),
    password: z.string().min(12).max(128)
}).strict();
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const token = () => randomBytes(32).toString('hex');

async function derive(password: string, salt: string): Promise<Buffer> {
    return new Promise((resolve, reject) => scrypt(password, salt, 64, {
        N: 32768,
        r: 8,
        p: 1,
        maxmem: 64 * 1024 * 1024
    }, (e, key) => e ? reject(e) : resolve(key)));
}

export interface User {
    id: string;
    email: string
}

export async function register(db: Database.Database, email: string, password: string) {
    const value = credentials.parse({email, password});
    const salt = randomBytes(16).toString('hex');
    const passwordHash = salt + ':' + (await derive(value.password, salt)).toString('hex');
    const id = randomUUID();
    try {
        db.prepare('INSERT INTO users VALUES (?,?,?,?)').run(id, value.email, passwordHash, Date.now());
    } catch (e) {
        if ((e as { code: string }).code === 'SQLITE_CONSTRAINT_UNIQUE') throw new Error('EMAIL_EXISTS');
        throw e;
    }
    return {id, email: value.email};
}

export async function login(db: Database.Database, email: string, password: string) {
    const user = db.prepare('SELECT * FROM users WHERE email=?').get(email.trim().toLowerCase()) as (User & {
        password_hash: string
    }) | undefined;
    const [salt, expected] = (user?.password_hash || 'dummy:' + Buffer.alloc(64).toString('hex')).split(':');
    const actual = await derive(password, salt);
    if (!user || !timingSafeEqual(actual, Buffer.from(expected, 'hex'))) throw new Error('INVALID_CREDENTIALS');
    const access = token(), refresh = token(), sessionId = randomUUID();
    db.prepare('INSERT INTO sessions VALUES (?,?,?,?,?,?,0)').run(sessionId, user.id, hash(access), hash(refresh), Date.now() + 600000, Date.now() + 30 * 86400000);
    return {access, refresh, sessionId, user: {id: user.id, email: user.email}};
}

export function authenticate(db: Database.Database, access: string) {
    const row = db.prepare('SELECT s.id AS sessionId,u.id,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE access_hash=? AND revoked=0 AND access_expires>? AND expires_at>?').get(hash(access), Date.now(), Date.now()) as (User & {
        sessionId: string
    }) | undefined;
    return row ? {sessionId: row.sessionId, user: {id: row.id, email: row.email}} : null;
}

export function rotate(db: Database.Database, refresh: string) {
    const result = db.transaction(() => {
        const used = db.prepare('SELECT session_id FROM used_refresh WHERE hash=?').get(hash(refresh)) as {
            session_id: string
        } | undefined;
        if (used) {
            revoke(db, used.session_id);
            return null;
        }
        const row = db.prepare('SELECT * FROM sessions WHERE refresh_hash=? AND revoked=0 AND expires_at>?').get(hash(refresh), Date.now()) as {
            id: string
        } | undefined;
        if (!row) return null;
        const access = token(), next = token();
        db.prepare('INSERT INTO used_refresh VALUES (?,?)').run(hash(refresh), row.id);
        db.prepare('UPDATE sessions SET access_hash=?,refresh_hash=?,access_expires=? WHERE id=?').run(hash(access), hash(next), Date.now() + 600000, row.id);
        return {access, refresh: next, sessionId: row.id};
    }).immediate();
    if (!result) throw new Error('AUTH_REQUIRED');
    return result;
}

export function revoke(db: Database.Database, id: string) {
    db.prepare('UPDATE sessions SET revoked=1 WHERE id=?').run(id);
}

export function throttle(db: Database.Database, key: string, limit = 10) {
    const now = Date.now();
    const row = db.prepare('INSERT INTO auth_limits VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN reset_at<=? THEN 1 ELSE count+1 END,reset_at=CASE WHEN reset_at<=? THEN excluded.reset_at ELSE reset_at END RETURNING count').get(hash(key), now + 900000, now, now) as {
        count: number
    };
    if (row.count > limit) throw new Error('RATE_LIMITED');
}
