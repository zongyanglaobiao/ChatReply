import type Database from 'better-sqlite3';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {NextRequest, NextResponse} from 'next/server';
import {authenticate} from './auth';
import {openDatabase} from '../db/connection';

const idValue = z.string().min(1).max(100);
const nameValue = z.string().trim().min(1).max(80);
const dimensionSchema = z.object({
    key: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/), label: z.string().trim().min(1).max(80),
    value: z.string().trim().min(1).max(2000), enabled: z.boolean(), factKind: z.enum(['explicit', 'inferred']),
    confirmation: z.enum(['pending', 'confirmed']), evidenceIds: z.array(idValue).max(20),
}).strict();
const dimensionsSchema = z.array(dimensionSchema).max(50).refine(items => new Set(items.map(d => d.key)).size === items.length)
    .refine(items => Buffer.byteLength(JSON.stringify(items)) <= 32768);
export type ProfileDimension = z.infer<typeof dimensionSchema>;
const createSchema = z.object({kind: z.enum(['self', 'object']), name: nameValue}).strict();
const revisionValue = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const mutationSchema = z.discriminatedUnion('action', [
    z.object({action: z.literal('saveDraft'), revision: revisionValue, dimensions: dimensionsSchema}).strict(),
    z.object({action: z.literal('confirm'), revision: revisionValue, draftId: idValue}).strict(),
    z.object({action: z.literal('reject'), revision: revisionValue, draftId: idValue}).strict(),
    z.object({action: z.literal('rename'), revision: revisionValue, name: nameValue}).strict(),
    z.object({action: z.literal('link'), revision: revisionValue, conversationId: idValue}).strict(),
    z.object({action: z.literal('unlink'), revision: revisionValue, conversationId: idValue}).strict(),
]);

interface ProfileRow {
    id: string;
    kind: 'self' | 'object';
    name: string;
    currentVersion: number;
    revision: number
}

interface DraftRow {
    id: string;
    baseVersion: number;
    proposed_json: string;
    status: 'pending' | 'confirmed' | 'rejected' | 'stale';
    createdAt: number
}

interface VersionRow {
    version: number;
    dimensions_json: string;
    acceptedBy: string;
    draftId: string | null;
    createdAt: number
}

function profile(db: Database.Database, user: string, id: string) {
    idValue.parse(id);
    const row = db.prepare('SELECT id,kind,name,current_version AS currentVersion,revision FROM profiles WHERE user_id=? AND id=?').get(user, id) as ProfileRow | undefined;
    if (!row) throw new Error('NOT_FOUND');
    return row;
}

export function createProfile(db: Database.Database, user: string, input: unknown) {
    const value = createSchema.parse(input);
    return db.transaction(() => {
        if (value.kind === 'self' && db.prepare("SELECT id FROM profiles WHERE user_id=? AND kind='self'").get(user)) throw new Error('SELF_EXISTS');
        const id = randomUUID(), now = Date.now();
        db.prepare('INSERT INTO profiles(id,user_id,kind,name,created_at) VALUES (?,?,?,?,?)').run(id, user, value.kind, value.name, now);
        if (value.kind === 'self') db.prepare('INSERT INTO self_profile_links VALUES (?,?)').run(user, id);
        db.prepare('INSERT INTO profile_versions VALUES (?,?,?,?,?,?,?)').run(user, id, 1, '[]', user, null, now);
        return getProfile(db, user, id);
    }).immediate();
}

export function listProfiles(db: Database.Database, user: string, input: unknown = {}) {
    const value = z.object({
        limit: z.coerce.number().int().min(1).max(50).default(20),
        after: idValue.optional(),
        kind: z.enum(['self', 'object']).optional()
    }).strict().parse(input);
    const rows = db.prepare('SELECT id,kind,name,current_version AS currentVersion,revision FROM profiles WHERE user_id=? AND id>? AND (? IS NULL OR kind=?) ORDER BY id LIMIT ?').all(user, value.after || '', value.kind || null, value.kind || null, value.limit + 1) as ProfileRow[];
    return {items: rows.slice(0, value.limit), nextCursor: rows.length > value.limit ? rows[value.limit - 1].id : null};
}

