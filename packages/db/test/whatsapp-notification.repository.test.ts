import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PgDialect, getTableConfig } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import { closeDatabaseConnection, createDatabaseConnection, type Database } from '../src/client';
import { NotificationRepository } from '../src/repositories/notification.repository';
import {
  APPOINTMENT_NOTIFICATION_EVENT_KEYS,
  DEFAULT_APPOINTMENT_NOTIFICATION_MATRIX,
  WhatsAppNotificationRepository,
} from '../src/repositories/whatsapp-notification.repository';
import {
  whatsappAppointmentNotificationPolicies,
  whatsappNotificationPreferences,
} from '../src/schema';

const connection = createDatabaseConnection('postgresql://postgres:postgres@localhost:5432/test');
const dialect = new PgDialect();
afterAll(() => closeDatabaseConnection(connection));
afterEach(() => vi.restoreAllMocks());

describe('WhatsApp scheduling queries', () => {
  const repository = new WhatsAppNotificationRepository(connection.db);

  it('selects confirmed appointments due for either reminder in the clinic timezone', () => {
    const now = new Date('2026-11-27T02:30:00Z');
    const query = repository.listReminderCandidates(now).toSQL();
    expect(query.sql).toContain('AT TIME ZONE "clinics"."timezone"');
    expect(query.sql).toContain("nullif(concat_ws(', ',");
    for (const column of ['address_line1', 'address_line2', 'city', 'state', 'postal_code']) {
      expect(query.sql).toContain(`nullif(btrim("clinics"."${column}"), '')`);
    }
    expect(query.params).toContain('confirmed');
    expect(query.params).not.toContain('pending_confirmation');
    expect(query.params).toContain(now.toISOString());
    expect(query.params).toContain('2026-11-27T05:30:00.000Z');
    expect(query.params).toContain('2026-11-28T02:00:00.000Z');
    expect(query.params).toContain('2026-11-28T02:30:00.000Z');
    expect(query.params.some((value) => value instanceof Date)).toBe(false);
    expect(query.sql).toContain('not exists (select "id" from "notification_events"');
    expect(query.sql).toContain('"notification_events"."deduplication_key"');
    expect(query.params).toEqual(
      expect.arrayContaining(['3', '24', 24, 'sent', 'processing', 'uncertain']),
    );
    expect(query.sql).toContain("|| '1'");
    expect(query.sql).not.toContain("|| '24'");
    expect(query.sql).toContain('> "appointment_requests"."created_at" + make_interval(hours =>');
    expect(query.sql).toContain('"patients"."clinic_id" = "appointment_requests"."clinic_id"');
    expect(query.sql).toContain(
      "cu.role = 'doctor' AND cu.active = true AND cu.deleted_at IS NULL",
    );
    expect(query.sql).toContain('cu.doctor_id = "doctors"."id"');
    expect(query.sql).toContain('cu.notification_phone');
    expect(query.sql).toContain('cu.notification_phone_verified_at IS NOT NULL');
    expect(query.sql).toContain("'appointment.created_manual', 'appointment.rescheduled'");
    expect(query.sql).toContain("AT TIME ZONE 'UTC'");
    expect(query.sql).not.toContain("'appointment.patient_name_updated'");
    expect(query.sql).not.toContain("'appointment.confirmed'");
  });

  it('selects only overdue pending confirmations as missed actions in each clinic timezone', () => {
    const now = new Date('2026-11-29T10:15:00Z');
    const query = repository.listMissedAppointmentActionCandidates(now).toSQL();
    expect(query.params).toContain('pending_confirmation');
    expect(query.params).toContain(now.toISOString());
    expect(query.params).not.toContain('confirmed');
    expect(query.sql).toContain('AT TIME ZONE "clinics"."timezone"');
    expect(query.sql).toContain('"appointment_requests"."appointment_start"::date <');
    expect(query.sql).toContain('"clinics"."active" =');
  });

  it('uses verified active administrator account phones scoped to the requested clinic', () => {
    const query = repository.listActiveClinicAdmins('clinic-a').toSQL();
    expect(query.params).toContain('clinic-a');
    expect(query.params).toContain('clinic_admin');
    expect(query.sql).toContain('"clinic_users"."deleted_at" is null');
    expect(query.sql).toContain('"users"."active" =');
    expect(query.sql).toContain('"phone"');
    expect(query.sql).toContain('"users"."phone_verified_at" IS NOT NULL');
    expect(query.sql).not.toContain('"clinic_users"."notification_phone"');
    expect(query.sql).not.toContain('username');
    expect(query.sql).not.toContain('password');
  });

  it('selects only verified contacts for active admins and the assigned doctor', () => {
    const query = repository.listAppointmentStaffRecipients('clinic-a', 'doctor-user-a').toSQL();
    expect(query.params).toContain('clinic-a');
    expect(query.params).toContain('clinic_admin');
    expect(query.params).toContain('doctor');
    expect(query.params).toContain('doctor-user-a');
    expect(query.sql).toContain('"clinic_users"."deleted_at" is null');
    expect(query.sql).toContain('"users"."active" =');
    expect(query.sql).toContain('"clinic_users"."user_id" =');
    expect(query.sql).toContain('"clinic_users"."notification_phone"');
    expect(query.sql).toContain('"clinic_users"."notification_phone_verified_at" IS NOT NULL');
    expect(query.sql).toContain('"users"."phone_verified_at" IS NOT NULL');
  });

  it('reports calendar-day counts and explicitly unavailable revenue, never prices', async () => {
    const execute = vi.spyOn(connection.db, 'execute').mockResolvedValue([] as never);
    await repository.listDailyDigestCandidates('2026-11-26');
    const statement = execute.mock.calls[0]?.[0] as SQL;
    const query = dialect.sqlToQuery(statement);
    expect(query.sql).toContain("AT TIME ZONE 'Asia/Kolkata'");
    expect(query.sql).toContain("e.event_type = 'appointment.cancelled'");
    expect(query.sql).toContain('NULL AS "actualRevenue"');
    expect(query.sql).toContain("a.status = 'pending_confirmation'");
    expect(query.sql).toContain('u.phone_verified_at IS NOT NULL');
    expect(query.sql).toContain("'phone', btrim(u.phone)");
    expect(query.sql).not.toContain('cu.notification_phone');
    expect(query.sql).not.toMatch(/consultation_fee|followup_fee|sum\(/);
    expect(query.params).toContain('2026-11-26');
  });

  it('defaults announcement consent to false and limits batch reads to current opted-in active portal users', () => {
    const column = getTableConfig(whatsappNotificationPreferences).columns.find(
      (item) => item.name === 'major_updates_opt_in',
    );
    expect(column?.default).toBe(false);
    const query = repository.listOptedInAnnouncementRecipients('announcement-a', 20).toSQL();
    expect(query.params).toContain('announcement-a');
    expect(query.params).toContain('user');
    expect(query.params).not.toContain('patient');
    expect(query.sql).toContain('"notification_event_id" is null');
    expect(query.sql).toContain('"major_updates_opt_in" =');
    expect(query.sql).toContain('"users"."active" =');
    expect(query.sql).toContain('"clinic_users"."deleted_at" is null');
    expect(query.sql).toContain('"clinic_users"."notification_phone"');
    expect(query.sql).toContain('coalesce(');
    expect(query.sql).toContain(
      '"whatsapp_notification_preferences"."clinic_id" = "whatsapp_announcement_recipients"."clinic_id"',
    );
  });

  it('keeps the six role policies aligned with the requested safe defaults and migration constraints', () => {
    expect(APPOINTMENT_NOTIFICATION_EVENT_KEYS).toEqual([
      'pending_appointment',
      'confirmed_appointment',
      'cancelled_appointment',
      'missed_appointment_actions',
      'visited_appointment',
      'reschedule_cancel_requests',
    ]);
    expect(DEFAULT_APPOINTMENT_NOTIFICATION_MATRIX).toEqual({
      pending_appointment: { clinic_admin: false, doctor: false },
      confirmed_appointment: { clinic_admin: true, doctor: true },
      cancelled_appointment: { clinic_admin: true, doctor: true },
      missed_appointment_actions: { clinic_admin: false, doctor: false },
      visited_appointment: { clinic_admin: false, doctor: false },
      reschedule_cancel_requests: { clinic_admin: true, doctor: true },
    });
    const table = getTableConfig(whatsappAppointmentNotificationPolicies);
    expect(table.uniqueConstraints).toHaveLength(0);
    expect(
      table.indexes.some((index) => index.config.name === 'whatsapp_appointment_policy_unique_idx'),
    ).toBe(true);
    const migration = readFileSync(
      resolve(__dirname, '../migrations/031_whatsapp_appointment_notification_policies.sql'),
      'utf8',
    );
    for (const eventKey of APPOINTMENT_NOTIFICATION_EVENT_KEYS) {
      expect(migration).toContain(`'${eventKey}'`);
    }
    expect(migration).toContain("recipient_role IN ('clinic_admin', 'doctor')");
    expect(migration).toContain('ENABLE ROW LEVEL SECURITY');
  });
});

describe('atomic notification deduplication', () => {
  const values = {
    clinicId: 'clinic-a',
    channel: 'whatsapp',
    recipientType: 'patient',
    eventType: 'appointment.created',
    deduplicationKey: 'appointment-a:created:patient',
  };

  it('lets the partial unique index resolve a concurrent insert and returns the existing row', async () => {
    const returning = vi.fn().mockResolvedValue([]);
    const onConflictDoNothing = vi.fn().mockReturnValue({ returning });
    const valueCall = vi.fn().mockReturnValue({ onConflictDoNothing });
    const insert = vi.fn().mockReturnValue({ values: valueCall });
    const repository = new NotificationRepository({
      execute: vi.fn().mockResolvedValue([{ allowed: true }]),
      insert,
    } as unknown as Database);
    const existing = [{ id: 'existing' }] as never;
    const lookup = vi.spyOn(repository, 'findByDeduplicationKey').mockResolvedValue(existing);
    expect(await repository.insertWithDedup(values)).toEqual(existing);
    expect(insert).toHaveBeenCalledOnce();
    expect(lookup).toHaveBeenCalledWith('clinic-a', values.deduplicationKey, expect.anything());
    const conflict = onConflictDoNothing.mock.calls[0]?.[0] as { target: unknown[]; where: SQL };
    expect(conflict.target).toHaveLength(2);
    expect(dialect.sqlToQuery(conflict.where).sql).toContain('"deduplication_key" IS NOT NULL');
  });

  it('returns a new row without reading or overwriting historical notifications', async () => {
    const inserted = [{ id: 'new' }];
    const onConflictDoNothing = vi
      .fn()
      .mockReturnValue({ returning: vi.fn().mockResolvedValue(inserted) });
    const repository = new NotificationRepository({
      execute: vi.fn().mockResolvedValue([{ allowed: true }]),
      insert: () => ({ values: () => ({ onConflictDoNothing }) }),
    } as unknown as Database);
    const lookup = vi.spyOn(repository, 'findByDeduplicationKey');
    expect(await repository.insertWithDedup(values)).toEqual(inserted);
    expect(lookup).not.toHaveBeenCalled();
  });
});

describe('appointment notification policy persistence', () => {
  it('fills missing rows from defaults while applying stored role overrides', async () => {
    const where = vi.fn().mockResolvedValue([
      { eventKey: 'pending_appointment', recipientRole: 'doctor', enabled: true },
      { eventKey: 'confirmed_appointment', recipientRole: 'clinic_admin', enabled: false },
    ]);
    const database = {
      select: () => ({
        from: () => ({ where }),
      }),
    } as unknown as Database;
    const repository = new WhatsAppNotificationRepository(database);
    await expect(repository.getAppointmentNotificationPolicies('clinic-a')).resolves.toEqual({
      ...DEFAULT_APPOINTMENT_NOTIFICATION_MATRIX,
      pending_appointment: { clinic_admin: false, doctor: true },
      confirmed_appointment: { clinic_admin: false, doctor: true },
    });
  });

  it('upserts only supplied role/event values and retains a complete response', async () => {
    const onConflictDoUpdate = vi.fn().mockResolvedValue(undefined);
    const values = vi.fn().mockReturnValue({ onConflictDoUpdate });
    const database = { insert: vi.fn().mockReturnValue({ values }) } as unknown as Database;
    const repository = new WhatsAppNotificationRepository(database);
    vi.spyOn(repository, 'getAppointmentNotificationPolicies').mockResolvedValue(
      DEFAULT_APPOINTMENT_NOTIFICATION_MATRIX,
    );
    await expect(
      repository.setAppointmentNotificationPolicies('clinic-a', 'admin-a', {
        pending_appointment: { doctor: true },
        confirmed_appointment: { clinic_admin: false },
      }),
    ).resolves.toEqual(DEFAULT_APPOINTMENT_NOTIFICATION_MATRIX);
    expect(values).toHaveBeenCalledWith([
      {
        clinicId: 'clinic-a',
        recipientRole: 'doctor',
        eventKey: 'pending_appointment',
        enabled: true,
        updatedByUserId: 'admin-a',
      },
      {
        clinicId: 'clinic-a',
        recipientRole: 'clinic_admin',
        eventKey: 'confirmed_appointment',
        enabled: false,
        updatedByUserId: 'admin-a',
      },
    ]);
    expect(onConflictDoUpdate).toHaveBeenCalledOnce();
  });
});

describe('WhatsApp delivery safety', () => {
  function captureUpdates() {
    const captured: { values?: Record<string, unknown>; condition?: SQL } = {};
    const database = {
      transaction: async (work: (db: Database) => Promise<unknown>) => work(database),
      insert: () => ({
        values: (values: Record<string, unknown>) => ({
          onConflictDoUpdate: () => ({ returning: async () => [values] }),
        }),
      }),
      update: () => ({
        set: (values: Record<string, unknown>) => {
          captured.values = values;
          return {
            where: (condition: SQL) => {
              captured.condition = condition;
              return { returning: async () => [] };
            },
          };
        },
      }),
    } as unknown as Database;
    return { captured, repository: new NotificationRepository(database) };
  }

  it('issues a durable lease and requires that token to settle a WhatsApp send', async () => {
    const { captured, repository } = captureUpdates();
    await repository.claimForProcessing('clinic-a', 'event-a');
    expect(captured.values?.deliveryLeaseToken).toMatch(/^[a-f0-9-]{36}$/);
    expect(captured.values?.deliveryLeaseExpiresAt).toBeInstanceOf(Date);
    await repository.markSent(
      'clinic-a',
      'event-a',
      { providerMessageId: 'provider-a' },
      'lease-a',
    );
    expect(captured.values?.providerMessageId).toBe('provider-a');
    const condition = dialect.sqlToQuery(captured.condition!);
    expect(condition.params).toContain('lease-a');
    expect(condition.params).toContain('processing');
    expect(condition.params).toContain('uncertain');
    expect(condition.params).toContain('clinic-a');
    expect(condition.params).toContain('event-a');
  });

  it('allows an explicit retry after exhausted attempts, without retrying uncertain sends', async () => {
    const { captured, repository } = captureUpdates();
    await repository.retryNotification('clinic-a', 'event-a');
    expect(captured.values).toMatchObject({
      status: 'pending',
      attemptCount: 0,
      deliveryLeaseToken: null,
      deliveryLeaseExpiresAt: null,
    });
    const condition = dialect.sqlToQuery(captured.condition!);
    expect(condition.params).toContain('failed');
    expect(condition.params).toContain('pending');
    expect(condition.params).not.toContain('uncertain');
    expect(condition.params).not.toContain('sent');
  });

  it('keeps uncertain outcomes separate from retryable failures and ignores old tokens', async () => {
    const { captured, repository } = captureUpdates();
    await repository.markUncertain('clinic-a', 'event-a', 'Confirmation unavailable', 'lease-a');
    expect(captured.values?.status).toBe('uncertain');
    const condition = dialect.sqlToQuery(captured.condition!);
    expect(condition.params).toContain('lease-a');
    expect(condition.params).toContain('processing');
    expect(condition.sql).toContain('"delivery_lease_token" =');
    expect(condition.params).not.toContain('pending');
  });

  it('records terminal provider failures without making them retryable or regressing delivered receipts', async () => {
    const { captured, repository } = captureUpdates();
    await repository.recordProviderReceipt({ providerMessageId: 'provider-a', status: 'failed' });
    expect(captured.values?.status).toBe('failed');
    expect(captured.values?.providerStatus).toBe('failed');
    expect(captured.values?.attemptCount).toBeDefined();
    const condition = dialect.sqlToQuery(captured.condition!);
    expect(condition.sql).toContain("WHEN 'delivered' THEN 3");
    expect(condition.sql).toContain("WHEN 'read' THEN 4");
    expect(condition.params.at(-1)).toBe(2);
    expect(condition.params).toContain('provider-a');
  });

  it('never requeues an expired WhatsApp delivery and excludes it from legacy recovery', () => {
    const repository = new NotificationRepository(connection.db);
    const cutoff = new Date('2026-11-27T03:00:00Z');
    const whatsapp = repository.releaseStaleWhatsAppProcessing(cutoff).toSQL();
    expect(whatsapp.params).toContain('uncertain');
    expect(whatsapp.params).not.toContain('pending');
    expect(whatsapp.params).toContain('whatsapp');
    expect(whatsapp.sql).toContain('"delivery_lease_expires_at" <=');
    expect(whatsapp.params.some((value) => value instanceof Date)).toBe(false);
    const legacy = repository.releaseStaleProcessing(cutoff).toSQL();
    expect(legacy.sql).toContain('"channel" <>');
    expect(legacy.params).toContain('whatsapp');
  });

  it('adds storage without deleting history or enabling browser access', () => {
    const migration = readFileSync(
      resolve(__dirname, '../migrations/029_whatsapp_notifications.sql'),
      'utf8',
    );
    expect(migration).toContain("'uncertain'");
    expect(migration).toContain('WHERE deduplication_key IS NOT NULL');
    expect(migration).toContain('major_updates_opt_in boolean NOT NULL DEFAULT false');
    expect(migration.match(/ENABLE ROW LEVEL SECURITY/g)).toHaveLength(4);
    expect(migration).toContain('CREATE TABLE IF NOT EXISTS whatsapp_provider_receipts');
    expect(migration).not.toMatch(/DELETE FROM|TRUNCATE|CREATE POLICY/i);
    expect(migration).toContain('FOREIGN KEY (clinic_id, notification_event_id)');
  });
});

describe('announcement publication', () => {
  it('snapshots only opted-in active portal users in the same transaction as the announcement', async () => {
    const announcement = { id: 'announcement-a' };
    const execute = vi.fn().mockResolvedValue([]);
    const transactionDb = {
      insert: () => ({ values: () => ({ returning: async () => [announcement] }) }),
      execute,
    };
    const transaction = vi.fn(async (work: (db: typeof transactionDb) => Promise<unknown>) =>
      work(transactionDb),
    );
    const repository = new WhatsAppNotificationRepository({ transaction } as unknown as Database);
    expect(
      await repository.createAnnouncement({
        category: 'new_feature',
        title: 'Feature update',
        message: 'New feature available',
        createdByUserId: 'platform-a',
        clinicId: 'clinic-a',
      }),
    ).toEqual(announcement);
    expect(transaction).toHaveBeenCalledOnce();
    const query = dialect.sqlToQuery(execute.mock.calls[0]?.[0] as SQL);
    expect(query.sql).toContain("p.recipient_type = 'user'");
    expect(query.sql).toContain('p.major_updates_opt_in = true');
    expect(query.sql).toContain(
      'cu.active = true AND cu.deleted_at IS NULL AND u.active = true AND c.active = true',
    );
    expect(query.sql).toContain('AND cu.clinic_id =');
    expect(query.sql).toContain('cu.notification_phone');
    expect(query.sql).toContain('coalesce(nullif(btrim(cu.notification_phone)');
    expect(query.sql).toContain('ON CONFLICT');
    expect(query.sql).not.toContain('JOIN patients');
    expect(query.params).toContain('clinic-a');
  });
});
