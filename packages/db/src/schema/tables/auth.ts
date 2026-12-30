import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

export const otpChallenges = pgTable('otp_challenges', {
  id: uuid('id').primaryKey().defaultRandom(),
  identifier: text('identifier').notNull(),
  otpHash: text('otp_hash').notNull(),
  purpose: text('purpose').notNull().default('login'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  attemptCount: integer('attempt_count').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  authProviderId: text('auth_provider_id'),
  name: text('name'),
  email: text('email'),
  phone: text('phone'),
  phoneVerifiedAt: timestamp('phone_verified_at', { withTimezone: true }),
  phoneInviteRedeemedAt: timestamp('phone_invite_redeemed_at', { withTimezone: true }),
  otpFactorVersion: integer('otp_factor_version').notNull().default(0),
  username: text('username'),
  passwordHash: text('password_hash'),
  passwordSalt: text('password_salt'),
  passwordChangeRequired: boolean('password_change_required').notNull().default(false),
  sessionVersion: integer('session_version').notNull().default(0),
  platformRole: text('platform_role'),
  active: boolean('active').notNull().default(true),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const authPortalSessions = pgTable(
  'auth_portal_sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => ({
    expiryIndex: index('idx_auth_portal_sessions_expiry').on(table.expiresAt),
    userIndex: index('idx_auth_portal_sessions_user').on(table.userId),
  }),
).enableRLS();

export const clinicUsers = pgTable(
  'clinic_users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    clinicId: uuid('clinic_id').notNull(),
    userId: uuid('user_id').notNull(),
    role: text('role').notNull(),
    doctorId: uuid('doctor_id'),
    notificationPhone: text('notification_phone'),
    notificationPhoneVerifiedAt: timestamp('notification_phone_verified_at', {
      withTimezone: true,
    }),
    active: boolean('active').notNull().default(true),
    invitedByUserId: uuid('invited_by_user_id'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    deletedByUserId: uuid('deleted_by_user_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    clinicUserUnique: unique().on(table.clinicId, table.userId),
    clinicIdUnique: unique().on(table.clinicId, table.id),
  }),
);

export const doctors = pgTable(
  'doctors',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    clinicId: uuid('clinic_id').notNull(),
    userId: uuid('user_id'),
    name: text('name').notNull(),
    qualification: text('qualification'),
    registrationNumber: text('registration_number'),
    appointmentDuration: integer('appointment_duration').notNull().default(30),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    clinicDoctorUnique: unique().on(table.clinicId, table.id),
  }),
);
