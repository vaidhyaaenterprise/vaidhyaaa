import { describe, expect, it, vi } from 'vitest';
import type { FastifyRequest } from 'fastify';
import { SarvamToolsController } from '../src/modules/sarvam-tools/sarvam-tools.controller';

const clinicId = '00000000-0000-4000-8000-000000000001';
const appointmentId = '00000000-0000-4000-8000-000000000002';
const pendingSessionId = '00000000-0000-4000-8000-000000000003';
const req = { headers: {} } as FastifyRequest;

function setup(pending: { sourceSessionId: string } | null = null) {
  const controller = Object.create(SarvamToolsController.prototype) as SarvamToolsController;
  const create = vi.fn(async (values: { id: string }) => [{ id: values.id }]);
  const submitVerifiedCancellation = vi
    .fn()
    .mockResolvedValue({ cancelled: false, actionRequestId: 'request-1' });
  const submitVerifiedReschedule = vi
    .fn()
    .mockResolvedValue({ actionRequestId: 'request-2', holdId: 'hold-1' });
  const deps = {
    repos: {
      clinics: { findClinicById: vi.fn().mockResolvedValue([{ id: clinicId }]) },
      conversationSessions: { findById: vi.fn().mockResolvedValue([]), create },
      appointmentLifecycle: {
        findAppointmentById: vi.fn().mockResolvedValue([
          {
            id: appointmentId,
            patientPhone: '+919876543210',
            status: 'confirmed',
            doctorId: 'doctor-1',
            clinicServiceId: 'service-1',
          },
        ]),
        findPendingActionRequest: vi.fn().mockResolvedValue(pending ? [pending] : []),
      },
      slots: { findSlotByExactTime: vi.fn().mockResolvedValue([{ id: 'slot-1' }]) },
    },
    slotHoldService: { submitVerifiedCancellation, submitVerifiedReschedule },
    staffNotification: { notifyStaffActionRequest: vi.fn() },
  };
  for (const [key, value] of Object.entries(deps)) {
    Object.defineProperty(controller, key, { value, configurable: true });
  }
  return { controller, create, submitVerifiedCancellation, submitVerifiedReschedule };
}

describe('Sarvam cancel/reschedule with only clinic_id and phone', () => {
  it('cancels without session_id or interaction header', async () => {
    const { controller, create, submitVerifiedCancellation } = setup();
    const result = await controller.cancelAppointment(
      { clinic_id: clinicId, phone: '9876543210', appointment_id: appointmentId },
      req,
    );
    expect(result).toMatchObject({ error: '', submitted: true, appointmentId });
    expect(create).toHaveBeenCalledTimes(1);
    expect(submitVerifiedCancellation).toHaveBeenCalledWith(
      expect.objectContaining({
        appointmentId,
        phoneVariants: expect.arrayContaining(['9876543210']),
      }),
    );
  });

  it('reschedules without a session and reuses the pending request session on retry', async () => {
    const { controller, create, submitVerifiedReschedule } = setup({
      sourceSessionId: pendingSessionId,
    });
    const result = await controller.rescheduleAppointment(
      {
        clinic_id: clinicId,
        phone: '9876543210',
        appointment_id: appointmentId,
        new_date: '2027-01-05',
        new_time: '10:00',
      },
      req,
    );
    expect(result).toMatchObject({ submitted: true, error: '', newTime: '10:00' });
    expect(create).not.toHaveBeenCalled();
    expect(submitVerifiedReschedule).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: pendingSessionId, slotId: 'slot-1' }),
    );
  });

  it.each([
    [{ phone: '' }, 'phone_required'],
    [{ phone: '123' }, 'invalid_phone'],
  ])('validates the phone %#', async (override, error) => {
    const { controller } = setup();
    const body = { clinic_id: clinicId, appointment_id: appointmentId, ...override };
    expect(await controller.cancelAppointment(body, req)).toEqual({ error });
  });

  it('does not act on an appointment booked under a different phone', async () => {
    const { controller, submitVerifiedCancellation } = setup();
    const result = await controller.cancelAppointment(
      { clinic_id: clinicId, phone: '9123456780', appointment_id: appointmentId },
      req,
    );
    expect(result).toEqual({ error: 'appointment_not_found' });
    expect(submitVerifiedCancellation).not.toHaveBeenCalled();
  });
});
