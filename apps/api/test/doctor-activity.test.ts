import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseConnection, Repositories } from '@vaidya/db';
import { type AuthContext } from '@vaidya/shared';
import { DoctorActivityService } from '../src/modules/audit/doctor-activity.service';
import { activityDateStart, doctorActivityCutoff } from '../src/modules/audit/doctor-activity.time';

const clinicId = '10000000-0000-4000-8000-000000000001';
const doctorId = '20000000-0000-4000-8000-000000000001';
const userId = '30000000-0000-4000-8000-000000000001';
const targetId = '40000000-0000-4000-8000-000000000001';
const auth: AuthContext = { clinicRole: 'doctor', clinicId, doctorId, userId };
const activity = (i = 1) => ({ id: `50000000-0000-4000-8000-${String(i).padStart(12, '0')}`, action: 'manual_activity_added', summary: 'A manual activity', source: 'manual' as const, createdAt: new Date('2026-11-21T04:30:00.000Z') });
function setup(activityLogVisibleDays?: number) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-21T10:30:00.000Z'));
  const repository = { list: vi.fn().mockResolvedValue([]), insert: vi.fn().mockResolvedValue([activity()]) };
  const clinics = { findClinicById: vi.fn().mockResolvedValue([{ timezone: 'Asia/Kolkata' }]) };
  const patients = { findById: vi.fn().mockResolvedValue([{ id: targetId, name: 'Asha' }]) };
  const appointments = { findAppointmentById: vi.fn().mockResolvedValue([{ id: targetId, doctorId, patientName: 'Asha', appointmentStart: '2026-11-21 10:00:00' }]) };
  const service = new DoctorActivityService({ db: {} } as DatabaseConnection);
  const platform = {
    findClinicSubscription: vi.fn().mockResolvedValue([{ activityLogVisibleDays }]),
  };
  (service as unknown as { repos: Repositories }).repos = {
    doctorActivity: repository,
    clinics,
    patients,
    platform,
    appointmentLifecycle: appointments,
  } as unknown as Repositories;
  return { service, repository, clinics, patients, appointments };
}
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('Doctor activity scope and saved-change policy', () => {
  it('derives the doctor, clinic and actor from authentication for server-owned saved changes', async () => {
    const { service, repository } = setup();
    await service.recordAutomatic(auth, { action: 'appointment_status_changed', summary: 'Marked an appointment as visited.', targetType: 'appointment', targetId });
    expect(repository.insert).toHaveBeenLastCalledWith({ clinicId, doctorId, actorUserId: userId, action: 'appointment_status_changed', summary: 'Marked an appointment as visited.', source: 'automatic', targetType: 'appointment', targetId });
  });

  it('rejects admin/support sessions, missing doctor links and cross-clinic requests without reading data', async () => {
    const { service, repository, clinics } = setup();
    for (const actor of [ { userId, clinicId, clinicRole: 'clinic_admin' as const }, { userId, clinicId, platformRole: 'support' as const }, { userId, clinicId, clinicRole: 'doctor' as const }, { ...auth, clinicId: targetId } ]) {
      await expect(service.list(actor, clinicId, {})).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(service.recordClientEvent(actor, clinicId, { event: 'portal_signed_out' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    }
    expect(repository.list).not.toHaveBeenCalled(); expect(repository.insert).not.toHaveBeenCalled(); expect(clinics.findClinicById).not.toHaveBeenCalled();
  });

  it.each([
    { event: 'portal_page_viewed', page: 'settings' },
    { event: 'patient_history_viewed', target_id: targetId },
    { event: 'appointment_viewed', target_id: targetId },
    { event: 'consultation_started', target_id: targetId },
    { event: 'consultation_skipped', target_id: targetId },
    { event: 'consultation_draft_saved', target_id: targetId },
  ])('ignores legacy $event before any target lookup or insert', async (body) => {
    const { service, repository, patients, appointments } = setup();
    await expect(service.recordClientEvent(auth, clinicId, body)).resolves.toEqual({ ignored: true });
    expect(repository.insert).not.toHaveBeenCalled();
    expect(patients.findById).not.toHaveBeenCalled();
    expect(appointments.findAppointmentById).not.toHaveBeenCalled();
  });

  it('acknowledges a legacy sign-out event without recording it', async () => {
    const { service, repository } = setup();
    await expect(service.recordClientEvent(auth, clinicId, { event: 'portal_signed_out' })).resolves.toEqual({ ignored: true });
    expect(repository.insert).not.toHaveBeenCalled();
  });

  it('rejects client-forged logins, saved changes and supplied log facts', async () => {
    const { service, repository } = setup();
    for (const body of [{ event: 'portal_signed_in' }, { event: 'booking_created' }, { event: 'portal_signed_out', summary: 'arbitrary' }, { summary: 'Manual entry' }]) {
      await expect(service.recordClientEvent(auth, clinicId, body)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    expect(repository.insert).not.toHaveBeenCalled();
  });
});

describe('Doctor activity range and pagination', () => {
  it('defaults to newest 30 entries in the 60-day window', async () => {
    const { service, repository } = setup();
    repository.list.mockResolvedValueOnce(Array.from({ length: 31 }, (_, i) => activity(i + 1)));
    const result = await service.list(auth, clinicId, {});
    expect(repository.list).toHaveBeenCalledWith(
      { clinicId, doctorId, actorUserId: userId },
      {
        cutoff: new Date('2026-09-22T10:30:00.000Z'),
        toExclusive: new Date('2026-11-21T18:30:00.000Z'),
        order: 'desc',
        limit: 31,
      },
    );
    expect(result.entries).toHaveLength(30);
    expect(result).toMatchObject({
      timezone: 'Asia/Kolkata',
      earliestDate: '2026-09-22',
      todayDate: '2026-11-21',
      nextCursor: expect.any(String),
      visibleDays: 60,
    });
    await service.list(auth, clinicId, { cursor: result.nextCursor });
    expect(repository.list).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ cursor: { id: activity(30).id, createdAt: '2026-11-21T04:30:00.000Z' } }));
    await expect(service.list(auth, clinicId, { cursor: result.nextCursor, order: 'asc' })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('includes every instant of the requested clinic-local day and supports oldest-first ordering', async () => {
    const { service, repository } = setup();
    await service.list(auth, clinicId, { from: '2026-11-20', to: '2026-11-20', order: 'asc' });
    expect(repository.list).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ from: new Date('2026-11-19T18:30:00.000Z'), toExclusive: new Date('2026-11-20T18:30:00.000Z'), order: 'asc' }));
  });

  it('rejects invalid/reversed, expired and future ranges and arbitrary doctor query fields', async () => {
    const { service, repository } = setup();
    for (const query of [ { from: '2026-02-30' }, { from: '2026-08-20' }, { to: '2026-11-22' }, { from: '2026-11-20', to: '2026-11-19' }, { doctor_id: targetId }, { order: 'random' }, { cursor: 'not-json' } ]) {
      await expect(service.list(auth, clinicId, query)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    expect(repository.list).not.toHaveBeenCalled();
  });

  it('limits a doctor on Basic to the most recent 30 days', async () => {
    const { service, repository } = setup(30);
    await expect(service.list(auth, clinicId, {})).resolves.toMatchObject({
      visibleDays: 30,
      earliestDate: '2026-10-22',
    });
    expect(repository.list).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ cutoff: new Date('2026-10-22T10:30:00.000Z') }),
    );
    await expect(service.list(auth, clinicId, { from: '2026-10-21' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
  });

  it('applies exact day retention across month boundaries', () => {
    expect(doctorActivityCutoff(new Date('2026-05-31T23:59:42.123Z')).toISOString()).toBe(
      '2026-04-01T23:59:42.123Z',
    );
    expect(doctorActivityCutoff(new Date('2024-05-31T23:59:42.123Z')).toISOString()).toBe(
      '2024-04-01T23:59:42.123Z',
    );
    expect(doctorActivityCutoff(new Date('2026-01-31T00:00:00.000Z')).toISOString()).toBe(
      '2025-12-02T00:00:00.000Z',
    );
  });

  it('uses actual local day boundaries on a daylight-saving transition', () => {
    const start = activityDateStart('2026-11-01', 'America/New_York');
    const end = activityDateStart('2026-11-02', 'America/New_York');
    expect(start.toISOString()).toBe('2026-11-01T04:00:00.000Z');
    expect(end.toISOString()).toBe('2026-11-02T05:00:00.000Z');
    expect(end.getTime() - start.getTime()).toBe(25 * 60 * 60 * 1000);
  });
});
