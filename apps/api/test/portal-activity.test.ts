import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseConnection, Repositories } from '@vaidya/db';
import type { AuthContext } from '@vaidya/shared';
import { PortalActivityService } from '../src/modules/audit/portal-activity.service';

const clinicId = '10000000-0000-4000-8000-000000000001';
const doctorId = '20000000-0000-4000-8000-000000000001';
const userId = '30000000-0000-4000-8000-000000000001';
const targetId = '40000000-0000-4000-8000-000000000001';
const auth: AuthContext = { clinicRole: 'clinic_admin', clinicId, userId };
const activity = (i = 1) => ({
  id: `50000000-0000-4000-8000-${String(i).padStart(12, '0')}`, action: 'manual_activity_added',
  summary: 'A manual activity', source: 'manual' as const, createdAt: new Date('2026-11-21T04:30:00.000Z'),
  actorRole: 'clinic_admin' as const, doctorId: null, actorName: 'Clinic manager', actorEmail: null, doctorName: null,
});
function setup(activityLogVisibleDays?: number) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-21T10:30:00.000Z'));
  const repository = { listClinic: vi.fn().mockResolvedValue([]), insertAdmin: vi.fn().mockResolvedValue([activity()]) };
  const clinics = { findClinicById: vi.fn().mockResolvedValue([{ timezone: 'Asia/Kolkata' }]) };
  const clinical = { listDoctors: vi.fn().mockResolvedValue([{ id: doctorId, name: 'Dr Asha', active: true }, { id: targetId, name: 'Dr Bala', active: false }]) };
  const patients = { findById: vi.fn().mockResolvedValue([{ id: targetId, name: 'Asha' }]) };
  const clinicalSetup = { findCall: vi.fn().mockResolvedValue([{ id: targetId, startedAt: new Date('2026-11-21T04:30:00.000Z'), createdAt: new Date('2026-11-21T04:30:00.000Z') }]) };
  const users = { findUserById: vi.fn().mockResolvedValue([{ name: 'Clinic manager' }]) };
  const service = new PortalActivityService({ db: {} } as DatabaseConnection);
  const platform = {
    findClinicSubscription: vi.fn().mockResolvedValue([{ activityLogVisibleDays }]),
  };
  (service as unknown as { repos: Repositories }).repos = {
    portalActivity: repository,
    clinics,
    clinical,
    patients,
    clinicalSetup,
    users,
    platform,
  } as unknown as Repositories;
  return { service, repository, clinics, clinical, patients, clinicalSetup, users };
}
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('Clinic administrator activity access and actors', () => {
  it('lists both doctor and administrator activity only for the authenticated clinic', async () => {
    const { service, repository } = setup();
    repository.listClinic.mockResolvedValueOnce([activity(), { ...activity(2), actorRole: 'doctor', actorName: 'Login user', doctorId, doctorName: 'Dr Asha' }]);
    const result = await service.list(auth, clinicId, {});
    expect(repository.listClinic).toHaveBeenCalledWith(
      { clinicId },
      expect.objectContaining({
        cutoff: new Date('2026-09-22T10:30:00.000Z'),
        limit: 31,
        order: 'desc',
      }),
    );
    expect(result.entries).toMatchObject([
      { actorRole: 'clinic_admin', actorName: 'Clinic manager', doctorId: null },
      { actorRole: 'doctor', actorName: 'Dr Asha', doctorId },
    ]);
    expect(result.doctors).toEqual([
      { id: doctorId, name: 'Dr Asha' },
      { id: targetId, name: 'Dr Bala' },
    ]);
    expect(result).toMatchObject({
      earliestDate: '2026-09-22',
      todayDate: '2026-11-21',
      timezone: 'Asia/Kolkata',
      visibleDays: 60,
    });
  });

  it('limits a clinic administrator to the activity window included in the plan', async () => {
    const { service, repository } = setup(30);
    await expect(service.list(auth, clinicId, {})).resolves.toMatchObject({
      visibleDays: 30,
      earliestDate: '2026-10-22',
    });
    expect(repository.listClinic).toHaveBeenCalledWith(
      { clinicId },
      expect.objectContaining({ cutoff: new Date('2026-10-22T10:30:00.000Z') }),
    );
    await expect(service.list(auth, clinicId, { from: '2026-10-21' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
  });

  it('rejects doctor/platform/support, missing clinic and cross-clinic identities without data access', async () => {
    const { service, repository, clinics } = setup();
    for (const actor of [{ userId, clinicId, clinicRole: 'doctor' as const, doctorId }, { userId, platformRole: 'platform_admin' as const }, { userId, clinicId, platformRole: 'support' as const }, { userId, clinicRole: 'clinic_admin' as const }, { ...auth, clinicId: targetId }]) {
      await expect(service.list(actor, clinicId, {})).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(service.recordClientEvent(actor, clinicId, { event: 'portal_signed_out' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    }
    expect(repository.listClinic).not.toHaveBeenCalled(); expect(repository.insertAdmin).not.toHaveBeenCalled(); expect(clinics.findClinicById).not.toHaveBeenCalled();
  });

  it('uses authenticated administrator attribution for server-owned saved changes', async () => {
    const { service, repository } = setup();
    await service.recordAutomatic(auth, { action: 'clinic_details_updated', summary: 'Updated clinic details.' });
    expect(repository.insertAdmin).toHaveBeenLastCalledWith({ clinicId, actorUserId: userId, action: 'clinic_details_updated', source: 'automatic', summary: 'Updated clinic details.' });
    await expect(service.recordAutomatic({ userId, clinicId, clinicRole: 'doctor', doctorId }, { action: 'x', summary: 'x' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('Clinic activity filters, sorting and pagination', () => {
  it('restricts a selected doctor and filters a complete clinic-local day', async () => {
    const { service, repository } = setup();
    await service.list(auth, clinicId, { doctor_id: doctorId, from: '2026-11-20', to: '2026-11-20', order: 'asc' });
    expect(repository.listClinic).toHaveBeenLastCalledWith({ clinicId }, expect.objectContaining({ doctorId, from: new Date('2026-11-19T18:30:00.000Z'), toExclusive: new Date('2026-11-20T18:30:00.000Z'), order: 'asc' }));
    await service.list(auth, clinicId, { actor_role: 'clinic_admin' });
    expect(repository.listClinic).toHaveBeenLastCalledWith({ clinicId }, expect.objectContaining({ adminOnly: true }));
  });

  it('rejects cross-clinic/unknown doctors, incompatible actor filters and invalid date windows', async () => {
    const { service, repository } = setup();
    await expect(service.list(auth, clinicId, { doctor_id: userId })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    for (const query of [{ doctor_id: doctorId, actor_role: 'clinic_admin' }, { actor_role: 'doctor' }, { from: '2026-02-30' }, { from: '2026-08-20' }, { to: '2026-11-22' }, { from: '2026-11-20', to: '2026-11-19' }, { actor_user_id: userId }, { cursor: 'not-json' }]) {
      await expect(service.list(auth, clinicId, query)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    expect(repository.listClinic).not.toHaveBeenCalled();
  });

  it('shows 30 entries per page and binds pagination to the clinic and all active filters', async () => {
    const { service, repository } = setup();
    repository.listClinic.mockResolvedValueOnce(Array.from({ length: 31 }, (_, index) => activity(index + 1)));
    const result = await service.list(auth, clinicId, { doctor_id: doctorId });
    expect(result.entries).toHaveLength(30);
    expect(result.nextCursor).toEqual(expect.any(String));
    await service.list(auth, clinicId, { doctor_id: doctorId, cursor: result.nextCursor });
    expect(repository.listClinic).toHaveBeenLastCalledWith({ clinicId }, expect.objectContaining({ cursor: { id: activity(30).id, createdAt: '2026-11-21T04:30:00.000Z' } }));
    for (const query of [{ cursor: result.nextCursor }, { cursor: result.nextCursor, doctor_id: targetId }, { cursor: result.nextCursor, actor_role: 'clinic_admin' }, { cursor: result.nextCursor, doctor_id: doctorId, order: 'asc' }]) {
      await expect(service.list(auth, clinicId, query)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    }
  });
});

describe('Administrator portal events', () => {
  it.each([
    { event: 'patient_history_viewed', target_id: targetId },
    { event: 'call_viewed', target_id: targetId },
    { event: 'inbox_item_viewed' },
    { event: 'portal_page_viewed', page: 'activity-log' },
  ])('ignores legacy $event without looking up targets or recording activity', async (body) => {
    const { service, repository, patients, clinicalSetup, users } = setup();
    await expect(service.recordClientEvent(auth, clinicId, body)).resolves.toEqual({ ignored: true });
    expect(patients.findById).not.toHaveBeenCalled();
    expect(clinicalSetup.findCall).not.toHaveBeenCalled();
    expect(users.findUserById).not.toHaveBeenCalled();
    expect(repository.insertAdmin).not.toHaveBeenCalled();
  });

  it('acknowledges a legacy sign-out event without recording it', async () => {
    const { service, repository } = setup();
    await expect(service.recordClientEvent(auth, clinicId, { event: 'portal_signed_out' })).resolves.toEqual({ ignored: true });
    expect(repository.insertAdmin).not.toHaveBeenCalled();
  });

  it('rejects forged logins, changes, manual facts and invalid event payloads', async () => {
    const { service, repository } = setup();
    for (const body of [{ event: 'portal_signed_in' }, { event: 'booking_created' }, { event: 'consultation_started', target_id: targetId }, { event: 'call_viewed' }, { event: 'inbox_item_viewed', target_id: targetId }, { event: 'portal_signed_out', summary: 'Forged' }, { summary: 'Manual entry' }]) {
      await expect(service.recordClientEvent(auth, clinicId, body)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    expect(repository.insertAdmin).not.toHaveBeenCalled();
  });
});
