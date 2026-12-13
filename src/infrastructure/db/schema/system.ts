import { sqliteTable, text } from 'drizzle-orm/sqlite-core';

/** Metadatos técnicos del sistema (versión de esquema, entorno sintético). Sin datos personales. */
export const systemMeta = sqliteTable('system_meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  /** ISO-8601 UTC (`YYYY-MM-DDTHH:mm:ss.sssZ`). */
  updatedAt: text('updated_at').notNull(),
});

export type SystemMetaRow = typeof systemMeta.$inferSelect;
export type NewSystemMetaRow = typeof systemMeta.$inferInsert;
