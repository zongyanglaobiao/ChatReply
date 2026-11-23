import type Database from 'better-sqlite3';
import {createHash, randomUUID} from 'node:crypto';
import {z} from 'zod';

export const generationInput = z.object({
    kind: z.enum(['chat', 'reply']),
    text: z.string().trim().min(1).max(8000),
    intent: z.string().max(2000).default(''),
    style: z.string().max(40).default('自然'),
    allowExternal: z.literal(true),
    includeHistory: z.boolean().default(false),
    useSelfProfile: z.boolean().optional(),
    useObjectProfile: z.boolean().optional(),
    parentId: z.string().uuid().optional(),
    useMemory: z.boolean().optional(),
    templateId: z.string().max(100).optional()
}).strict();
export type Input = z.infer<typeof generationInput>;

export interface Conversation {
    id: string;
    name: string;
    status: string;
    updated_at: number
}

export interface Generation {
    id: string;
    user_id: string;
    conversation_id: string;
    input_json: string;
    status: string;
    result_json: string | null;
    error_code: string | null;
    model: string | null;
    usage_json: string | null;
    created_at: number;
    owner: string;
    fence: number;
    deadline: number;
    selected: number | null;
    sent: number
}

const nameValue = (name: string) => z.string().trim().min(1).max(80).parse(name);

export function createConversation(db: Database.Database, user: string, name: string) {
    const id = randomUUID(), display = nameValue(name);
    try {
        db.prepare('INSERT INTO conversations(id,user_id,name,name_key,updated_at) VALUES (?,?,?,?,?)').run(id, user, display, display.normalize('NFKC').toLowerCase(), Date.now());
    } catch (e) {
        if ((e as { code: string }).code === 'SQLITE_CONSTRAINT_UNIQUE') throw new Error('NAME_CONFLICT');
        throw e;
    }
    return conversation(db, user, id);
}

export function listConversations(db: Database.Database, user: string, status: string) {
    return db.prepare('SELECT id,name,status,updated_at FROM conversations WHERE user_id=? AND status=? ORDER BY updated_at DESC LIMIT 100').all(user, status) as Conversation[];
}

export function conversation(db: Database.Database, user: string, id: string) {
    const row = db.prepare('SELECT id,name,status,updated_at FROM conversations WHERE id=? AND user_id=?').get(id, user) as Conversation | undefined;
    if (!row) throw new Error('NOT_FOUND');
    return row;
}

export function changeConversation(db: Database.Database, user: string, id: string, action: string, name?: string) {
    return db.transaction(() => {
        const c = conversation(db, user, id);
        const status = action === 'archive' ? 'archived' : action === 'trash' ? 'trashed' : action === 'restore' ? 'active' : c.status;
        const display = nameValue(name ?? c.name);
        try {
            db.prepare('UPDATE conversations SET name=?,name_key=?,status=?,purge_at=?,updated_at=? WHERE id=? AND user_id=?').run(display, display.normalize('NFKC').toLowerCase(), status, status === 'trashed' ? Date.now() + 7 * 86400000 : null, Date.now(), id, user);
        } catch (e) {
            if ((e as { code: string }).code === 'SQLITE_CONSTRAINT_UNIQUE') throw new Error('NAME_CONFLICT');
            throw e;
        }
        if (status !== 'active') db.prepare("UPDATE generations SET status='cancelled' WHERE conversation_id=? AND status IN ('queued','running')").run(id);
        return conversation(db, user, id);
    }).immediate();
}

export function history(db: Database.Database, user: string, id: string) {
    conversation(db, user, id);
    return db.prepare('SELECT id,role,content,created_at FROM (SELECT rowid AS seq,* FROM messages WHERE user_id=? AND conversation_id=? ORDER BY rowid DESC LIMIT 50) ORDER BY seq').all(user, id) as {
        id: string;
        role: string;
        content: string;
        created_at: number
    }[];
}

export function generation(db: Database.Database, user: string, id: string) {
    const row = db.prepare('SELECT * FROM generations WHERE id=? AND user_id=?').get(id, user) as Generation | undefined;
    if (!row) throw new Error('NOT_FOUND');
    return row;
}

export function generations(db: Database.Database, user: string, id: string) {
    conversation(db, user, id);
    return db.prepare('SELECT * FROM generations WHERE user_id=? AND conversation_id=? ORDER BY created_at DESC LIMIT 30').all(user, id) as Generation[];
}

