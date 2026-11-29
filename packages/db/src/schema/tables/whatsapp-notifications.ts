import { boolean, pgTable, text, timestamp, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';

/** Status-only inbox permits a receipt to arrive before send acceptance is committed. */
export const whatsappProviderReceipts = pgTable('whatsapp_provider_receipts', {
  providerMessageId: varchar('provider_message_id', { length: 500 }).primaryKey(),
  status: text('status').$type<'accepted' | 'sent' | 'delivered' | 'read' | 'failed'>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

/** Consent is explicit and scoped to the clinic and actual recipient identity. */
export const whatsappNotificationPreferences = pgTable(
  'whatsapp_notification_preferences',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    clinicId: uuid('clinic_id').notNull(),
    recipientType: text('recipient_type').$type<'user' | 'patient'>().notNull(),
    recipientId: uuid('recipient_id').notNull(),
    majorUpdatesOptIn: boolean('major_updates_opt_in').notNull().default(false),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    recipientUnique: uniqueIndex('whatsapp_preferences_recipient_idx').on(
      table.clinicId,
      table.recipientType,
      table.recipientId,
    ),
  }),
).enableRLS();

/** Clinic-wide staff delivery policy, managed by clinic administrators. */
export const whatsappAppointmentNotificationPolicies = pgTable(
  'whatsapp_appointment_notification_policies',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    clinicId: uuid('clinic_id').notNull(),
    recipientRole: text('recipient_role').$type<'clinic_admin' | 'doctor'>().notNull(),
    eventKey: text('event_key')
      .$type<
        | 'pending_appointment'
        | 'confirmed_appointment'
        | 'cancelled_appointment'
        | 'missed_appointment_actions'
        | 'visited_appointment'
        | 'reschedule_cancel_requests'
      >()
      .notNull(),
    enabled: boolean('enabled').notNull(),
    updatedByUserId: uuid('updated_by_user_id').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    policyUnique: uniqueIndex('whatsapp_appointment_policy_unique_idx').on(
      table.clinicId,
      table.recipientRole,
      table.eventKey,
    ),
  }),
).enableRLS();

/** A null clinic means a platform announcement; publication snapshots recipients. */
export const whatsappAnnouncements = pgTable('whatsapp_announcements', {
  id: uuid('id').primaryKey().defaultRandom(),
  clinicId: uuid('clinic_id'),
  category: text('category').notNull(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  status: text('status').$type<'published' | 'completed'>().notNull().default('published'),
  createdByUserId: uuid('created_by_user_id').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
}).enableRLS();

export const whatsappAnnouncementRecipients = pgTable(
  'whatsapp_announcement_recipients',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    announcementId: uuid('announcement_id').notNull(),
    clinicId: uuid('clinic_id').notNull(),
    recipientType: text('recipient_type').$type<'user' | 'patient'>().notNull(),
    recipientId: uuid('recipient_id').notNull(),
    role: text('role').$type<'clinic_admin' | 'doctor' | 'patient'>().notNull(),
    name: text('name'),
    phone: text('phone').notNull(),
    notificationEventId: uuid('notification_event_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    recipientUnique: uniqueIndex('whatsapp_announcement_recipients_unique_idx').on(
      table.announcementId,
      table.clinicId,
      table.recipientType,
      table.recipientId,
    ),
  }),
).enableRLS();
