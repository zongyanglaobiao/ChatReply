import type Database from 'better-sqlite3';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {NextRequest, NextResponse} from 'next/server';
import {authenticate} from './auth';
import {openDatabase} from '../db/connection';

export const TEMPLATE_VARIABLES = ['user_profile', 'object_profile', 'conversation_history', 'conversation_summary', 'long_term_memory', 'user_intent', 'target_message', 'additional_context', 'reply_style', 'generation_constraints'] as const;
export type TemplateFeature = 'chat' | 'reply';
export type TemplateVariables = Partial<Record<typeof TEMPLATE_VARIABLES[number], string>>;
const featureValue = z.enum(['chat', 'reply']);
const idValue = z.string().min(1).max(100);
const nameValue = z.string().trim().min(1).max(80);
const revisionValue = z.number().int().positive().max(Number.MAX_SAFE_INTEGER - 1);
const bodyValue = z.string().min(1).max(16000).refine(value => value.trim().length > 0);
const createSchema = z.object({feature: featureValue, name: nameValue, body: bodyValue}).strict();
const updateSchema = z.object({revision: revisionValue, name: nameValue, body: bodyValue}).strict();
const variablesSchema = z.partialRecord(z.enum(TEMPLATE_VARIABLES), z.string().max(16000));
const previewSchema = z.object({body: bodyValue.optional(), variables: variablesSchema.default({})}).strict();

// Every brace pair is a placeholder. No expressions, nesting, or recursive expansion.
function placeholders(body: string) {
    bodyValue.parse(body);
    const names: string[] = [];
    const rest = body.replace(/\{([^{}]*)\}/g, (_, name: string) => {
        if (!(TEMPLATE_VARIABLES as readonly string[]).includes(name)) throw new Error('UNKNOWN_VARIABLE');
        names.push(name);
        return '';
    });
    if (/[{}]/.test(rest)) throw new Error('INVALID_PLACEHOLDER');
    return [...new Set(names)];
}

export function renderTemplate(body: string, variables: TemplateVariables): string {
    placeholders(body);
    const values = variablesSchema.parse(variables);
    return body.replace(/\{([^{}]*)\}/g, (_, name: typeof TEMPLATE_VARIABLES[number]) => Object.hasOwn(values, name) ? values[name] ?? '' : '');
}

export interface TemplateSummary {
    id: string;
    scope: 'user' | 'system';
    feature: TemplateFeature;
    name: string;
    currentVersion: number;
    revision: number;
    deletedAt: number | null
}

export interface TemplateVersion {
    version: number;
    name: string;
    body: string;
    variables: string[];
    schemaVersion: number;
    createdAt: number
}

export interface TemplateDetail extends TemplateSummary {
    body: string;
    versions: TemplateVersion[];
    nextVersionCursor: number | null
}

export const SYSTEM_TEMPLATES: readonly Readonly<TemplateSummary & { body: string }>[] = Object.freeze([
    Object.freeze({
        id: 'system-chat',
        scope: 'system' as const,
        feature: 'chat' as const,
        name: '默认聊天',
        currentVersion: 1,
        revision: 1,
        deletedAt: null,
        body: '根据用户意图进行沟通，不编造事实。\n用户：{user_profile}\n对象：{object_profile}\n历史：{conversation_history}\n摘要：{conversation_summary}\n记忆：{long_term_memory}\n当前消息：{target_message}\n意图：{user_intent}\n补充：{additional_context}\n风格：{reply_style}\n约束：{generation_constraints}'
    }),
    Object.freeze({
        id: 'system-reply',
        scope: 'system' as const,
        feature: 'reply' as const,
        name: '默认回复',
        currentVersion: 1,
        revision: 1,
        deletedAt: null,
        body: '根据对方消息和用户意图提供回复建议，不编造事实。\n用户：{user_profile}\n对象：{object_profile}\n历史：{conversation_history}\n摘要：{conversation_summary}\n记忆：{long_term_memory}\n对方消息：{target_message}\n意图：{user_intent}\n补充：{additional_context}\n风格：{reply_style}\n约束：{generation_constraints}'
    })
]);

function template(db: Database.Database, user: string, id: string, active = false): TemplateSummary {
    idValue.parse(id);
    const system = SYSTEM_TEMPLATES.find(t => t.id === id);
    if (system) return {...system};
    const row = db.prepare("SELECT id,'user' AS scope,feature,name,current_version AS currentVersion,revision,deleted_at AS deletedAt FROM prompt_templates WHERE user_id=? AND id=?").get(user, id) as TemplateSummary | undefined;
    if (!row || (active && row.deletedAt !== null)) throw new Error('NOT_FOUND');
    return row;
}

