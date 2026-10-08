import { sqliteTable, text, integer, index } from 'drizzle-orm/sqlite-core';
export const items = sqliteTable('items', { id: text('id').primaryKey(), kind: text('kind').notNull(), day: text('day').notNull().default(''), payload: text('payload').notNull(), updated: integer('updated').notNull() }, t => [index('idx_items_kind_day').on(t.kind, t.day)]);
