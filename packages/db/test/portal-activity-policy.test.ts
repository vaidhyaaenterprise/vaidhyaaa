import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { closeDatabaseConnection, createDatabaseConnection } from '../src/client';
import { DoctorActivityRepository } from '../src/repositories/doctor-activity.repository';
import { PortalActivityRepository } from '../src/repositories/portal-activity.repository';
import { IGNORED_PORTAL_ACTIVITY_ACTIONS } from '../src/repositories/portal-activity-policy';

const connection = createDatabaseConnection('postgresql://postgres:postgres@localhost:5432/test');
afterAll(() => closeDatabaseConnection(connection));
const doctor = new DoctorActivityRepository(connection.db);
const portal = new PortalActivityRepository(connection.db);
const scope = {
  clinicId: '00000000-0000-0000-0000-000000000001',
  actorUserId: '00000000-0000-0000-0000-000000000101',
  doctorId: '00000000-0000-0000-0000-000000000201',
};
const migration027Actions = IGNORED_PORTAL_ACTIVITY_ACTIONS.filter(
  (action) => action !== 'portal_signed_in',
);

describe('saved-change activity persistence policy', () => {
  it.each(IGNORED_PORTAL_ACTIVITY_ACTIONS)('prevents both repositories recording %s even if a future caller tries', (action) => {
    const values = { ...scope, action, source: 'automatic' as const, summary: 'An obsolete UI action.' };
    expect(() => doctor.insert(values)).toThrow('Only saved changes');
    expect(() => portal.insertAdmin(values)).toThrow('Only saved changes');
  });

  it('prevents adding new manual audit entries while leaving historical records untouched', () => {
    for (const source of ['manual', 'automatic'] as const) {
      const values = { ...scope, action: 'manual_activity_added', source, summary: 'Manual entry.' };
      expect(() => doctor.insert(values)).toThrow('Only saved changes');
      expect(() => portal.insertAdmin(values)).toThrow('Only saved changes');
    }
  });

  it('excludes sign-ins and other ignored automatic activity before pagination for both feeds', () => {
    const cutoff = new Date('2026-08-22T00:00:00Z');
    for (const query of [doctor.list(scope, { cutoff }).toSQL(), portal.listClinic(scope, { cutoff }).toSQL()]) {
      expect(query.sql).toContain('not ("portal_activity_logs"."source" =');
      expect(query.sql).toContain('"portal_activity_logs"."action" in');
      expect(query.sql.indexOf('"action" in')).toBeLessThan(query.sql.indexOf('order by'));
      expect(query.params).toEqual(expect.arrayContaining([...IGNORED_PORTAL_ACTIVITY_ACTIONS]));
      expect(query.params).toContain('portal_signed_in');
      expect(query.params).not.toContain('portal_signed_out');
      // Filtering only automatic rows preserves the previous manual history.
      expect(query.params).toContain('automatic');
      expect(query.params).not.toContain('manual_activity_added');
    }
  });

  it('cleans only obsolete automatic events and exact login-request duplicates, preserving saved and manual history', () => {
    const migration = readFileSync(join(__dirname, '../migrations/027_saved_changes_activity_policy.sql'), 'utf8');
    const obsoleteDelete = migration.split('-- A retried sign-in request')[0]!;
    expect(obsoleteDelete).toContain("WHERE source = 'automatic'");
    const actions = [...obsoleteDelete.matchAll(/'([a-z_]+)'/g)].map((match) => match[1]).filter((value) => value !== 'automatic');
    expect(actions).toEqual(migration027Actions);
    expect(migration).toContain('PARTITION BY clinic_id, actor_user_id, actor_role, action, target_type, target_id');
    expect(migration).toContain('ORDER BY created_at, id');
    expect(migration).toContain('ranked.request_position > 1');
    expect(migration).toContain('LOCK TABLE public.portal_activity_logs IN SHARE ROW EXCLUSIVE MODE');
    expect(migration).toContain('CREATE UNIQUE INDEX IF NOT EXISTS idx_portal_activity_logs_auth_request_unique');
    expect(migration).toMatch(/WHERE source = 'automatic'\s+AND action = 'portal_signed_in'\s+AND target_type = 'auth_request'/);
  });

  it('enforces the new insert policy in the database for older deployments and compatibility-view writes too', () => {
    const migration = readFileSync(join(__dirname, '../migrations/027_saved_changes_activity_policy.sql'), 'utf8');
    const guard = migration.split('CREATE OR REPLACE FUNCTION public.enforce_portal_activity_saved_changes()')[1]!;
    expect(guard).toContain("NEW.source = 'manual'");
    expect(guard).toContain("NEW.action = 'manual_activity_added'");
    for (const action of migration027Actions) expect(guard).toContain(`'${action}'`);
    expect(guard).toMatch(/THEN\s+RETURN NULL;/);
    expect(guard).toContain('RETURN NEW;');
    expect(guard).toContain('BEFORE INSERT ON public.portal_activity_logs');
    expect(guard).not.toMatch(/BEFORE UPDATE|DELETE FROM/);
  });
});

describe('sign-out activity', () => {
  const values = { ...scope, actorRole: 'doctor' as const, requestId: 'req-auth-retry-1' };
  const target = (params: unknown[]) => params.find((value) => typeof value === 'string' && /^[a-f\d]{64}$/.test(value));

  it('uses a stable scoped request hash for sign-out activity', () => {
    const first = portal.insertSignOut(values).toSQL();
    const retry = portal.insertSignOut(values).toSQL();
    expect(first.params).toEqual(retry.params);
    expect(first.sql).toContain('on conflict do nothing');
    expect(first.params).toContain('portal_signed_out');
    expect(first.params).toContain('automatic');
    expect(first.params).toContain('Signed out of the doctor portal.');
    expect(first.params).not.toContain(values.requestId);
    expect(target(first.params)).toEqual(expect.any(String));
  });

  it('keeps different sign-outs, clinics, users, doctors and roles distinct', () => {
    const first = target(portal.insertSignOut(values).toSQL().params);
    for (const input of [
      { ...values, requestId: 'req-auth-new-2' },
      { ...values, clinicId: '00000000-0000-0000-0000-000000000002' },
      { ...values, actorUserId: '00000000-0000-0000-0000-000000000102' },
      { ...values, doctorId: '00000000-0000-0000-0000-000000000202' },
      { clinicId: scope.clinicId, actorUserId: scope.actorUserId, requestId: values.requestId, actorRole: 'clinic_admin' as const },
    ]) expect(target(portal.insertSignOut(input).toSQL().params)).not.toBe(first);
  });
});