export function getProfile(db: Database.Database, user: string, id: string, input: unknown = {}) {
    const value = z.object({beforeVersion: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional()}).strict().parse(input);
    const p = profile(db, user, id);
    const current = db.prepare('SELECT dimensions_json FROM profile_versions WHERE profile_id=? AND version=?').get(id, p.currentVersion) as {
        dimensions_json: string
    };
    const rows = db.prepare('SELECT version,dimensions_json,accepted_by AS acceptedBy,draft_id AS draftId,created_at AS createdAt FROM profile_versions WHERE profile_id=? AND version<? ORDER BY version DESC LIMIT 21').all(id, value.beforeVersion ?? Number.MAX_SAFE_INTEGER) as VersionRow[];
    const drafts = db.prepare("SELECT id,base_version AS baseVersion,proposed_json,status,created_at AS createdAt FROM profile_drafts WHERE user_id=? AND profile_id=? ORDER BY (status='pending') DESC,rowid DESC LIMIT 20").all(user, id) as DraftRow[];
    const links = db.prepare('SELECT conversation_id AS id FROM conversation_profile_links WHERE user_id=? AND profile_id=? ORDER BY conversation_id LIMIT 101').all(user, id) as {
        id: string
    }[];
    return {
        ...p, dimensions: JSON.parse(current.dimensions_json) as ProfileDimension[],
        versions: rows.slice(0, 20).map(({dimensions_json, ...v}) => ({
            ...v,
            dimensions: JSON.parse(dimensions_json) as ProfileDimension[]
        })),
        nextVersionCursor: rows.length > 20 ? rows[19].version : null,
        drafts: drafts.map(({proposed_json, ...d}) => ({
            ...d,
            dimensions: JSON.parse(proposed_json) as ProfileDimension[]
        })),
        conversationIds: links.slice(0, 100).map(l => l.id), linksTruncated: links.length > 100
    };
}

function checkEvidence(db: Database.Database, user: string, dimensions: ProfileDimension[]) {
    for (const id of new Set(dimensions.flatMap(d => d.evidenceIds))) {
        const row = db.prepare("SELECT m.id FROM messages m JOIN conversations c ON c.id=m.conversation_id AND c.user_id=m.user_id WHERE m.id=? AND m.user_id=? AND c.status!='trashed' AND m.role IN ('user','sent')").get(id, user);
        if (!row) throw new Error('NOT_FOUND');
    }
}