function writable(db: Database.Database, user: string, id: string, revision: number) {
    const row = template(db, user, id, true);
    if (row.scope === 'system') throw new Error('READ_ONLY');
    if (row.revision !== revision) throw new Error('REVISION_CONFLICT');
    return row;
}

function insertVersion(db: Database.Database, user: string, id: string, version: number, name: string, body: string) {
    const variables = placeholders(body);
    db.prepare('INSERT INTO prompt_versions(user_id,template_id,version,name,body,variables_json,created_at) VALUES (?,?,?,?,?,?,?)').run(user, id, version, name, body, JSON.stringify(variables), Date.now());
}

export function createTemplate(db: Database.Database, user: string, input: unknown): TemplateDetail {
    const value = createSchema.parse(input);
    placeholders(value.body);
    return db.transaction(() => {
        const id = randomUUID();
        db.prepare('INSERT INTO prompt_templates(id,user_id,feature,name,created_at) VALUES (?,?,?,?,?)').run(id, user, value.feature, value.name, Date.now());
        insertVersion(db, user, id, 1, value.name, value.body);
        return getTemplate(db, user, id);
    }).immediate();
}

export function listTemplates(db: Database.Database, user: string, input: unknown = {}) {
    const value = z.object({
        feature: featureValue.optional(),
        limit: z.coerce.number().int().min(1).max(50).default(20),
        after: idValue.optional()
    }).strict().parse(input);
    const rows = db.prepare("SELECT id,'user' AS scope,feature,name,current_version AS currentVersion,revision,deleted_at AS deletedAt FROM prompt_templates WHERE user_id=? AND deleted_at IS NULL AND id>? AND (? IS NULL OR feature=?) ORDER BY id LIMIT ?").all(user, value.after ?? '', value.feature ?? null, value.feature ?? null, value.limit + 1) as TemplateSummary[];
    return {
        items: rows.slice(0, value.limit),
        nextCursor: rows.length > value.limit ? rows[value.limit - 1].id : null,
        systemTemplates: SYSTEM_TEMPLATES.filter(t => !value.feature || t.feature === value.feature).map(t => ({...t}))
    };
}

export function getTemplate(db: Database.Database, user: string, id: string, input: unknown = {}): TemplateDetail {
    const query = z.object({beforeVersion: z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional()}).strict().parse(input);
    return db.transaction(() => {
        const row = template(db, user, id);
        if (row.scope === 'system') {
            const system = SYSTEM_TEMPLATES.find(t => t.id === id)!;
            return {
                ...row,
                body: system.body,
                versions: query.beforeVersion === 1 ? [] : [{
                    version: 1,
                    name: system.name,
                    body: system.body,
                    variables: placeholders(system.body),
                    schemaVersion: 1,
                    createdAt: 0
                }],
                nextVersionCursor: null
            };
        }
        const current = db.prepare('SELECT body FROM prompt_versions WHERE user_id=? AND template_id=? AND version=?').get(user, id, row.currentVersion) as {
            body: string
        };
        const rows = db.prepare('SELECT version,name,body,variables_json,schema_version AS schemaVersion,created_at AS createdAt FROM prompt_versions WHERE user_id=? AND template_id=? AND version<? ORDER BY version DESC LIMIT 21').all(user, id, query.beforeVersion ?? Number.MAX_SAFE_INTEGER) as (Omit<TemplateVersion, 'variables'> & {
            variables_json: string
        })[];
        return {
            ...row,
            body: current.body,
            versions: rows.slice(0, 20).map(({variables_json, ...v}) => ({
                ...v,
                variables: JSON.parse(variables_json) as string[]
            })),
            nextVersionCursor: rows.length > 20 ? rows[19].version : null
        };
    })();
}

export function updateTemplate(db: Database.Database, user: string, id: string, input: unknown): TemplateDetail {
    const value = updateSchema.parse(input);
    placeholders(value.body);
    return db.transaction(() => {
        const row = writable(db, user, id, value.revision);
        const result = db.prepare('UPDATE prompt_templates SET name=?,current_version=current_version+1,revision=revision+1 WHERE user_id=? AND id=? AND revision=? AND deleted_at IS NULL').run(value.name, user, id, value.revision);
        if (!result.changes) throw new Error('REVISION_CONFLICT');
        insertVersion(db, user, id, row.currentVersion + 1, value.name, value.body);
        return getTemplate(db, user, id);
    }).immediate();
}

