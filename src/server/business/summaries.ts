import type Database from 'better-sqlite3';
import {createHash, randomUUID} from 'node:crypto';
import {z} from 'zod';
import {NextRequest, NextResponse} from 'next/server';
import {authenticate} from './auth';
import {openDatabase} from '../db/connection';

// Manual drafts only. AI automatic compression and scheduling remain unimplemented.
const idValue = z.string().min(1).max(100);
const versionValue = z.number().int().positive().max(Number.MAX_SAFE_INTEGER - 1);
const createSchema = z.object({
    conversationId: idValue,
    startMessageId: idValue,
    endMessageId: idValue,
    content: z.string().trim().min(1).max(6000)
}).strict();

export interface Summary {
    id: string;
    conversationId: string;
    status: 'draft' | 'active' | 'superseded' | 'invalid';
    version: number;
    content: string;
    parentSummaryIds: string[];
    sourceRevisionHash: string;
    sourceIds: string[];
    tokenEstimate: number;
    createdAt: number;
    updatedAt: number
}

export interface SummaryMessage {
    id: string;
    seq: number;
    revision: number;
    role: string;
    content: string
}

type Row = Omit<Summary, 'sourceIds' | 'parentSummaryIds'> & { parentSummaryIdsJson: string };
type Source = { id: string; revision: number; seq: number };
const columns = 'id,conversation_id AS conversationId,status,version,content,parent_summary_ids_json AS parentSummaryIdsJson,source_revision_hash AS sourceRevisionHash,token_estimate AS tokenEstimate,created_at AS createdAt,updated_at AS updatedAt';
const messageColumns = 'id,rowid AS seq,revision,role,content';
const fingerprint = (messages: SummaryMessage[]) => createHash('sha256').update(JSON.stringify(messages.map(m => [m.id, m.revision, m.seq, m.role, m.content]))).digest('hex');

function ownedConversation(db: Database.Database, user: string, id: string) {
    idValue.parse(id);
    const row = db.prepare('SELECT status FROM conversations WHERE user_id=? AND id=?').get(user, id) as {
        status: string
    } | undefined;
    if (!row) throw new Error('NOT_FOUND');
    if (row.status === 'trashed') throw new Error('CONVERSATION_INACTIVE');
}

export function listSummaryMessages(db: Database.Database, user: string, conversationId: string, after = 0): SummaryMessage[] {
    ownedConversation(db, user, conversationId);
    z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).parse(after);
    return db.prepare(`SELECT ${messageColumns} FROM messages WHERE user_id=? AND conversation_id=? AND rowid>? ORDER BY rowid LIMIT 100`).all(user, conversationId, after) as SummaryMessage[];
}

function decode(db: Database.Database, user: string, row: Row): Summary {
    const sources = db.prepare('SELECT message_id AS id,message_revision AS revision,message_seq AS seq FROM summary_sources WHERE user_id=? AND summary_id=? ORDER BY message_seq').all(user, row.id) as Source[];
    const {parentSummaryIdsJson, ...summary} = row;
    // Re-read the complete range, catching missing, edited, moved or inserted sources.
    const current = sources.length ? db.prepare(`SELECT ${messageColumns} FROM messages WHERE user_id=? AND conversation_id=? AND rowid BETWEEN ? AND ? ORDER BY rowid`).all(user, row.conversationId, sources[0].seq, sources[sources.length - 1].seq) as SummaryMessage[] : [];
    const valid = sources.length > 0 && sources.length === current.length && sources.every((source, i) => source.id === current[i].id && source.revision === current[i].revision) && fingerprint(current) === row.sourceRevisionHash;
    return {
        ...summary,
        status: !valid && (row.status === 'draft' || row.status === 'active') ? 'invalid' : row.status,
        parentSummaryIds: JSON.parse(parentSummaryIdsJson),
        sourceIds: sources.map(s => s.id)
    };
}

export function getSummary(db: Database.Database, user: string, id: string): Summary {
    idValue.parse(id);
    return db.transaction(() => {
        const row = db.prepare(`SELECT ${columns} FROM summaries WHERE user_id=? AND id=?`).get(user, id) as Row | undefined;
        if (!row) throw new Error('NOT_FOUND');
        ownedConversation(db, user, row.conversationId);
        return decode(db, user, row);
    })();
}

export function listSummaries(db: Database.Database, user: string, conversationId: string): Summary[] {
    return db.transaction(() => {
        ownedConversation(db, user, conversationId);
        return (db.prepare(`SELECT ${columns} FROM summaries WHERE user_id=? AND conversation_id=? ORDER BY created_at DESC,id`).all(user, conversationId) as Row[]).map(row => decode(db, user, row));
    })();
}

export function retrieveSummaries(db: Database.Database, user: string, conversationId: string): Summary[] {
    return listSummaries(db, user, conversationId).filter(summary => summary.status === 'active');
}

