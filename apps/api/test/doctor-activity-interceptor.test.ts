import { type ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@vaidya/shared';

import { AUTH_CONTEXT_KEY } from '../src/common/guards/auth.guard';
import type { AppLogger } from '../src/common/logger/logger.service';
import {
  describeDoctorActivity,
  DoctorActivityInterceptor,
} from '../src/modules/audit/doctor-activity.interceptor';
import type { DoctorActivityService } from '../src/modules/audit/doctor-activity.service';

const auth = {
  userId: 'user-1',
  clinicId: 'clinic-1',
  clinicRole: 'doctor',
  doctorId: 'doctor-1',
} as AuthContext;

function context(overrides: Record<string, unknown> = {}): ExecutionContext {
  class AppointmentsController {}
  function getAppointment() {}
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        id: 'req-1',
        params: { clinicId: 'clinic-1', appointmentId: 'appointment-1' },
        query: {},
        [AUTH_CONTEXT_KEY]: auth,
        ...overrides,
      }),
    }),
    getClass: () => AppointmentsController,
    getHandler: () => getAppointment,
  } as unknown as ExecutionContext;
}

function setup() {
  const recordAutomatic = vi.fn().mockResolvedValue(undefined);
  const error = vi.fn();
  const interceptor = new DoctorActivityInterceptor(
    { recordAutomatic } as unknown as DoctorActivityService,
    { error } as unknown as AppLogger,
  );
  return { recordAutomatic, error, interceptor };
}

describe('automatic doctor activity capture', () => {
  it('records an appointment view using the authenticated actor without duplicating clinical notes', async () => {
    const { interceptor, recordAutomatic } = setup();
    const result = {
      appointment: {
        id: 'appointment-1',
        patient_name: 'Rajan',
        status: 'visited',
        appointment_start: '2026-11-21 09:30:00',
      },
      patient_visit: { examination_notes: 'Private notes', diagnosis: 'Private diagnosis' },
    };
    await expect(
      lastValueFrom(interceptor.intercept(context(), { handle: () => of(result) })),
    ).resolves.toBe(result);
    expect(recordAutomatic).toHaveBeenCalledWith(auth, {
      action: 'appointment_viewed',
      summary: 'Viewed appointment details for Rajan (2026-11-21, 09:30).',
      targetType: 'appointment',
      targetId: 'appointment-1',
    });
    expect(JSON.stringify(recordAutomatic.mock.calls)).not.toContain('Private');
  });

  it.each([
    { [AUTH_CONTEXT_KEY]: undefined },
    { [AUTH_CONTEXT_KEY]: { ...auth, clinicRole: 'clinic_admin' } },
    { [AUTH_CONTEXT_KEY]: { ...auth, doctorId: null } },
    { params: { clinicId: 'another-clinic' } },
  ])('does not attribute another role or clinic to the doctor', async (request) => {
    const { interceptor, recordAutomatic } = setup();
    await lastValueFrom(interceptor.intercept(context(request), { handle: () => of({}) }));
    expect(recordAutomatic).not.toHaveBeenCalled();
  });

  it('does not record a failed or rejected mutation as completed', async () => {
    const { interceptor, recordAutomatic } = setup();
    await expect(
      lastValueFrom(
        interceptor.intercept(context(), { handle: () => throwError(() => new Error('Conflict')) }),
      ),
    ).rejects.toThrow('Conflict');
    await lastValueFrom(
      interceptor.intercept(context(), {
        handle: () => of({ success: false, error: { code: 'CONFLICT' } }),
      }),
    );
    expect(recordAutomatic).not.toHaveBeenCalled();
  });

  it('keeps patient information accessible if read logging fails, and reports the failure', async () => {
    const { interceptor, recordAutomatic, error } = setup();
    recordAutomatic.mockRejectedValueOnce(new Error('Database failed'));
    const result = { appointment: { id: 'appointment-1', status: 'visited' } };
    await expect(
      lastValueFrom(interceptor.intercept(context(), { handle: () => of(result) })),
    ).resolves.toBe(result);
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining('appointment_viewed'),
      undefined,
      'DoctorActivityInterceptor',
    );
  });

  it('records history searches without retaining patient search text or phone numbers', () => {
    const entry = describeDoctorActivity(
      'ClinicClinicalController',
      'searchPatientHistory',
      {},
      { phone: '9876543210', name: 'Rajan', date: '2026-11-21' },
      { patients: [{ id: 'one' }] },
    );
    expect(entry?.summary).toBe(
      'Searched patient history by phone number, patient name, appointment date (2026-11-21); 1 patient found.',
    );
    expect(JSON.stringify(entry)).not.toMatch(/9876543210|Rajan/);
  });

  it.each([
    ['AppointmentsController', 'updateAppointmentStatus'],
    ['AppointmentsController', 'markVisited'],
    ['ClinicClinicalController', 'replaceDoctorSchedules'],
    ['ClinicClinicalController', 'patchBookingRule'],
    ['ClinicClinicalController', 'createHoliday'],
    ['ClinicClinicalController', 'patchHoliday'],
  ])('does not duplicate a transactional log for %s.%s', (controller, handler) => {
    expect(describeDoctorActivity(controller!, handler!, {}, {}, {})).toBeNull();
  });

  it('recognizes API envelopes when recording appointment views', () => {
    expect(
      describeDoctorActivity(
        'AppointmentsController',
        'getAppointment',
        { appointmentId: 'one' },
        {},
        { success: true, data: { appointment: { patient_name: 'Asha' } } },
      ),
    ).toMatchObject({
      action: 'appointment_viewed',
      summary: 'Viewed appointment details for Asha.',
    });
  });

  it.each([
    'listAppointments',
    'getDoctorAnalytics',
    'listAvailableSlots',
    'listAppointmentActivity',
  ])('does not generate logs from background reads: %s', (handler) => {
    expect(describeDoctorActivity('AppointmentsController', handler, {}, {}, {})).toBeNull();
  });
  it.each(['previewBookingRuleChange', 'previewHoliday', 'listHolidays', 'listDoctorSchedules'])(
    'does not treat a preview or settings refresh as a saved change: %s',
    (handler) => {
      expect(describeDoctorActivity('ClinicClinicalController', handler, {}, {}, {})).toBeNull();
    },
  );
});