export function deleteTemplate(db: Database.Database, user: string, id: string, input: unknown) {
    const value = z.object({revision: revisionValue}).strict().parse(input);
    return db.transaction(() => {
        writable(db, user, id, value.revision);
        const result = db.prepare('UPDATE prompt_templates SET deleted_at=?,revision=revision+1 WHERE user_id=? AND id=? AND revision=? AND deleted_at IS NULL').run(Date.now(), user, id, value.revision);
        if (!result.changes) throw new Error('REVISION_CONFLICT');
        return getTemplate(db, user, id);
    }).immediate();
}

export function copyTemplate(db: Database.Database, user: string, id: string, input: unknown) {
    const value = z.object({name: nameValue}).strict().parse(input);
    return db.transaction(() => {
        template(db, user, id, true);
        const source = getTemplate(db, user, id);
        return createTemplate(db, user, {feature: source.feature, name: value.name, body: source.body});
    }).immediate();
}

export function resolveTemplate(db: Database.Database, user: string, feature: TemplateFeature, id?: string): {
    id: string;
    version: number;
    body: string
} {
    featureValue.parse(feature);
    return db.transaction(() => {
        const row = template(db, user, id ?? 'system-' + feature, true);
        if (row.feature !== feature) throw new Error('FEATURE_MISMATCH');
        const detail = getTemplate(db, user, row.id);
        return {id: detail.id, version: detail.currentVersion, body: detail.body};
    })();
}

export function previewTemplate(db: Database.Database, user: string, id: string, input: unknown) {
    const value = previewSchema.parse(input);
    return db.transaction(() => {
        template(db, user, id, true);
        const source = getTemplate(db, user, id);
        return {
            id: source.id,
            version: source.currentVersion,
            rendered: renderTemplate(value.body ?? source.body, value.variables)
        };
    })();
}

// POST actions keep preview/copy within the two bounded route modules.
export async function templateRequest(req: NextRequest, id?: string) {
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
        if (id !== undefined) idValue.parse(id);
        if (req.method === 'GET') return reply({data: id === undefined ? listTemplates(db, user, Object.fromEntries(req.nextUrl.searchParams)) : getTemplate(db, user, id, Object.fromEntries(req.nextUrl.searchParams))});
        if (Number(req.headers.get('content-length') || 0) > 65536) throw new Error('INPUT_TOO_LARGE');
        if (req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') throw new Error('VALIDATION_ERROR');
        const reader = req.body?.getReader();
        if (!reader) throw new Error('VALIDATION_ERROR');
        const chunks: Uint8Array[] = [];
        let length = 0;
        try {
            while (true) {
                const part = await reader.read();
                if (part.done) break;
                length += part.value.byteLength;
                if (length > 65536) {
                    await reader.cancel();
                    throw new Error('INPUT_TOO_LARGE');
                }
                chunks.push(part.value);
            }
        } finally {
            reader.releaseLock();
        }
        const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (req.method === 'PATCH' && id !== undefined) return reply({data: updateTemplate(db, user, id, body)});
        if (req.method === 'DELETE' && id !== undefined) return reply({data: deleteTemplate(db, user, id, body)});
        if (req.method === 'POST') {
            if (id === undefined) {
                if (body && typeof body === 'object' && 'action' in body) {
                    const value = z.object({
                        action: z.literal('preview'),
                        body: bodyValue,
                        variables: variablesSchema.default({})
                    }).strict().parse(body);
                    return reply({data: {rendered: renderTemplate(value.body, value.variables)}});
                }
                return reply({data: createTemplate(db, user, body)}, 201);
            }
            const value = z.discriminatedUnion('action', [
                z.object({action: z.literal('copy'), name: nameValue}).strict(),
                previewSchema.extend({action: z.literal('preview')}),
            ]).parse(body);
            if (value.action === 'copy') return reply({data: copyTemplate(db, user, id, {name: value.name})}, 201);
            return reply({data: previewTemplate(db, user, id, {body: value.body, variables: value.variables})});
        }
        throw new Error('METHOD_NOT_ALLOWED');
    } catch (error) {
        const code = error instanceof z.ZodError || error instanceof SyntaxError ? 'VALIDATION_ERROR' : error instanceof Error ? error.message : 'INTERNAL_ERROR';
        const statuses: Record<string, number> = {
            VALIDATION_ERROR: 400,
            UNKNOWN_VARIABLE: 400,
            INVALID_PLACEHOLDER: 400,
            FEATURE_MISMATCH: 400,
            AUTH_REQUIRED: 401,
            ORIGIN_REJECTED: 403,
            READ_ONLY: 403,
            NOT_FOUND: 404,
            METHOD_NOT_ALLOWED: 405,
            REVISION_CONFLICT: 409,
            INPUT_TOO_LARGE: 413
        };
        return reply({error: statuses[code] ? code : 'INTERNAL_ERROR'}, statuses[code] || 500);
    } finally {
        db?.close();
    }
}
