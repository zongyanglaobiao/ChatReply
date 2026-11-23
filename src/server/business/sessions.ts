import type Database from 'better-sqlite3';
import {NextRequest, NextResponse} from 'next/server';
import {authenticate} from './auth';
import {openDatabase} from '../db/connection';

export interface Session {
    id: string;
    current: boolean;
    expiresAt: number
}

export function listSessions(db: Database.Database, user: string, currentId: string): Session[] {
    const rows = db.prepare('SELECT id,expires_at AS expiresAt FROM sessions WHERE user_id=? AND revoked=0 AND expires_at>? ORDER BY id').all(user, Date.now()) as {
        id: string;
        expiresAt: number
    }[];
    return rows.map(row => ({
        ...row,
        current: row.id === currentId
    })).sort((a, b) => Number(b.current) - Number(a.current));
}

export function revokeSession(db: Database.Database, user: string, id: string) {
    const result = db.prepare('UPDATE sessions SET revoked=1 WHERE user_id=? AND id=?').run(user, id);
    if (!result.changes) throw new Error('NOT_FOUND');
}

export function sessionRequest(req: NextRequest, id?: string) {
    let db: Database.Database | undefined;
    const reply = (data: unknown, status = 200) => NextResponse.json(data, {
        status,
        headers: {'Cache-Control': 'no-store'}
    });
    try {
        const origin = req.headers.get('origin'), expected = process.env.PUBLIC_ORIGIN || req.nextUrl.origin;
        if ((origin && origin !== expected) || req.headers.get('sec-fetch-site') === 'cross-site' || (req.method !== 'GET' && (origin !== expected || req.headers.get('x-chatreply') !== '1'))) throw new Error('ORIGIN_REJECTED');
        db = openDatabase();
        const identity = authenticate(db, req.cookies.get('access')?.value || '');
        if (!identity) throw new Error('AUTH_REQUIRED');
        if (req.method === 'GET') return reply({data: listSessions(db, identity.user.id, identity.sessionId)});
        if (req.method !== 'DELETE' || !id) throw new Error('NOT_FOUND');
        revokeSession(db, identity.user.id, id);
        const current = id === identity.sessionId, response = reply({data: {revoked: true, current}});
        if (current) {
            response.cookies.set('access', '', {path: '/', maxAge: 0});
            response.cookies.set('refresh', '', {path: '/api/v1/auth', maxAge: 0});
        }
        return response;
    } catch (error) {
        const code = error instanceof Error ? error.message : 'INTERNAL_ERROR';
        const statuses: Record<string, number> = {AUTH_REQUIRED: 401, ORIGIN_REJECTED: 403, NOT_FOUND: 404};
        return reply({error: statuses[code] ? code : 'INTERNAL_ERROR'}, statuses[code] || 500);
    } finally {
        db?.close();
    }
}
