import { describe, expect, it, vi } from 'vitest';
import { lastValueFrom, of, throwError } from 'rxjs';
import type { ExecutionContext } from '@nestjs/common';
import type { PortalActivityService } from '../src/modules/audit/portal-activity.service';
import type { AppLogger } from '../src/common/logger/logger.service';
import {
  describeAdminActivity,
  PortalActivityInterceptor,
} from '../src/modules/audit/portal-activity.interceptor';

function interceptorSetup(request: Record<string, unknown> = {}) {
  class DoctorsController {}
  function createDoctor() {}
  const context = {
    getClass: () => DoctorsController,
    getHandler: () => createDoctor,
    switchToHttp: () => ({
      getRequest: () => ({
        params: { clinicId: 'clinic' },
        authContext: { userId: 'admin', clinicId: 'clinic', clinicRole: 'clinic_admin' },
        ...request,
      }),
    }),
  } as unknown as ExecutionContext;
  const recordAutomatic = vi.fn().mockResolvedValue(undefined);
  const error = vi.fn();
  const interceptor = new PortalActivityInterceptor(
    { recordAutomatic } as unknown as PortalActivityService,
    { error } as unknown as AppLogger,
  );
  return { context, interceptor, recordAutomatic, error };
}

describe('Admin activity capture', () => {
  it.each(['GET', 'HEAD', 'OPTIONS'])('never captures a %s request, even for a saved-change handler name', async (method) => {
    const { interceptor, context, recordAutomatic } = interceptorSetup({ method });
    await lastValueFrom(interceptor.intercept(context, { handle: () => of({ doctor: { name: 'Dr. Merp' } }) }));
    expect(recordAutomatic).not.toHaveBeenCalled();
  });
  it.each([
    { authContext: undefined },
    { authContext: { userId: 'doctor', clinicId: 'clinic', clinicRole: 'doctor' } },
    { params: { clinicId: 'another-clinic' } },
  ])('does not attribute a different role or clinic to the admin', async (request) => {
    const { interceptor, context, recordAutomatic } = interceptorSetup(request);
    await lastValueFrom(interceptor.intercept(context, { handle: () => of({}) }));
    expect(recordAutomatic).not.toHaveBeenCalled();
  });
  it('records success only and does not make a committed edit appear to fail if logging fails', async () => {
    const { interceptor, context, recordAutomatic, error } = interceptorSetup();
    await expect(
      lastValueFrom(
        interceptor.intercept(context, { handle: () => throwError(() => new Error('Conflict')) }),
      ),
    ).rejects.toThrow('Conflict');
    expect(recordAutomatic).not.toHaveBeenCalled();
    recordAutomatic.mockRejectedValueOnce(new Error('Log unavailable'));
    const result = { doctor: { name: 'Dr. Merp' } };
    await expect(
      lastValueFrom(interceptor.intercept(context, { handle: () => of(result) })),
    ).resolves.toBe(result);
    expect(recordAutomatic).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledOnce();
  });
  it.each([
    ['ClinicClinicalController', 'searchPatientHistory'],
    ['AppointmentsController', 'getAppointment'],
    ['ClinicClinicalController', 'getCall'],
    ['CallInboxController', 'getCallDetail'],
  ])('does not capture reads or views even when successful: %s.%s', (controller, handler) => {
    expect(describeAdminActivity(controller!, handler!, {}, { phone: '9876543210' }, { data: { patients: [{}] }, meta: {} })).toBeNull();
  });
  it('records doctor creation without copying login credentials', () => {
    const entry = describeAdminActivity(
      'DoctorsController',
      'createDoctor',
      {},
      {},
      { doctor: { id: 'doctor', name: 'Dr. Merp' }, password: 'private-password' },
    );
    expect(entry).toMatchObject({
      action: 'admin_create_doctor',
      summary: 'Added a doctor: Dr. Merp.',
    });
    expect(JSON.stringify(entry)).not.toContain('private-password');
  });
  it.each([
    ['AppointmentsController', 'createManualAppointment'],
    ['AppointmentsController', 'markVisited'],
    ['AppointmentsController', 'cancelAppointment'],
    ['ClinicClinicalController', 'patchBookingRule'],
    ['ClinicClinicalController', 'replaceDoctorSchedules'],
    ['ClinicClinicalController', 'createHoliday'],
    ['ClinicClinicalController', 'patchHoliday'],
    ['ClinicClinicalController', 'previewHours'],
    ['KnowledgeController', 'getEmbeddingStatus'],
    ['SlotReconciliationController', 'runClinic'],
  ])('does not duplicate atomic captures or log background work: %s.%s', (controller, handler) => {
    expect(describeAdminActivity(controller!, handler!, {}, {}, {})).toBeNull();
  });
  it.each([
    ['ClinicProfileController', 'patchProfile'],
    ['ClinicSettingsController', 'patchSettings'],
    ['ClinicUsersController', 'updateLogin'],
    ['ClinicClinicalController', 'patchDoctorService'],
    ['ClinicClinicalController', 'replaceHours'],
    ['KnowledgeController', 'patchKnowledgeEntry'],
    ['SlotReconciliationController', 'retry'],
  ])('captures the remaining portal edits: %s.%s', (controller, handler) => {
    expect(describeAdminActivity(controller!, handler!, {}, {}, {})).toMatchObject({
      action: expect.stringMatching(/^admin_/),
      summary: expect.any(String),
    });
  });
});
