import type Database from 'better-sqlite3';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {NextRequest, NextResponse} from 'next/server';
import {authenticate} from './auth';
import {openDatabase} from '../db/connection';

const idValue = z.string().min(1).max(100);
const versionValue = z.number().int().positive().max(Number.MAX_SAFE_INTEGER - 1);
const fields = {
    category: z.string().trim().min(1).max(80),
    content: z.string().trim().min(1).max(2000),
    sourceText: z.string().trim().max(4000),
    factKind: z.enum(['explicit', 'inferred']),
    important: z.boolean(),
    locked: z.boolean()
};
const createSchema = z.object({
    conversationId: idValue, ...fields,
    category: fields.category.default('其他'),
    sourceText: fields.sourceText.default(''),
    factKind: fields.factKind.default('explicit'),
    important: fields.important.default(false),
    locked: fields.locked.default(false)
}).strict();
const updateSchema = z.object({...fields}).partial().extend({version: versionValue}).strict().refine(v => Object.keys(v).length > 1);
const automaticSchema = z.object({
    version: versionValue,
    content: fields.content,
    sourceText: fields.sourceText.optional()
}).strict();

export interface Memory {
    id: string;
    conversationId: string;
    category: string;
    content: string;
    sourceText: string;
    factKind: 'explicit' | 'inferred';
    confirmation: 'pending' | 'confirmed';
    important: boolean;
    locked: boolean;
    status: 'pending' | 'active' | 'conflicted' | 'stale' | 'deleted';
    version: number;
    createdAt: number;
    updatedAt: number
}

type Row = Omit<Memory, 'important' | 'locked'> & { important: number; locked: number };
const columns = 'id,conversation_id AS conversationId,category,content,source_text AS sourceText,fact_kind AS factKind,confirmation,important,locked,status,version,created_at AS createdAt,updated_at AS updatedAt';
const decode = (row: Row): Memory => ({...row, important: !!row.important, locked: !!row.locked});

function ownedConversation(db: Database.Database, user: string, id: string) {
    idValue.parse(id);
    const row = db.prepare('SELECT status FROM conversations WHERE user_id=? AND id=?').get(user, id) as {
        status: string
    } | undefined;
    if (!row) throw new Error('NOT_FOUND');
    if (row.status === 'trashed') throw new Error('CONVERSATION_INACTIVE');
}

export function getMemory(db: Database.Database, user: string, id: string): Memory {
    idValue.parse(id);
    const row = db.prepare(`SELECT ${columns} FROM memories WHERE user_id=? AND id=? AND status!='deleted'`).get(user, id) as Row | undefined;
    if (!row) throw new Error('NOT_FOUND');
    ownedConversation(db, user, row.conversationId);
    return decode(row);
}

export function listMemories(db: Database.Database, user: string, conversationId: string): Memory[] {
    ownedConversation(db, user, conversationId);
    return (db.prepare(`SELECT ${columns} FROM memories WHERE user_id=? AND conversation_id=? AND status!='deleted' ORDER BY updated_at DESC,id LIMIT 200`).all(user, conversationId) as Row[]).map(decode);
}

function snapshot(db: Database.Database, user: string, memory: Memory, actor: 'manual' | 'automatic', reason: string) {
    db.prepare('INSERT INTO memory_versions(user_id,memory_id,version,snapshot_json,actor_type,change_reason,created_at) VALUES (?,?,?,?,?,?,?)').run(user, memory.id, memory.version, JSON.stringify(memory), actor, reason, memory.updatedAt);
}