export function submitGeneration(db: Database.Database, user: string, id: string, value: Input, key: string) {
    const input = generationInput.parse(value), json = JSON.stringify(input),
        digest = createHash('sha256').update(id + json).digest('hex');
    return db.transaction(() => {
        const c = conversation(db, user, id);
        if (c.status !== 'active') throw new Error('CONVERSATION_INACTIVE');
        const prior = db.prepare('SELECT * FROM generations WHERE user_id=? AND request_key=?').get(user, key) as (Generation & {
            request_hash: string
        }) | undefined;
        if (prior) {
            if (prior.request_hash !== digest) throw new Error('IDEMPOTENCY_CONFLICT');
            return prior;
        }
        const count = db.prepare("SELECT count(*) AS n FROM generations WHERE user_id=? AND (status IN ('queued','running') OR created_at>?)").get(user, Date.now() - 86400000) as {
            n: number
        };
        if (count.n >= 50) throw new Error('RATE_LIMITED');
        if (input.parentId) {
            const parent = generation(db, user, input.parentId);
            if (parent.conversation_id !== id) throw new Error('NOT_FOUND');
        }
        const gid = randomUUID();
        db.prepare('INSERT INTO generations(id,user_id,conversation_id,input_json,request_key,request_hash,created_at) VALUES (?,?,?,?,?,?,?)').run(gid, user, id, json, key, digest, Date.now());
        if (input.parentId) db.prepare('UPDATE generations SET parent_id=? WHERE id=?').run(input.parentId, gid);
        db.prepare('UPDATE conversations SET updated_at=? WHERE id=?').run(Date.now(), id);
        return generation(db, user, gid);
    }).immediate();
}

export function claimGeneration(db: Database.Database, owner: string): Generation | undefined {
    return db.transaction(() => {
        db.prepare("UPDATE generations SET status='interrupted',error_code='WORKER_INTERRUPTED' WHERE status='running' AND deadline<=?").run(Date.now());
        const row = db.prepare("SELECT g.id FROM generations g JOIN conversations c ON c.id=g.conversation_id WHERE g.status='queued' AND c.status='active' AND NOT EXISTS (SELECT 1 FROM generations r WHERE r.conversation_id=g.conversation_id AND r.status='running') ORDER BY g.created_at,g.id LIMIT 1").get() as {
            id: string
        } | undefined;
        if (!row) return undefined;
        return db.prepare("UPDATE generations SET status='running',owner=?,fence=fence+1,deadline=? WHERE id=? RETURNING *").get(owner, Date.now() + 120000, row.id) as Generation;
    }).immediate();
}

export const replySchema = z.object({
    candidates: z.array(z.object({
        text: z.string().trim().min(1).max(1000),
        strategy: z.string().trim().min(1).max(500)
    })).length(3)
});

export function finishGeneration(db: Database.Database, g: Generation, result: unknown, model: string, usage: unknown) {
    const input = JSON.parse(g.input_json) as Input;
    const parsed = input.kind === 'reply' ? replySchema.safeParse(result) : z.object({text: z.string().min(1).max(32000)}).safeParse(result);
    if (!parsed.success) throw new Error('AI_INVALID_OUTPUT');
    if ('candidates' in parsed.data && new Set(parsed.data.candidates.map(x => x.text)).size !== 3) throw new Error('AI_INVALID_OUTPUT');
    return db.transaction(() => {
        const changed = db.prepare("UPDATE generations SET status='succeeded',result_json=?,model=?,usage_json=? WHERE id=? AND owner=? AND fence=? AND status='running' AND deadline>? AND EXISTS (SELECT 1 FROM conversations c WHERE c.id=conversation_id AND c.status='active')").run(JSON.stringify(parsed.data), model, JSON.stringify(usage), g.id, g.owner, g.fence, Date.now()).changes;
        if (changed && input.kind === 'chat') {
            for (const [role, content] of [['user', input.text], ['assistant', (parsed.data as {
                text: string
            }).text]]) db.prepare('INSERT INTO messages(id,user_id,conversation_id,generation_id,role,content,created_at) VALUES (?,?,?,?,?,?,?)').run(randomUUID(), g.user_id, g.conversation_id, g.id, role, content, Date.now());
        }
        return changed === 1;
    }).immediate();
}
