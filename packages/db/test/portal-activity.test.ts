import { IGNORED_PORTAL_ACTIVITY_ACTIONS } from '../src/repositories/portal-activity-policy';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { getTableName, type SQL } from 'drizzle-orm';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { closeDatabaseConnection, createDatabaseConnection, type Database } from '../src/client';
import { PortalActivityRepository } from '../src/repositories/portal-activity.repository';
import { AppointmentLifecycleRepository } from '../src/repositories/appointment-lifecycle.repository';
import { appointmentRequests } from '../src/schema';

const connection = createDatabaseConnection('postgresql://postgres:postgres@localhost:5432/test');
afterAll(() => closeDatabaseConnection(connection));
const repository = new PortalActivityRepository(connection.db);
const clinicId = '00000000-0000-0000-0000-000000000001';
const doctorId = '00000000-0000-0000-0000-000000000201';
const actorUserId = '00000000-0000-0000-0000-000000000101';
const cutoff = new Date('2026-08-21T12:00:00.000Z');

describe('clinic administrator activity persistence', () => {
  it('preserves a doctor-only updatable compatibility view with caller RLS during a rolling upgrade', () => {
    const migration = readFileSync(join(__dirname, '../migrations/026_portal_activity_logs.sql'), 'utf8');
    const view = migration.match(/CREATE OR REPLACE VIEW doctor_activity_logs\s+WITH\s*\(security_invoker\s*=\s*true\)\s+AS\s+([\s\S]*?)WITH LOCAL CHECK OPTION;/i);
    expect(view).not.toBeNull();
    const definition = view![1]!;
    expect(definition).toMatch(/FROM portal_activity_logs\s+WHERE actor_role\s*=\s*'doctor'/i);
    const projection = definition.split(/\bFROM\b/i)[0]!;
    expect(projection).not.toMatch(/\*|actor_role/i);
    for (const column of ['id', 'clinic_id', 'doctor_id', 'actor_user_id', 'action', 'source', 'summary', 'target_type', 'target_id', 'created_at']) {
      expect(projection).toMatch(new RegExp(`\\b${column}\\b`));
    }
    expect(migration).toContain("actor_role text NOT NULL DEFAULT 'doctor'");
  });

  it('lists combined administrator and doctor activity only inside the selected clinic with scoped doctor labels', () => {
    const query = repository.listClinic({ clinicId }, { cutoff }).toSQL();
    expect(query.params).toEqual([clinicId, cutoff.toISOString(), 'automatic', ...IGNORED_PORTAL_ACTIVITY_ACTIONS, 30]);
    expect(query.sql).toContain('"portal_activity_logs"."clinic_id" =');
    expect(query.sql).toContain('"doctors"."clinic_id" = "portal_activity_logs"."clinic_id"');
    expect(query.sql).toContain('left join "users"');
    expect(query.sql).not.toContain('"actor_user_id" = $');
    expect(query.sql).toContain('"portal_activity_logs"."created_at" desc, "portal_activity_logs"."id" desc');
  });

  it('can filter a doctor or administrator-only activity without widening the clinic or retention boundary', () => {
    const doctor = repository.listClinic({ clinicId }, { cutoff, doctorId }).toSQL();
    expect(doctor.params).toEqual([clinicId, cutoff.toISOString(), doctorId, 'doctor', 'automatic', ...IGNORED_PORTAL_ACTIVITY_ACTIONS, 30]);
    const admin = repository.listClinic({ clinicId }, { cutoff, adminOnly: true }).toSQL();
    expect(admin.params).toEqual([clinicId, cutoff.toISOString(), 'clinic_admin', 'automatic', ...IGNORED_PORTAL_ACTIVITY_ACTIONS, 30]);
    expect(admin.sql).toContain('"portal_activity_logs"."actor_role" =');
  });

  it('forces administrator role, current timestamp and no doctor assignment for inserted administrator entries', () => {
    const query = repository.insertAdmin({
      clinicId, actorUserId, action: 'admin_update_doctor', source: 'automatic', summary: 'Reviewed bookings.',
      ...({ doctorId, actorRole: 'doctor', createdAt: new Date('2099-01-01') } as object),
    }).toSQL();
    expect(query.params).toEqual([clinicId, null, actorUserId, 'clinic_admin', 'admin_update_doctor', 'automatic', 'Reviewed bookings.', null, null]);
    expect(query.params.some((value) => value instanceof Date)).toBe(false);
  });

  it('serializes date boundaries and keyset pagination while applying the actor filter', () => {
    const from = new Date('2026-11-19T18:30:00Z');
    const toExclusive = new Date('2026-11-20T18:30:00Z');
    const cursor = { createdAt: '2026-11-20T12:00:00.123Z', id: '00000000-0000-0000-0000-000000000501' };
    const query = repository.listClinic({ clinicId }, { cutoff, from, toExclusive, cursor, order: 'asc', doctorId, limit: 31 }).toSQL();
    expect(query.params).toEqual([
      clinicId, cutoff.toISOString(), doctorId, 'doctor', from.toISOString(), toExclusive.toISOString(),
      cursor.createdAt, cursor.createdAt, cursor.id, 'automatic', ...IGNORED_PORTAL_ACTIVITY_ACTIONS, 31,
    ]);
    expect(query.sql).toContain('"portal_activity_logs"."created_at" asc, "portal_activity_logs"."id" asc');
    expect(query.params.some((value) => value instanceof Date)).toBe(false);
  });
});