export function createSummary(db: Database.Database, user: string, input: unknown): Summary {
    const value = createSchema.parse(input);
    return db.transaction(() => {
        ownedConversation(db, user, value.conversationId);
        const find = db.prepare('SELECT rowid AS seq FROM messages WHERE user_id=? AND conversation_id=? AND id=?');
        const start = find.get(user, value.conversationId, value.startMessageId) as { seq: number } | undefined,
            end = find.get(user, value.conversationId, value.endMessageId) as { seq: number } | undefined;
        if (!start || !end) throw new Error('NOT_FOUND');
        if (start.seq > end.seq) throw new Error('INVALID_RANGE');
        const messages = db.prepare(`SELECT ${messageColumns} FROM messages WHERE user_id=? AND conversation_id=? AND rowid BETWEEN ? AND ? ORDER BY rowid LIMIT 201`).all(user, value.conversationId, start.seq, end.seq) as SummaryMessage[];
        if (messages.length > 200) throw new Error('SUMMARY_RANGE_LIMIT');
        const count = db.prepare('SELECT count(*) AS n FROM summaries WHERE user_id=? AND conversation_id=?').get(user, value.conversationId) as {
            n: number
        };
        if (count.n >= 200) throw new Error('SUMMARY_LIMIT');
        const id = randomUUID(), now = Date.now();
        db.prepare('INSERT INTO summaries(id,user_id,conversation_id,content,source_revision_hash,token_estimate,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)').run(id, user, value.conversationId, value.content, fingerprint(messages), Buffer.byteLength(value.content), now, now);
        const insert = db.prepare('INSERT INTO summary_sources(user_id,summary_id,message_id,message_revision,message_seq) VALUES (?,?,?,?,?)');
        for (const message of messages) insert.run(user, id, message.id, message.revision, message.seq);
        return getSummary(db, user, id);
    }).immediate();
}

export function confirmSummary(db: Database.Database, user: string, id: string, version: number): Summary {
    versionValue.parse(version);
    return db.transaction(() => {
        const draft = getSummary(db, user, id);
        if (draft.version !== version) throw new Error('VERSION_CONFLICT');
        if (draft.status === 'invalid') throw new Error('SOURCE_CHANGED');
        if (draft.status !== 'draft') throw new Error('SUMMARY_NOT_DRAFT');
        const ids = new Set(draft.sourceIds), parents: string[] = [];
        for (const active of retrieveSummaries(db, user, draft.conversationId)) {
            if (!active.sourceIds.some(source => ids.has(source))) continue;
            if (!active.sourceIds.every(source => ids.has(source))) throw new Error('SUMMARY_OVERLAP');
            parents.push(active.id);
        }
        const now = Date.now();
        for (const parent of parents) db.prepare("UPDATE summaries SET status='superseded',version=version+1,updated_at=? WHERE user_id=? AND id=? AND status='active'").run(now, user, parent);
        db.prepare("UPDATE summaries SET status='active',version=version+1,parent_summary_ids_json=?,updated_at=? WHERE user_id=? AND id=? AND version=?").run(JSON.stringify(parents), now, user, id, version);
        return getSummary(db, user, id);
    }).immediate();
}

export async function summaryRequest(req: NextRequest, id?: string) {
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
            if (id !== undefined) return reply({data: getSummary(db, user, id)});
            const query = z.object({
                conversationId: idValue,
                view: z.enum(['summaries', 'messages']).default('summaries'),
                after: z.coerce.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).default(0)
            }).strict().parse(Object.fromEntries(req.nextUrl.searchParams));
            return reply({data: query.view === 'messages' ? listSummaryMessages(db, user, query.conversationId, query.after) : listSummaries(db, user, query.conversationId)});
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
        if (id === undefined && req.method === 'POST') return reply({data: createSummary(db, user, body)}, 201);
        if (id !== undefined && req.method === 'PATCH') {
            const value = z.object({action: z.literal('confirm'), version: versionValue}).strict().parse(body);
            return reply({data: confirmSummary(db, user, id, value.version)});
        }
        return reply({error: 'METHOD_NOT_ALLOWED'}, 405);
    } catch (error) {
        const code = error instanceof z.ZodError || error instanceof SyntaxError ? 'VALIDATION_ERROR' : error instanceof Error ? error.message : 'INTERNAL_ERROR';
        const statuses: Record<string, number> = {
            VALIDATION_ERROR: 400,
            AUTH_REQUIRED: 401,
            ORIGIN_REJECTED: 403,
            NOT_FOUND: 404,
            VERSION_CONFLICT: 409,
            CONVERSATION_INACTIVE: 409,
            INVALID_RANGE: 400,
            SOURCE_CHANGED: 409,
            SUMMARY_NOT_DRAFT: 409,
            SUMMARY_OVERLAP: 409,
            SUMMARY_RANGE_LIMIT: 400,
            SUMMARY_LIMIT: 409,
            INPUT_TOO_LARGE: 413
        };
        return reply({error: statuses[code] ? code : 'INTERNAL_ERROR'}, statuses[code] || 500);
    } finally {
        db?.close();
    }
}
