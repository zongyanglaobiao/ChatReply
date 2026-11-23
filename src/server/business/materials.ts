import type Database from 'better-sqlite3';
import {createHash, randomUUID} from 'node:crypto';
import {z} from 'zod';
import {NextRequest, NextResponse} from 'next/server';
import {authenticate} from './auth';
import {openDatabase} from '../db/connection';

// Partial text-paste foundation only. No files, URL fetching, AI or background jobs.
const idValue = z.string().min(1).max(100);
const senderValue = z.enum(['self', 'counterpart', 'unknown']);
const createSchema = z.object({
    name: z.string().trim().min(1).max(160),
    format: z.enum(['txt', 'md']),
    text: z.string().min(1).max(100000).refine(text => text.trim().length > 0)
}).strict();
const importSchema = z.object({
    conversationId: idValue,
    confirmed: z.literal(true),
    senderMapping: z.record(z.string().max(100000), senderValue),
    acceptUnknown: z.boolean().default(false)
}).strict();
export type MaterialSender = z.infer<typeof senderValue>;

export interface MaterialLine {
    rowIndex: number;
    originalContent: string;
    originalSender: string;
    originalTime: string | null;
    occurredAt: number | null;
    sender: MaterialSender;
    content: string
}

export interface MaterialSummary {
    id: string;
    name: string;
    sourceType: 'text_paste';
    format: 'txt' | 'md';
    sha256: string;
    characterCount: number;
    parserVersion: string;
    status: 'ready' | 'deleted';
    createdAt: number;
    deletedAt: number | null
}

export interface MaterialDetail extends MaterialSummary {
    text: string | null;
    lines: MaterialLine[]
}

const columns = 'id,name,source_type AS sourceType,format,sha256,character_count AS characterCount,parser_version AS parserVersion,status,created_at AS createdAt,deleted_at AS deletedAt';

function parseLines(text: string): MaterialLine[] {
    return text.split(/\r\n|\n|\r/).flatMap((originalContent, rowIndex) => {
        if (!originalContent.trim()) return [];
        let content = originalContent, originalTime: string | null = null, occurredAt: number | null = null;
        const time = content.match(/^\[([^\]]+)\]\s*/);
        if (time) {
            originalTime = time[1];
            content = content.slice(time[0].length);
            // Only explicit ISO offsets are interpreted; ambiguous local times stay raw.
            if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(originalTime)) {
                const parsed = Date.parse(originalTime);
                if (Number.isFinite(parsed)) occurredAt = parsed;
            }
        }
        const speaker = content.match(/^([^:：]{1,80})[:：]\s*/);
        const originalSender = speaker ? speaker[1].trim() : '';
        if (speaker) content = content.slice(speaker[0].length);
        // Do not discard malformed or sender-only lines.
        if (!content.trim()) content = originalContent;
        const sender: MaterialSender = /^(我|自己|self|me)$/i.test(originalSender) ? 'self' : /^(对方|counterpart)$/i.test(originalSender) ? 'counterpart' : 'unknown';
        return [{rowIndex, originalContent, originalSender, originalTime, occurredAt, sender, content}];
    });
}

export function getMaterial(db: Database.Database, user: string, id: string): MaterialDetail {
    idValue.parse(id);
    const row = db.prepare(`SELECT ${columns},text,parsed_json FROM materials WHERE user_id=? AND id=?`).get(user, id) as (MaterialSummary & {
        text: string | null;
        parsed_json: string | null
    }) | undefined;
    if (!row) throw new Error('NOT_FOUND');
    const {parsed_json, ...material} = row;
    return {...material, lines: parsed_json ? JSON.parse(parsed_json) as MaterialLine[] : []};
}

export function listMaterials(db: Database.Database, user: string, input: unknown = {}) {
    const value = z.object({
        limit: z.coerce.number().int().min(1).max(50).default(20),
        after: idValue.optional()
    }).strict().parse(input);
    const rows = db.prepare(`SELECT ${columns} FROM materials WHERE user_id=? AND status='ready' AND id>? ORDER BY id LIMIT ?`).all(user, value.after || '', value.limit + 1) as MaterialSummary[];
    return {items: rows.slice(0, value.limit), nextCursor: rows.length > value.limit ? rows[value.limit - 1].id : null};
}

export function createMaterial(db: Database.Database, user: string, input: unknown) {
    const value = createSchema.parse(input), sha256 = createHash('sha256').update(value.text).digest('hex');
    return db.transaction(() => {
        const prior = db.prepare("SELECT id FROM materials WHERE user_id=? AND sha256=? AND status='ready'").get(user, sha256) as {
            id: string
        } | undefined;
        if (prior) return {...getMaterial(db, user, prior.id), reused: true};
        const id = randomUUID();
        db.prepare("INSERT INTO materials(id,user_id,name,format,sha256,character_count,text,parsed_json,parser_version,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,'ready',?)")
            .run(id, user, value.name, value.format, sha256, value.text.length, value.text, JSON.stringify(parseLines(value.text)), 'text-lines-v1', Date.now());
        return {...getMaterial(db, user, id), reused: false};
    }).immediate();
}

