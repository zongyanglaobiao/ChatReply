import type Database from 'better-sqlite3';
import {z} from 'zod';

export const messagePatch = z.object({
    revision: z.number().int().positive(),
    content: z.string().trim().min(1).max(8000).optional(),
    important: z.boolean().optional()
}).strict();

export function editMessage(db: Database.Database, user: string, id: string, value: z.infer<typeof messagePatch>) {
    const patch = messagePatch.parse(value);
    const current = db.prepare('SELECT content,important,revision FROM messages WHERE id=? AND user_id=?').get(id, user) as {
        content: string;
        important: number;
        revision: number
    } | undefined;
    if (!current) throw new Error('NOT_FOUND');
    const changed = db.prepare('UPDATE messages SET content=?,important=?,revision=revision+1 WHERE id=? AND user_id=? AND revision=?').run(patch.content ?? current.content, patch.important === undefined ? current.important : Number(patch.important), id, user, patch.revision);
    if (!changed.changes) throw new Error('REVISION_CONFLICT');
    return {id, revision: patch.revision + 1};
}

export function deleteMessage(db: Database.Database, user: string, id: string, revision: number) {
    const row = db.prepare('SELECT revision FROM messages WHERE id=? AND user_id=?').get(id, user) as {
        revision: number
    } | undefined;
    if (!row) throw new Error('NOT_FOUND');
    if (!db.prepare('DELETE FROM messages WHERE id=? AND user_id=? AND revision=?').run(id, user, revision).changes) throw new Error('REVISION_CONFLICT');
}