function eventHarness(failActivity = false) {
  const writes: Array<{ table: string; values: Record<string, unknown> }> = [];
  const conditions: SQL[] = [];
  const state = { committed: false };
  const tx = {
    insert: (table: Parameters<typeof getTableName>[0]) => ({ values: (values: Record<string, unknown>) => ({ returning: async () => {
      const name = getTableName(table);
      if (failActivity && name === 'portal_activity_logs') throw new Error('Activity write failed');
      writes.push({ table: name, values });
      return [{ id: 'event-1' }];
    } }) }),
    select: () => ({ from: () => ({ where: (condition: SQL) => ({ limit: async () => {
      conditions.push(condition);
      return [{ patientName: 'Patient One', appointmentStart: '2026-11-21 09:30:00', status: 'visited' }];
    } }) }) }),
  };
  const transaction = vi.fn(async (callback: (transaction: typeof tx) => Promise<unknown>) => {
    const result = await callback(tx);
    state.committed = true;
    return result;
  });
  const repo = new AppointmentLifecycleRepository({ transaction } as unknown as Database);
  return { repo, writes, conditions, state, tx, transaction };
}

describe('administrator appointment event capture', () => {
  const event = {
    clinicId, appointmentRequestId: '00000000-0000-0000-0000-000000000501',
    actorType: 'clinic_admin', actorUserId, eventType: 'appointment.visited',
    newValuesJson: { examination_notes: 'Private clinical notes' },
  };

  it('writes the business event and its administrator activity atomically using canonical clinic-scoped appointment details', async () => {
    const h = eventHarness();
    await h.repo.insertAppointmentEvent(event);
    expect(h.transaction).toHaveBeenCalledOnce();
    expect(h.state.committed).toBe(true);
    expect(h.writes.map((write) => write.table)).toEqual(['appointment_events', 'portal_activity_logs']);
    expect(h.writes[1]?.values).toMatchObject({
      clinicId, actorUserId, actorRole: 'clinic_admin', doctorId: null,
      source: 'automatic', summary: 'Marked an appointment as visited for Patient One (2026-11-21, 09:30).',
    });
    expect(JSON.stringify(h.writes[1])).not.toContain('Private');
    const where = connection.db.select().from(appointmentRequests).where(h.conditions[0]).toSQL();
    expect(where.params).toEqual([clinicId, event.appointmentRequestId]);
  });

  it('uses a caller transaction directly and propagates activity failures to roll it back', async () => {
    const h = eventHarness(true);
    await expect(h.repo.insertAppointmentEvent(event, h.tx as unknown as Database)).rejects.toThrow('Activity write failed');
    expect(h.transaction).not.toHaveBeenCalled();
    expect(h.state.committed).toBe(false);
  });
});
