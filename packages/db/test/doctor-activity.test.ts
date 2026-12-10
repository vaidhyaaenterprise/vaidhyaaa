import { IGNORED_PORTAL_ACTIVITY_ACTIONS } from '../src/repositories/portal-activity-policy';
import { afterAll, describe, expect, it, vi } from 'vitest';

import { closeDatabaseConnection, createDatabaseConnection, type Database } from '../src/client';
import {
  DoctorActivityRepository,
  type DoctorActivityInsert,
} from '../src/repositories/doctor-activity.repository';

// Compile lazy Postgres.js queries without connecting to a live database.
const connection = createDatabaseConnection('postgresql://postgres:postgres@localhost:5432/test');
afterAll(() => closeDatabaseConnection(connection));
const repository = new DoctorActivityRepository(connection.db);
const scope = {
  clinicId: '00000000-0000-0000-0000-000000000001',
  doctorId: '00000000-0000-0000-0000-000000000201',
  actorUserId: '00000000-0000-0000-0000-000000000101',
};
const cutoff = new Date('2026-08-21T12:34:56.789Z');

describe('Doctor activity persistence', () => {
  it('scopes every list to the authenticated clinic, doctor and acting user, retaining only recent entries', () => {
    const query = repository.list(scope, { cutoff }).toSQL();
    expect(query.params).toEqual([
      scope.clinicId, scope.doctorId, scope.actorUserId, 'doctor', cutoff.toISOString(), 'automatic', ...IGNORED_PORTAL_ACTIVITY_ACTIONS, 30,
    ]);
    expect(query.sql).toContain('"clinic_id" =');
    expect(query.sql).toContain('"doctor_id" =');
    expect(query.sql).toContain('"actor_user_id" =');
    expect(query.sql).toContain('"created_at" >=');
    expect(query.sql).toContain('order by "portal_activity_logs"."created_at" desc, "portal_activity_logs"."id" desc');
  });

  it('uses inclusive From and exclusive next-day To bounds without weakening retention', () => {
    const from = new Date('2026-11-19T18:30:00Z');
    const toExclusive = new Date('2026-11-20T18:30:00Z');
    const query = repository.list(scope, { cutoff, from, toExclusive }).toSQL();
    expect(query.params).toEqual([
      scope.clinicId, scope.doctorId, scope.actorUserId, 'doctor', cutoff.toISOString(),
      from.toISOString(), toExclusive.toISOString(), 'automatic', ...IGNORED_PORTAL_ACTIVITY_ACTIONS, 30,
    ]);
    expect(query.sql.match(/"created_at" >=/g)).toHaveLength(2);
    expect(query.sql).toContain('"created_at" <');
    expect(query.params.some((value) => value instanceof Date)).toBe(false);
  });

  it.each(['asc', 'desc'] as const)('paginates %s deterministically through entries sharing a timestamp', (order) => {
    const cursor = {
      createdAt: '2026-11-21T12:00:00.123Z',
      id: '00000000-0000-0000-0000-000000000501',
    };
    const query = repository.list(scope, { cutoff, order, cursor, limit: 31 }).toSQL();
    const operator = order === 'asc' ? '>' : '<';
    expect(query.sql).toContain(`"created_at" ${operator}`);
    expect(query.sql).toContain(`"id" ${operator}`);
    expect(query.sql).toContain(`"created_at" ${order}, "portal_activity_logs"."id" ${order}`);
    expect(query.params).toContain(cursor.id);
    expect(query.params.filter((value) => value === cursor.createdAt)).toHaveLength(2);
    expect(query.params.at(-1)).toBe(31);
    expect(query.params.some((value) => value instanceof Date)).toBe(false);
  });

  it('does not accept an inserted timestamp, ID or other undeclared columns', () => {
    const query = repository.insert({
      ...scope, action: 'appointment_visited', source: 'automatic', summary: 'Reviewed the follow-up queue.',
      createdAt: new Date('2099-01-01T00:00:00Z'),
      id: '00000000-0000-0000-0000-000000000999',
      updatedAt: new Date(),
    } as DoctorActivityInsert).toSQL();
    expect(query.params).toEqual([
      scope.clinicId, scope.doctorId, scope.actorUserId, 'doctor', 'appointment_visited', 'automatic',
      'Reviewed the follow-up queue.', null, null,
    ]);
    expect(query.sql).toContain('default');
  });

  it('writes a canonical mutation activity through the supplied transaction, never the outer connection', () => {
    const insert = vi.fn(() => { throw new Error('Activity escaped the transaction'); });
    const scoped = new DoctorActivityRepository({ insert } as unknown as Database);
    const query = scoped.insert({
      ...scope, action: 'appointment_visited', source: 'automatic', summary: 'Marked an appointment as visited.',
    }, connection.db).toSQL();
    expect(query.sql).toContain('insert into "portal_activity_logs"');
    expect(insert).not.toHaveBeenCalled();
  });

  it('physically deletes strictly expired rows in locked bounded oldest-first batches', () => {
    const query = repository.deleteExpired(cutoff, 100).toSQL();
    expect(query.sql).toContain('delete from "portal_activity_logs"');
    expect(query.sql).toContain('for update skip locked');
    expect(query.sql).toContain('order by "portal_activity_logs"."created_at" asc');
    expect(query.sql.match(/"created_at" </g)).toHaveLength(2);
    expect(query.params).toEqual([cutoff.toISOString(), 100, cutoff.toISOString()]);
    expect(query.params.some((value) => value instanceof Date)).toBe(false);
    expect(query.sql).toContain('returning "id"');
  });
});