export function createMemory(db: Database.Database, user: string, input: unknown): Memory {
    const value = createSchema.parse(input);
    return db.transaction(() => {
        ownedConversation(db, user, value.conversationId);
        const count = db.prepare("SELECT count(*) AS n FROM memories WHERE user_id=? AND conversation_id=? AND status!='deleted'").get(user, value.conversationId) as {
            n: number
        };
        if (count.n >= 200) throw new Error('MEMORY_LIMIT');
        const now = Date.now(), pending = value.factKind === 'inferred';
        const memory: Memory = {
            ...value,
            id: randomUUID(),
            confirmation: pending ? 'pending' : 'confirmed',
            status: pending ? 'pending' : 'active',
            version: 1,
            createdAt: now,
            updatedAt: now
        };
        db.prepare('INSERT INTO memories(id,user_id,conversation_id,category,content,source_text,fact_kind,confirmation,important,locked,status,version,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(memory.id, user, memory.conversationId, memory.category, memory.content, memory.sourceText, memory.factKind, memory.confirmation, +memory.important, +memory.locked, memory.status, 1, now, now);
        snapshot(db, user, memory, 'manual', 'create');
        return memory;
    }).immediate();
}

function save(db: Database.Database, user: string, old: Memory, next: Memory, actor: 'manual' | 'automatic', reason: string) {
    const changed = db.prepare(`UPDATE memories SET category=?,content=?,source_text=?,fact_kind=?,confirmation=?,important=?,locked=?,status=?,version=version+1,updated_at=? WHERE user_id=? AND id=? AND version=? AND (?='manual' OR locked=0)`).run(next.category, next.content, next.sourceText, next.factKind, next.confirmation, +next.important, +next.locked, next.status, next.updatedAt, user, old.id, old.version, actor);
    if (!changed.changes) throw new Error('VERSION_CONFLICT');
    snapshot(db, user, next, actor, reason);
    return next;
}

export function updateMemory(db: Database.Database, user: string, id: string, input: unknown, actor: 'manual' | 'automatic' = 'manual'): Memory {
    z.enum(['manual', 'automatic']).parse(actor);
    const value = actor === 'automatic' ? automaticSchema.parse(input) : updateSchema.parse(input);
    return db.transaction(() => {
        const old = getMemory(db, user, id);
        if (old.version !== value.version) throw new Error('VERSION_CONFLICT');
        if (actor === 'automatic' && old.locked) throw new Error('MEMORY_LOCKED');
        const next: Memory = {...old, ...value, version: old.version + 1, updatedAt: Date.now()};
        const meaningChanged = next.content !== old.content || next.sourceText !== old.sourceText || next.factKind !== old.factKind || next.category !== old.category;
        if (actor === 'automatic' || (meaningChanged && (next.factKind === 'inferred' || old.confirmation === 'pending'))) {
            next.confirmation = 'pending';
            next.status = 'pending';
        }
        return save(db, user, old, next, actor, 'update');
    }).immediate();
}

export function confirmMemory(db: Database.Database, user: string, id: string, version: number): Memory {
    versionValue.parse(version);
    return db.transaction(() => {
        const old = getMemory(db, user, id);
        if (old.version !== version) throw new Error('VERSION_CONFLICT');
        if (old.status !== 'pending' || old.confirmation !== 'pending') throw new Error('MEMORY_NOT_PENDING');
        return save(db, user, old, {
            ...old,
            confirmation: 'confirmed',
            status: 'active',
            version: version + 1,
            updatedAt: Date.now()
        }, 'manual', 'confirm');
    }).immediate();
}

export function deleteMemory(db: Database.Database, user: string, id: string, version: number): Memory {
    versionValue.parse(version);
    return db.transaction(() => {
        const old = getMemory(db, user, id);
        if (old.version !== version) throw new Error('VERSION_CONFLICT');
        return save(db, user, old, {
            ...old,
            status: 'deleted',
            version: version + 1,
            updatedAt: Date.now()
        }, 'manual', 'delete');
    }).immediate();
}

function terms(text: string) {
    const result = new Set<string>();
    for (const run of text.normalize('NFKC').toLowerCase().match(/[\p{Script=Han}]+|[\p{L}\p{N}]+/gu) || []) {
        const chars = Array.from(run);
        if (/\p{Script=Han}/u.test(run) && chars.length > 1) {
            for (let i = 0; i < chars.length - 1; i++) result.add(chars[i] + chars[i + 1]);
        } else result.add(run);
    }
    return result;
}

export function retrieveMemories(db: Database.Database, user: string, conversationId: string, query: string): Memory[] {
    z.string().max(8000).parse(query);
    ownedConversation(db, user, conversationId);
    const candidates = (db.prepare(`SELECT ${columns} FROM memories WHERE user_id=? AND conversation_id=? AND confirmation='confirmed' AND status='active' ORDER BY updated_at DESC,id LIMIT 200`).all(user, conversationId) as Row[]).map(decode);
    const wanted = terms(query), now = Date.now();
    const ranked = candidates.map(memory => {
        const found = terms(memory.category + ' ' + memory.content),
            matches = [...wanted].filter(term => found.has(term)).length;
        const score = 0.6 * matches / Math.max(1, wanted.size) + 0.2 * Math.max(0, 1 - (now - memory.updatedAt) / (90 * 86400000)) + 0.2 * Number(memory.important);
        return {memory, matches, score};
    });
    const matching = ranked.filter(item => item.matches > 0);
    const sorted = (matching.length ? matching : ranked).sort((a, b) => b.score - a.score || b.memory.updatedAt - a.memory.updatedAt || a.memory.id.localeCompare(b.memory.id));
    // Conservative UTF-8 byte budget bounds memory text and evidence (excluding metadata).
    let remaining = 2000;
    const result: Memory[] = [];
    for (const {memory} of sorted) {
        const cost = Buffer.byteLength(memory.category + memory.content + memory.sourceText);
        if (cost > remaining) continue;
        remaining -= cost;
        result.push(memory);
        if (result.length === 12) break;
    }
    return result;
}

export async function memoryRequest(req: NextRequest, id?: string) {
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
        const user = identity.user.id;
        if (req.method === 'GET') {
            if (id !== undefined) return reply({data: getMemory(db, user, id)});
            const query = z.object({conversationId: idValue}).strict().parse(Object.fromEntries(req.nextUrl.searchParams));
            return reply({data: listMemories(db, user, query.conversationId)});
        }
        if (Number(req.headers.get('content-length') || 0) > 65536) throw new Error('INPUT_TOO_LARGE');
        if (req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') throw new Error('VALIDATION_ERROR');
        const reader = req.body?.getReader();
        if (!reader) throw new Error('VALIDATION_ERROR');
        const chunks: Uint8Array[] = [];
        let length = 0;
        try {
            while (true) {
                const result = await reader.read();
                if (result.done) break;
                length += result.value.byteLength;
                if (length > 65536) {
                    await reader.cancel();
                    throw new Error('INPUT_TOO_LARGE');
                }
                chunks.push(result.value);
            }
        } finally {
            reader.releaseLock();
        }
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (id === undefined) return reply({data: createMemory(db, user, body)}, 201);
        if (req.method === 'DELETE') {
            const value = z.object({version: versionValue}).strict().parse(body);
            return reply({data: deleteMemory(db, user, id, value.version)});
        }
        if (body?.action === 'confirm') {
            const value = z.object({action: z.literal('confirm'), version: versionValue}).strict().parse(body);
            return reply({data: confirmMemory(db, user, id, value.version)});
        }
        const {action, ...value} = z.object({action: z.literal('update')}).passthrough().parse(body);
        void action;
        return reply({data: updateMemory(db, user, id, value)});
    } catch (error) {
        const code = error instanceof z.ZodError || error instanceof SyntaxError ? 'VALIDATION_ERROR' : error instanceof Error ? error.message : 'INTERNAL_ERROR';
        const statuses: Record<string, number> = {
            VALIDATION_ERROR: 400,
            AUTH_REQUIRED: 401,
            ORIGIN_REJECTED: 403,
            NOT_FOUND: 404,
            VERSION_CONFLICT: 409,
            MEMORY_NOT_PENDING: 409,
            MEMORY_LOCKED: 409,
            MEMORY_LIMIT: 409,
            CONVERSATION_INACTIVE: 409,
            INPUT_TOO_LARGE: 413
        };
        return reply({error: statuses[code] ? code : 'INTERNAL_ERROR'}, statuses[code] || 500);
    } finally {
        db?.close();
    }
}