export function mutateProfile(db: Database.Database, user: string, id: string, input: unknown) {
    const value = mutationSchema.parse(input);
    return db.transaction(() => {
        const p = profile(db, user, id);
        if (p.revision !== value.revision) throw new Error('REVISION_CONFLICT');
        if (value.action === 'saveDraft') {
            checkEvidence(db, user, value.dimensions);
            const pending = db.prepare("SELECT count(*) AS n FROM profile_drafts WHERE profile_id=? AND status='pending'").get(id) as {
                n: number
            };
            if (pending.n >= 10) throw new Error('DRAFT_LIMIT');
            const dimensions = value.dimensions.map(d => ({...d, confirmation: 'pending'}));
            db.prepare('INSERT INTO profile_drafts VALUES (?,?,?,?,?,?,?)').run(randomUUID(), user, id, p.currentVersion, JSON.stringify(dimensions), 'pending', Date.now());
        } else if (value.action === 'confirm' || value.action === 'reject') {
            const draft = db.prepare('SELECT id,base_version AS baseVersion,proposed_json,status,created_at AS createdAt FROM profile_drafts WHERE id=? AND profile_id=? AND user_id=?').get(value.draftId, id, user) as DraftRow | undefined;
            if (!draft) throw new Error('NOT_FOUND');
            if (draft.status !== 'pending') throw new Error('DRAFT_NOT_PENDING');
            if (draft.baseVersion !== p.currentVersion) throw new Error('REVISION_CONFLICT');
            if (value.action === 'confirm') {
                const dimensions = dimensionsSchema.parse(JSON.parse(draft.proposed_json));
                checkEvidence(db, user, dimensions);
                const accepted = dimensions.map(d => ({...d, confirmation: 'confirmed'})),
                    version = p.currentVersion + 1, now = Date.now();
                const old = getProfile(db, user, id).dimensions.find(d => d.key === 'relationship') ?? null;
                const next = accepted.find(d => d.key === 'relationship') ?? null;
                db.prepare('INSERT INTO profile_versions VALUES (?,?,?,?,?,?,?)').run(user, id, version, JSON.stringify(accepted), user, draft.id, now);
                if (JSON.stringify(old) !== JSON.stringify(next)) db.prepare('INSERT INTO relationship_history VALUES (?,?,?,?,?,?,?)').run(randomUUID(), user, id, version, JSON.stringify(old), JSON.stringify(next), now);
                db.prepare('UPDATE profiles SET current_version=? WHERE id=?').run(version, id);
                db.prepare("UPDATE profile_drafts SET status='stale' WHERE profile_id=? AND status='pending' AND id!=?").run(id, draft.id);
            }
            db.prepare('UPDATE profile_drafts SET status=? WHERE id=?').run(value.action === 'confirm' ? 'confirmed' : 'rejected', draft.id);
        } else if (value.action === 'rename') {
            db.prepare('UPDATE profiles SET name=? WHERE id=?').run(value.name, id);
        } else {
            if (p.kind !== 'object') throw new Error('OBJECT_REQUIRED');
            const conversation = db.prepare('SELECT status FROM conversations WHERE user_id=? AND id=?').get(user, value.conversationId) as {
                status: string
            } | undefined;
            if (!conversation) throw new Error('NOT_FOUND');
            if (conversation.status === 'trashed') throw new Error('CONVERSATION_INACTIVE');
            if (value.action === 'link') {
                const prior = db.prepare('SELECT profile_id FROM conversation_profile_links WHERE conversation_id=?').get(value.conversationId) as {
                    profile_id: string
                } | undefined;
                if (prior && prior.profile_id !== id) throw new Error('LINK_CONFLICT');
                db.prepare('INSERT OR IGNORE INTO conversation_profile_links VALUES (?,?,?)').run(user, value.conversationId, id);
            } else db.prepare('DELETE FROM conversation_profile_links WHERE user_id=? AND conversation_id=? AND profile_id=?').run(user, value.conversationId, id);
        }
        const changed = db.prepare('UPDATE profiles SET revision=revision+1 WHERE user_id=? AND id=? AND revision=?').run(user, id, value.revision);
        if (!changed.changes) throw new Error('REVISION_CONFLICT');
        return getProfile(db, user, id);
    }).immediate();
}

// Shared by the two bounded route files; errors never serialize database details.
export async function profileRequest(req: NextRequest, id?: string) {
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
        if (req.method === 'GET') {
            const query = Object.fromEntries(req.nextUrl.searchParams);
            return reply({data: id === undefined ? listProfiles(db, identity.user.id, query) : getProfile(db, identity.user.id, id, query)});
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
        return reply({data: id === undefined ? createProfile(db, identity.user.id, body) : mutateProfile(db, identity.user.id, id, body)}, id === undefined ? 201 : 200);
    } catch (error) {
        const code = error instanceof z.ZodError || error instanceof SyntaxError ? 'VALIDATION_ERROR' : error instanceof Error ? error.message : 'INTERNAL_ERROR';
        const statuses: Record<string, number> = {
            VALIDATION_ERROR: 400,
            AUTH_REQUIRED: 401,
            ORIGIN_REJECTED: 403,
            NOT_FOUND: 404,
            SELF_EXISTS: 409,
            REVISION_CONFLICT: 409,
            DRAFT_NOT_PENDING: 409,
            DRAFT_LIMIT: 409,
            OBJECT_REQUIRED: 409,
            LINK_CONFLICT: 409,
            CONVERSATION_INACTIVE: 409,
            INPUT_TOO_LARGE: 413
        };
        return reply({error: statuses[code] ? code : 'INTERNAL_ERROR'}, statuses[code] || 500);
    } finally {
        db?.close();
    }
}
