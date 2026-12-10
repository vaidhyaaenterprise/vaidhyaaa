import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Repositories } from '@vaidya/db';

import { ClinicClinicalService } from '../src/modules/clinic-setup/clinic-clinical.service';

const CLINIC_ID = '00000000-0000-0000-0000-000000000001';
const CALLBACK_ID = '00000000-0000-0000-0000-000000000101';

const pendingRow = {
  id: CALLBACK_ID,
  clinicId: CLINIC_ID,
  patientName: 'Karthi',
  patientPhone: '9876543210',
  reason: 'Treatment cost question',
  status: 'pending',
  sourceSessionId: null,
  sourceCallId: null,
  createdAt: new Date('2026-11-26T10:00:00Z'),
  updatedAt: new Date('2026-11-26T10:00:00Z'),
};

function createHarness() {
  const appointmentLifecycle = {
    completePendingCallbackRequest: vi.fn(),
    findCallbackRequestById: vi.fn(),
  };
  const service = Object.create(ClinicClinicalService.prototype) as ClinicClinicalService;
  Object.defineProperty(service, 'repos', {
    value: { appointmentLifecycle } as unknown as Repositories,
  });
  return { service, appointmentLifecycle };
}

describe('ClinicClinicalService.completeCallbackRequest', () => {
  beforeEach(() => vi.clearAllMocks());

  it('completes a pending callback and returns the portal response shape', async () => {
    const { service, appointmentLifecycle } = createHarness();
    appointmentLifecycle.completePendingCallbackRequest.mockResolvedValue([
      {
        ...pendingRow,
        status: 'completed',
        updatedAt: new Date('2026-11-26T11:00:00Z'),
      },
    ]);

    await expect(service.completeCallbackRequest(CLINIC_ID, CALLBACK_ID)).resolves.toEqual({
      id: CALLBACK_ID,
      clinic_id: CLINIC_ID,
      patient_name: 'Karthi',
      patient_phone: '9876543210',
      reason: 'Treatment cost question',
      status: 'completed',
      source_session_id: null,
      source_call_id: null,
      created_at: '2026-11-26T10:00:00.000Z',
      updated_at: '2026-11-26T11:00:00.000Z',
    });
    expect(appointmentLifecycle.completePendingCallbackRequest).toHaveBeenCalledWith(
      CLINIC_ID,
      CALLBACK_ID,
    );
    expect(appointmentLifecycle.findCallbackRequestById).not.toHaveBeenCalled();
  });

  it('is idempotent when the callback was already completed', async () => {
    const { service, appointmentLifecycle } = createHarness();
    appointmentLifecycle.completePendingCallbackRequest.mockResolvedValue([]);
    appointmentLifecycle.findCallbackRequestById.mockResolvedValue([
      { ...pendingRow, status: 'completed' },
    ]);

    await expect(service.completeCallbackRequest(CLINIC_ID, CALLBACK_ID)).resolves.toMatchObject({
      id: CALLBACK_ID,
      status: 'completed',
    });
  });

  it('does not leak callback records from another clinic', async () => {
    const { service, appointmentLifecycle } = createHarness();
    appointmentLifecycle.completePendingCallbackRequest.mockResolvedValue([]);
    appointmentLifecycle.findCallbackRequestById.mockResolvedValue([]);

    await expect(service.completeCallbackRequest(CLINIC_ID, CALLBACK_ID)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Callback request not found.',
    });
  });

  it('never reopens or completes a cancelled callback', async () => {
    const { service, appointmentLifecycle } = createHarness();
    appointmentLifecycle.completePendingCallbackRequest.mockResolvedValue([]);
    appointmentLifecycle.findCallbackRequestById.mockResolvedValue([
      { ...pendingRow, status: 'cancelled' },
    ]);

    await expect(service.completeCallbackRequest(CLINIC_ID, CALLBACK_ID)).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Only pending callback requests can be completed.',
    });
  });
});