export function deleteMaterial(db: Database.Database, user: string, id: string) {
    return db.transaction(() => {
        getMaterial(db, user, id);
        db.prepare("UPDATE materials SET status='deleted',text=NULL,parsed_json=NULL,name='已删除来源',deleted_at=? WHERE user_id=? AND id=? AND status='ready'").run(Date.now(), user, id);
        return getMaterial(db, user, id);
    }).immediate();
}

export function importMaterial(db: Database.Database, user: string, id: string, input: unknown) {
    const value = importSchema.parse(input);
    return db.transaction(() => {
        const material = getMaterial(db, user, id);
        if (material.status === 'deleted') throw new Error('SOURCE_DELETED');
        const conversation = db.prepare('SELECT status FROM conversations WHERE user_id=? AND id=?').get(user, value.conversationId) as {
            status: string
        } | undefined;
        if (!conversation) throw new Error('NOT_FOUND');
        if (conversation.status !== 'active') throw new Error('CONVERSATION_INACTIVE');
        const names = new Set(material.lines.map(line => line.originalSender));
        if (Object.keys(value.senderMapping).some(name => !names.has(name))) throw new Error('VALIDATION_ERROR');
        const senders = material.lines.map(line => Object.hasOwn(value.senderMapping, line.originalSender) ? value.senderMapping[line.originalSender] : line.sender);
        if (senders.includes('unknown') && !value.acceptUnknown) throw new Error('UNKNOWN_SENDER');
        const mapping = JSON.stringify(senders);
        const prior = db.prepare('SELECT id,message_count AS messageCount,mapping_json FROM material_imports WHERE user_id=? AND source_id=? AND conversation_id=?').get(user, id, value.conversationId) as {
            id: string;
            messageCount: number;
            mapping_json: string
        } | undefined;
        if (prior) {
            if (prior.mapping_json !== mapping) throw new Error('IMPORT_CONFLICT');
            return {id: prior.id, messageCount: prior.messageCount, reused: true};
        }
        const batch = randomUUID(), now = Date.now();
        db.prepare('INSERT INTO material_imports(id,user_id,source_id,conversation_id,mapping_json,message_count,confirmed_at) VALUES (?,?,?,?,?,?,?)').run(batch, user, id, value.conversationId, mapping, material.lines.length, now);
        const insertMessage = db.prepare('INSERT INTO messages(id,user_id,conversation_id,generation_id,role,content,created_at) VALUES (?,?,?,NULL,?,?,?)');
        const insertItem = db.prepare('INSERT INTO material_import_items(user_id,import_id,row_index,message_id,sender,occurred_at) VALUES (?,?,?,?,?,?)');
        material.lines.forEach((line, index) => {
            const messageId = randomUUID(), sender = senders[index];
            // Preserve real-world sender identity; never label imported text as AI output.
            insertMessage.run(messageId, user, value.conversationId, sender === 'self' ? 'sent' : sender, line.content, now);
            insertItem.run(user, batch, line.rowIndex, messageId, sender, line.occurredAt);
        });
        db.prepare('UPDATE conversations SET updated_at=? WHERE user_id=? AND id=?').run(now, user, value.conversationId);
        return {id: batch, messageCount: material.lines.length, reused: false};
    }).immediate();
}

export async function materialRequest(req: NextRequest, id?: string) {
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
        if (id !== undefined) idValue.parse(id);
        if (req.method === 'GET') return reply({data: id === undefined ? listMaterials(db, identity.user.id, Object.fromEntries(req.nextUrl.searchParams)) : getMaterial(db, identity.user.id, id)});
        if (req.method === 'DELETE' && id !== undefined) return reply({data: deleteMaterial(db, identity.user.id, id)});
        // Allows 100k UTF-16 code units even when JSON escapes every character.
        const maxBytes = 1024 * 1024;
        if (Number(req.headers.get('content-length') || 0) > maxBytes) throw new Error('INPUT_TOO_LARGE');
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
                if (length > maxBytes) {
                    await reader.cancel();
                    throw new Error('INPUT_TOO_LARGE');
                }
                chunks.push(result.value);
            }
        } finally {
            reader.releaseLock();
        }
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        return reply({data: id === undefined ? createMaterial(db, identity.user.id, body) : importMaterial(db, identity.user.id, id, body)}, id === undefined ? 201 : 200);
    } catch (error) {
        const code = error instanceof z.ZodError || error instanceof SyntaxError ? 'VALIDATION_ERROR' : error instanceof Error ? error.message : 'INTERNAL_ERROR';
        const statuses: Record<string, number> = {
            VALIDATION_ERROR: 400,
            AUTH_REQUIRED: 401,
            ORIGIN_REJECTED: 403,
            NOT_FOUND: 404,
            INPUT_TOO_LARGE: 413,
            SOURCE_DELETED: 409,
            CONVERSATION_INACTIVE: 409,
            UNKNOWN_SENDER: 409,
            IMPORT_CONFLICT: 409
        };
        return reply({error: statuses[code] ? code : 'INTERNAL_ERROR'}, statuses[code] || 500);
    } finally {
        db?.close();
    }
}
