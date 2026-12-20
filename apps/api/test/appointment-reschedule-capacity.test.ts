import { describe, expect, it, vi } from 'vitest';

import { AppointmentLifecycleService } from '../src/modules/appointment/appointment-lifecycle.service';

function installPrivateDependency(target: object, name: string, value: unknown): void {
  Object.defineProperty(target, name, { value });
}

function createAppointment(overrides: Record<string, unknown> = {}) {
  return {
    id: 'appointment-1',
    clinicId: 'clinic-1',
    doctorId: 'doctor-1',
    clinicServiceId: 'service-1',
    slotId: 'slot-old',
    slotHoldId: 'hold-old',
    appointmentStart: '2026-09-22 09:00:00',
    appointmentEnd: '2026-09-22 09:30:00',
    patientPhone: '9876543210',
    status: 'confirmed',
    ...overrides,
  };
}

function createTargetSlot(overrides: Record<string, unknown> = {}) {
  return {
    id: 'slot-new',
    clinicId: 'clinic-1',
    doctorId: 'doctor-1',
    clinicServiceId: 'service-1',
    startTime: '2026-09-22 10:00:00',
    endTime: '2026-09-22 10:30:00',
    capacityTotal: 1,
    status: 'open',
    ...overrides,
  };
}

function createHarness(input?: {
  appointment?: ReturnType<typeof createAppointment>;
  targetSlot?: ReturnType<typeof createTargetSlot>;
  slotLoad?: { activeAppointments: number; activeHolds: number };
  reservationHold?: Record<string, unknown>;
}) {
  const tx = { transaction: true };
  const appointment = input?.appointment ?? createAppointment();
  const targetSlot = input?.targetSlot ?? createTargetSlot();
  const updatedAppointment = {
    ...appointment,
    slotId: targetSlot.id,
    appointmentStart: targetSlot.startTime,
    appointmentEnd: targetSlot.endTime,
  };
  const appointmentLifecycle = {
    findAppointmentByIdForUpdate: vi.fn().mockResolvedValue([appointment]),
    insertAppointmentEvent: vi.fn().mockResolvedValue([]),
    updateActionRequest: vi.fn().mockResolvedValue([]),
  };
  const slots = {
    findActiveHoldForSession: vi
      .fn()
      .mockResolvedValue(input?.reservationHold ? [input.reservationHold] : []),
    isDoctorHolidayForWindow: vi.fn().mockResolvedValue([]),
    countSlotLoad: vi
      .fn()
      .mockResolvedValue(input?.slotLoad ?? { activeAppointments: 0, activeHolds: 0 }),
    findHoldById: vi.fn().mockResolvedValue([{ id: 'hold-old', status: 'active' }]),
    updateHoldStatus: vi.fn().mockResolvedValue([]),
    updateAppointmentSlotAndTime: vi.fn().mockResolvedValue([updatedAppointment]),
  };
  const withSlotForUpdate = vi.fn(
    async (
      _clinicId: string,
      _slotId: string,
      callback: (slot: typeof targetSlot, transaction: typeof tx) => Promise<unknown>,
    ) => callback(targetSlot, tx),
  );
  const notifications = [{ id: 'reschedule-notification' }];
  const changed = vi.fn().mockResolvedValue(notifications);
  const kick = vi.fn();
  const service = Object.create(
    AppointmentLifecycleService.prototype,
  ) as AppointmentLifecycleService;

  installPrivateDependency(service, 'repos', { appointmentLifecycle, slots });
  installPrivateDependency(service, 'dbService', { withSlotForUpdate });
  installPrivateDependency(service, 'whatsapp', { changed, kick });

  return {
    service,
    tx,
    appointment,
    targetSlot,
    updatedAppointment,
    appointmentLifecycle,
    slots,
    withSlotForUpdate,
    notifications,
    changed,
    kick,
  };
}

