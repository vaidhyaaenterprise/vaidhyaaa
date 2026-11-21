import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/** Portal activity is separate from permanent appointment and clinical records. */
export const portalActivityLogs = pgTable('portal_activity_logs', {
  id: uuid('id').primaryKey().defaultRandom(),
  clinicId: uuid('clinic_id').notNull(),
  doctorId: uuid('doctor_id'),
  actorUserId: uuid('actor_user_id').notNull(),
  actorRole: text('actor_role').$type<'doctor' | 'clinic_admin'>().notNull().default('doctor'),
  action: text('action').notNull(),
  source: text('source').$type<'automatic' | 'manual'>().notNull(),
  summary: text('summary').notNull(),
  targetType: text('target_type'),
  targetId: text('target_id'),
  // Millisecond precision preserves the complete keyset cursor in JavaScript.
  createdAt: timestamp('created_at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
}).enableRLS();
