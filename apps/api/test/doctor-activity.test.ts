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
function setup() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-21T10:30:00.000Z'));
  const repository = { list: vi.fn().mockResolvedValue([]), insert: vi.fn().mockResolvedValue([activity()]) };
  const clinics = { findClinicById: vi.fn().mockResolvedValue([{ timezone: 'Asia/Kolkata' }]) };
  const patients = { findById: vi.fn().mockResolvedValue([{ id: targetId, name: 'Asha' }]) };
  const appointments = { findAppointmentById: vi.fn().mockResolvedValue([{ id: targetId, doctorId, patientName: 'Asha', appointmentStart: '2026-11-21 10:00:00' }]) };
  const service = new DoctorActivityService({ db: {} } as DatabaseConnection);
  (service as unknown as { repos: Repositories }).repos = { doctorActivity: repository, clinics, patients, appointmentLifecycle: appointments } as unknown as Repositories;
  return { service, repository, clinics, patients, appointments };
}
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('Doctor activity scope and immutable entries', () => {
  it('derives the doctor, clinic and actor from authentication for every write', async () => {
    const { service, repository } = setup();
    await expect(service.addManual(auth, clinicId, { summary: '  Called the patient back.  ' })).resolves.toMatchObject({ occurredAt: '2026-11-21T04:30:00.000Z' });
    expect(repository.insert).toHaveBeenCalledWith({ clinicId, doctorId, actorUserId: userId, action: 'manual_activity_added', source: 'manual', summary: 'Called the patient back.' });
    await service.recordAutomatic(auth, { action: 'appointment_status_changed', summary: 'Marked an appointment as visited.', targetType: 'appointment', targetId });
    expect(repository.insert).toHaveBeenLastCalledWith({ clinicId, doctorId, actorUserId: userId, action: 'appointment_status_changed', summary: 'Marked an appointment as visited.', source: 'automatic', targetType: 'appointment', targetId });
  });

  it('rejects admin/support sessions, missing doctor links and cross-clinic requests without reading data', async () => {
    const { service, repository, clinics } = setup();
    for (const actor of [ { userId, clinicId, clinicRole: 'clinic_admin' as const }, { userId, clinicId, platformRole: 'support' as const }, { userId, clinicId, clinicRole: 'doctor' as const }, { ...auth, clinicId: targetId } ]) {
      await expect(service.list(actor, clinicId, {})).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(service.addManual(actor, clinicId, { summary: 'entry' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(service.recordClientEvent(actor, clinicId, { event: 'portal_signed_out' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    }
    expect(repository.list).not.toHaveBeenCalled(); expect(repository.insert).not.toHaveBeenCalled(); expect(clinics.findClinicById).not.toHaveBeenCalled();
  });

  it('rejects blank/oversized manual entries and attempts to supply immutable identity or timestamp fields', async () => {
    const { service, repository } = setup();
    for (const body of [{ summary: '  ' }, { summary: 'a'.repeat(1001) }, { summary: 'x', createdAt: '2020-01-01' }, { summary: 'x', doctorId: targetId }, { summary: 'x', source: 'automatic' }]) {
      await expect(service.addManual(auth, clinicId, body)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    expect(repository.insert).not.toHaveBeenCalled();
  });

  it('limits client events to real portal actions and checks appointment ownership', async () => {
    const { service, repository, appointments } = setup();
    await service.recordClientEvent(auth, clinicId, { event: 'consultation_draft_saved', target_id: targetId });
    expect(repository.insert).toHaveBeenCalledWith(expect.objectContaining({ summary: 'Kept consultation notes as a draft in this tab. Patient: Asha (2026-11-21 at 10:00).', targetType: 'appointment', targetId }));
    appointments.findAppointmentById.mockResolvedValueOnce([{ id: targetId, doctorId: targetId }]);
    await expect(service.recordClientEvent(auth, clinicId, { event: 'appointment_viewed', target_id: targetId })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    for (const body of [{ event: 'booking_created' }, { event: 'appointment_viewed' }, { event: 'portal_signed_out', summary: 'arbitrary' }]) {
      await expect(service.recordClientEvent(auth, clinicId, body)).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    }
    expect(repository.insert).toHaveBeenCalledTimes(1);
  });

  it('checks patient clinic membership and gives client events server-owned summaries', async () => {
    const { service, repository, patients } = setup();
    await service.recordClientEvent(auth, clinicId, { event: 'patient_history_viewed', target_id: targetId });
    expect(patients.findById).toHaveBeenCalledWith(clinicId, targetId);
    expect(repository.insert).toHaveBeenCalledWith(expect.objectContaining({ action: 'patient_history_viewed', summary: 'Viewed patient history for Asha.', targetType: 'patient', targetId }));
    patients.findById.mockResolvedValueOnce([]);
    await expect(service.recordClientEvent(auth, clinicId, { event: 'patient_history_viewed', target_id: targetId })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await service.recordClientEvent(auth, clinicId, { event: 'portal_page_viewed', page: 'settings' });
    expect(repository.insert).toHaveBeenLastCalledWith(expect.objectContaining({ summary: 'Opened Settings.' }));
  });
});

describe('Doctor activity range and pagination', () => {
  it('defaults to newest 30 entries in the strict three-calendar-month window', async () => {
    const { service, repository } = setup();
    repository.list.mockResolvedValueOnce(Array.from({ length: 31 }, (_, i) => activity(i + 1)));
    const result = await service.list(auth, clinicId, {});
    expect(repository.list).toHaveBeenCalledWith({ clinicId, doctorId, actorUserId: userId }, {
      cutoff: new Date('2026-08-21T10:30:00.000Z'), toExclusive: new Date('2026-11-21T18:30:00.000Z'), order: 'desc', limit: 31,
    });
    expect(result.entries).toHaveLength(30);
    expect(result).toMatchObject({ timezone: 'Asia/Kolkata', earliestDate: '2026-08-21', todayDate: '2026-11-21', nextCursor: expect.any(String) });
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

  it('clamps the three-month cutoff at month end, preserves time and supports leap years', () => {
    expect(doctorActivityCutoff(new Date('2026-05-31T23:59:42.123Z')).toISOString()).toBe('2026-02-28T23:59:42.123Z');
    expect(doctorActivityCutoff(new Date('2024-05-31T23:59:42.123Z')).toISOString()).toBe('2024-02-29T23:59:42.123Z');
    expect(doctorActivityCutoff(new Date('2026-01-31T00:00:00.000Z')).toISOString()).toBe('2025-10-31T00:00:00.000Z');
  });

  it('uses actual local day boundaries on a daylight-saving transition', () => {
    const start = activityDateStart('2026-11-01', 'America/New_York');
    const end = activityDateStart('2026-11-02', 'America/New_York');
    expect(start.toISOString()).toBe('2026-11-01T04:00:00.000Z');
    expect(end.toISOString()).toBe('2026-11-02T05:00:00.000Z');
    expect(end.getTime() - start.getTime()).toBe(25 * 60 * 60 * 1000);
  });
});