describe('AppointmentLifecycleService reschedule capacity', () => {
  it('does not notify when the caller saves the already selected slot', async () => {
    const harness = createHarness({ targetSlot: createTargetSlot({ id: 'slot-old' }) });
    await harness.service.rescheduleAppointmentTime({
      clinicId: 'clinic-1',
      appointmentId: 'appointment-1',
      newSlotId: 'slot-old',
    });
    expect(harness.changed).not.toHaveBeenCalled();
    expect(harness.kick).not.toHaveBeenCalled();
    expect(harness.appointmentLifecycle.insertAppointmentEvent).not.toHaveBeenCalled();
  });

  it('does not dispatch when the durable reschedule notification fails to persist', async () => {
    const harness = createHarness();
    harness.changed.mockRejectedValueOnce(new Error('Outbox unavailable'));
    await expect(
      harness.service.rescheduleAppointmentTime({
        clinicId: 'clinic-1',
        appointmentId: 'appointment-1',
        newSlotId: 'slot-new',
        reason: 'Another commitment',
      }),
    ).rejects.toThrow('Outbox unavailable');
    expect(harness.changed).toHaveBeenCalledWith('clinic-1', 'appointment-1', 'reschedule', {
      tx: harness.tx,
      previousStart: harness.appointment.appointmentStart,
      reason: 'Another commitment',
    });
    expect(harness.kick).not.toHaveBeenCalled();
  });

  it('rejects a full target slot without moving the appointment', async () => {
    const harness = createHarness({
      slotLoad: { activeAppointments: 1, activeHolds: 0 },
    });

    await expect(
      harness.service.rescheduleAppointmentTime({
        clinicId: 'clinic-1',
        appointmentId: 'appointment-1',
        newSlotId: 'slot-new',
        actorUserId: 'admin-1',
      }),
    ).rejects.toMatchObject({
      code: 'SLOT_FULL',
      message: 'No slots are available at that time. Please choose another time.',
    });

    expect(harness.slots.updateAppointmentSlotAndTime).not.toHaveBeenCalled();
    expect(harness.slots.updateHoldStatus).not.toHaveBeenCalled();
    expect(harness.appointmentLifecycle.insertAppointmentEvent).not.toHaveBeenCalled();
    expect(harness.changed).not.toHaveBeenCalled();
    expect(harness.kick).not.toHaveBeenCalled();
  });

  it.each(['pending_confirmation', 'confirmed'])(
    'atomically moves a %s appointment without changing its status and releases its old hold',
    async (status) => {
      const harness = createHarness({ appointment: createAppointment({ status }) });

      await expect(
        harness.service.rescheduleAppointmentTime({
          clinicId: 'clinic-1',
          appointmentId: 'appointment-1',
          newSlotId: 'slot-new',
          actorUserId: 'admin-1',
        }),
      ).resolves.toEqual(harness.updatedAppointment);

      expect(harness.appointmentLifecycle.findAppointmentByIdForUpdate).toHaveBeenCalledWith(
        'clinic-1',
        'appointment-1',
        harness.tx,
      );
      expect(harness.withSlotForUpdate).toHaveBeenCalledWith(
        'clinic-1',
        'slot-new',
        expect.any(Function),
        { futureOnly: false },
      );
      expect(harness.slots.updateHoldStatus).toHaveBeenCalledWith(
        'clinic-1',
        'hold-old',
        'released',
        harness.tx,
      );
      expect(harness.slots.updateAppointmentSlotAndTime).toHaveBeenCalledWith(
        'clinic-1',
        'appointment-1',
        {
          slotId: 'slot-new',
          slotHoldId: null,
          appointmentStart: '2026-09-22 10:00:00',
          appointmentEnd: '2026-09-22 10:30:00',
        },
        harness.tx,
      );
      expect(harness.appointmentLifecycle.insertAppointmentEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          eventType: 'appointment.rescheduled',
          actorUserId: 'admin-1',
          oldValuesJson: expect.objectContaining({
            slot_id: 'slot-old',
            slot_hold_id: 'hold-old',
          }),
          newValuesJson: expect.objectContaining({
            slot_id: 'slot-new',
            slot_hold_id: null,
          }),
        }),
        harness.tx,
      );
      expect(harness.changed).toHaveBeenCalledWith('clinic-1', 'appointment-1', 'reschedule', {
        tx: harness.tx,
        previousStart: harness.appointment.appointmentStart,
      });
      expect(harness.kick).toHaveBeenCalledOnce();
      expect(harness.kick).toHaveBeenCalledWith(harness.notifications);
    },
  );

  it('does not count its own reservation hold and converts that hold after the move', async () => {
    const reservationHold = {
      id: 'hold-new',
      slotId: 'slot-new',
      status: 'active',
    };
    const harness = createHarness({
      reservationHold,
      slotLoad: { activeAppointments: 0, activeHolds: 0 },
    });

    const approvedRequest = { id: 'request-1', status: 'approved' };
    harness.appointmentLifecycle.updateActionRequest.mockResolvedValue([approvedRequest]);

    const result = await harness.service.approveRescheduleRequest({
      clinicId: 'clinic-1',
      appointmentId: 'appointment-1',
      newSlotId: 'slot-new',
      rescheduleRequestId: 'request-1',
      actorUserId: 'admin-1',
      reservationSessionId: 'session-1',
    });

    expect(result).toEqual({
      appointment: harness.updatedAppointment,
      action_request: approvedRequest,
    });
    expect(harness.appointmentLifecycle.updateActionRequest).toHaveBeenCalledWith(
      'clinic-1',
      'request-1',
      { status: 'approved', requestedNewSlotId: 'slot-new' },
      { db: harness.tx, pendingOnly: true },
    );
    expect(harness.slots.findActiveHoldForSession).toHaveBeenCalledWith(
      'clinic-1',
      'session-1',
      harness.tx,
    );
    expect(harness.slots.countSlotLoad).toHaveBeenCalledWith(
      'clinic-1',
      'slot-new',
      { excludeHoldId: 'hold-new' },
      harness.tx,
    );
    expect(harness.slots.updateAppointmentSlotAndTime).toHaveBeenCalledWith(
      'clinic-1',
      'appointment-1',
      expect.objectContaining({ slotId: 'slot-new', slotHoldId: 'hold-new' }),
      harness.tx,
    );
    expect(harness.slots.updateHoldStatus).toHaveBeenNthCalledWith(
      1,
      'clinic-1',
      'hold-old',
      'released',
      harness.tx,
    );
    expect(harness.slots.updateHoldStatus).toHaveBeenNthCalledWith(
      2,
      'clinic-1',
      'hold-new',
      'converted',
      harness.tx,
    );
  });

  it('keeps the original slot if a reschedule request was already rejected', async () => {
    const harness = createHarness();
    await expect(
      harness.service.approveRescheduleRequest({
        clinicId: 'clinic-1',
        appointmentId: 'appointment-1',
        newSlotId: 'slot-new',
        rescheduleRequestId: 'request-1',
      }),
    ).rejects.toThrow('Action request is not pending.');
    expect(harness.slots.updateAppointmentSlotAndTime).not.toHaveBeenCalled();
    expect(harness.changed).not.toHaveBeenCalled();
  });
});
