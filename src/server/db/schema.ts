import {integer, sqliteTable, text} from 'drizzle-orm/sqlite-core';

export const jobs = sqliteTable('jobs', {
    id: text('id').primaryKey(), key: text('idempotency_key').notNull().unique(),
    kind: text('kind').notNull(), status: text('status').notNull(),
    owner: text('lease_owner'), leaseUntil: integer('lease_until'),
    fence: integer('fence').notNull().default(0), createdAt: integer('created_at').notNull(),
});
export const workers = sqliteTable('worker_heartbeats', {
    id: text('id').primaryKey(), lastSeen: integer('last_seen').notNull(),
});
