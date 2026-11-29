import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ManualAppointmentCreateInput } from '@vaidya/shared';

import { AppointmentAdminService } from '../src/modules/appointment/appointment-admin.service';

function installPrivateDependency(target: object, name: string, value: unknown): void {
  Object.defineProperty(target, name, { value });
}

function createInput(
  overrides: Partial<ManualAppointmentCreateInput> = {},
): ManualAppointmentCreateInput {
  return {
    patient_name: 'Test Patient',
    patient_phone: '9876543210',
    patient_age: 30,
    doctor_id: 'doctor-1',
    clinic_service_id: 'service-1',
    reason_for_visit: 'Consultation',
    appointment_start: '2026-11-21T09:00:00Z',
    appointment_end: '2026-11-21T09:30:00Z',
    is_followup: false,
    status: 'confirmed',
    override_reason: 'Manual booking outside generated slots',
    ...overrides,
  };
}

function createHarness(
  options: {
    slot?: {
      id: string;
      doctorId: string;
      clinicServiceId: string;
      startTime: string;
      endTime: string;
      capacityTotal: number;
      status: string;
    };
  } = {},
) {
  const transaction = { transaction: true };
  const slots = {
    findOpenSlot: vi.fn().mockResolvedValue(options.slot ? [options.slot] : []),
    findSlotWindow: vi.fn().mockResolvedValue([]),
    countActiveAppointments: vi.fn().mockResolvedValue(0),
    countActiveHolds: vi.fn().mockResolvedValue(0),
    findClinicTimezone: vi.fn().mockResolvedValue([{ timezone: 'Asia/Kolkata' }]),
    isDoctorHolidayForWindow: vi.fn().mockResolvedValue([]),
    insertAppointment: vi
      .fn()
      .mockImplementation(async (values: Record<string, unknown>) => [
        { id: 'appointment-1', status: 'confirmed', ...values },
      ]),
  };
  const patients = {
    findByPhone: vi.fn().mockResolvedValue([]),
    insertPatient: vi.fn().mockResolvedValue([{ id: 'patient-1' }]),
  };
  const appointmentLifecycle = {
    insertAppointmentEvent: vi.fn().mockResolvedValue([]),
  };
  const withTransaction = vi.fn(async (work: (tx: typeof transaction) => Promise<unknown>) =>
    work(transaction),
  );
  const service = Object.create(AppointmentAdminService.prototype) as AppointmentAdminService;

  installPrivateDependency(service, 'repos', { slots, patients, appointmentLifecycle });
  installPrivateDependency(service, 'dbService', { withTransaction });
  installPrivateDependency(service, 'whatsapp', {
    created: vi.fn().mockResolvedValue(undefined),
    kick: vi.fn(),
  });

  return { service, slots, patients, appointmentLifecycle, withTransaction };
}

describe('manual appointment clinic-local date validation', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('rejects a past override date at the Asia/Kolkata UTC-date boundary', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-20T19:15:00.000Z'));
    const harness = createHarness();

    await expect(
      harness.service.createManualAppointment(
        'clinic-1',
        createInput({
          appointment_start: '2026-11-20T23:30:00Z',
          appointment_end: '2026-11-20T23:45:00Z',
        }),
        'admin-1',
      ),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'Appointment date cannot be in the past.',
      details: {
        appointment_date: '2026-11-20',
        clinic_today: '2026-11-21',
        timezone: 'Asia/Kolkata',
      },
    });

    expect(harness.slots.isDoctorHolidayForWindow).not.toHaveBeenCalled();
    expect(harness.patients.findByPhone).not.toHaveBeenCalled();
    expect(harness.slots.insertAppointment).not.toHaveBeenCalled();
  });

  it('rejects a past canonical slot date even when the submitted fallback is future', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-20T19:15:00.000Z'));
    const harness = createHarness({
      slot: {
        id: 'slot-past',
        doctorId: 'doctor-1',
        clinicServiceId: 'service-1',
        startTime: '2026-11-20 09:00:00',
        endTime: '2026-11-20 09:30:00',
        capacityTotal: 1,
        status: 'open',
      },
    });

    await expect(
      harness.service.createManualAppointment(
        'clinic-1',
        createInput({
          slot_id: 'slot-past',
          appointment_start: '2026-11-22T09:00:00Z',
          appointment_end: '2026-11-22T09:30:00Z',
        }),
        'admin-1',
      ),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      details: { appointment_date: '2026-11-20', clinic_today: '2026-11-21' },
    });

    expect(harness.slots.isDoctorHolidayForWindow).not.toHaveBeenCalled();
    expect(harness.patients.findByPhone).not.toHaveBeenCalled();
    expect(harness.slots.insertAppointment).not.toHaveBeenCalled();
  });

  it.each([
    ['an elapsed time today', '2026-11-21T00:05:00Z', '2026-11-21T00:35:00Z'],
    ['a future date', '2026-11-22T09:00:00Z', '2026-11-22T09:30:00Z'],
  ])('keeps %s valid', async (_label, appointmentStart, appointmentEnd) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-20T19:15:00.000Z'));
    const harness = createHarness();

    await expect(
      harness.service.createManualAppointment(
        'clinic-1',
        createInput({
          appointment_start: appointmentStart,
          appointment_end: appointmentEnd,
        }),
        'admin-1',
      ),
    ).resolves.toMatchObject({
      id: 'appointment-1',
      appointmentStart,
      appointmentEnd,
    });

    expect(harness.slots.insertAppointment).toHaveBeenCalledWith(
      expect.objectContaining({ appointmentStart, appointmentEnd }),
      expect.anything(),
    );
  });
});
