import { describe, expect, it, vi } from 'vitest';
import { SlotHoldService } from '../src/modules/slots/slot-hold.service';
import { BookingAppointmentService } from '../src/modules/booking/booking-appointment.service';

function dependency(target: object, name: string, value: unknown) {
  Object.defineProperty(target, name, { value });
}

function createHarness(status = 'confirmed') {
  const tx = { transaction: true };
  const state = { active: false, committed: false, appointmentCount: 0 };
  const appointment = { id: 'appointment-1', clinicId: 'clinic-1', status };
  const slot = {
    id: 'slot-1',
    doctorId: 'doctor-1',
    clinicServiceId: 'service-1',
    status: 'open',
    startTime: '3000-11-27 09:00:00',
    endTime: '3000-11-27 09:30:00',
    capacityTotal: 1,
  };
  const run = async (work: (transaction: typeof tx) => Promise<unknown>) => {
    const before = state.appointmentCount;
    state.active = true;
    try {
      const result = await work(tx);
      state.committed = true;
      return result;
    } catch (error) {
      state.appointmentCount = before;
      throw error;
    } finally {
      state.active = false;
    }
  };
  const whatsapp = {
    created: vi.fn(async (_clinic: string, _id: string, transaction: unknown) => {
      expect(state.active).toBe(true);
      expect(transaction).toBe(tx);
    }),
    changed: vi.fn(
      async (_clinic: string, _id: string, _action: string, options: { tx: unknown }) => {
        expect(state.active).toBe(true);
        expect(options.tx).toBe(tx);
      },
    ),
    kick: vi.fn(() => {
      expect(state.active).toBe(false);
      expect(state.committed).toBe(true);
    }),
  };
  const slots = {
    isDoctorHolidayForWindow: vi.fn().mockResolvedValue([]),
    countSlotLoad: vi.fn().mockResolvedValue({ activeAppointments: 0, activeHolds: 0 }),
    insertHold: vi.fn().mockResolvedValue([{ id: 'hold-1' }]),
    findHoldById: vi.fn().mockResolvedValue([
      {
        id: 'hold-1',
        status: 'active',
        slotId: slot.id,
        holdExpiresAt: new Date(Date.now() + 120_000),
      },
    ]),
    updateHoldStatus: vi.fn().mockResolvedValue([]),
    insertAppointment: vi.fn(async (_values: unknown, transaction: unknown) => {
      expect(transaction).toBe(tx);
      state.appointmentCount += 1;
      return [appointment];
    }),
    updateAppointmentStatus: vi.fn().mockResolvedValue([{ ...appointment, status: 'cancelled' }]),
  };
  const service = Object.create(SlotHoldService.prototype) as SlotHoldService;
  const insertAppointmentEvent = vi.fn().mockResolvedValue([]);
  dependency(service, 'whatsapp', whatsapp);
  dependency(service, 'repos', {
    slots,
    appointmentLifecycle: {
      findAppointmentByIdForUpdate: vi.fn().mockResolvedValue([appointment]),
      insertAppointmentEvent,
    },
  });
  dependency(service, 'dbService', {
    withTransaction: run,
    withSlotForUpdate: (
      _clinic: string,
      _slot: string,
      work: (value: typeof slot, transaction: typeof tx) => Promise<unknown>,
    ) => run((transaction) => work(slot, transaction)),
  });
  return { service, tx, state, whatsapp, appointment, slots, insertAppointmentEvent };
}

describe('appointment WhatsApp transaction hooks', () => {
  it.each([true, false, undefined])(
    'persists the booking classification %j in the appointment transaction',
    async (isFollowup) => {
      const h = createHarness('pending_confirmation');
      const booking = Object.create(
        BookingAppointmentService.prototype,
      ) as BookingAppointmentService;
      dependency(booking, 'slotHoldService', h.service);
      dependency(booking, 'repos', {
        clinics: {
          findClinicSettings: vi.fn().mockResolvedValue([{ bookingMode: 'pending_confirmation' }]),
        },
        platform: { findClinicSubscription: vi.fn().mockResolvedValue([]) },
      });
      await booking.createAppointmentFromFreshHold({
        clinicId: 'clinic-1',
        slotId: 'slot-1',
        patientName: 'Patient',
        reasonForVisit: 'Check-up',
        ...(isFollowup !== undefined ? { isFollowup } : {}),
      });
      expect(h.slots.insertAppointment).toHaveBeenCalledWith(
        expect.objectContaining({ isFollowup: isFollowup ?? false }),
        h.tx,
      );
      expect(h.state.committed).toBe(true);
      expect(h.whatsapp.created).toHaveBeenCalledOnce();
    },
  );

  it.each(['fresh', 'held'] as const)(
    'persists one booking notification in the %s slot transaction and dispatches after commit',
    async (path) => {
      const h = createHarness();
      const input = {
        clinicId: 'clinic-1',
        slotId: 'slot-1',
        patientName: 'Patient One',
        reasonForVisit: 'Check-up',
      };
      if (path === 'fresh') await h.service.holdSlotAndCreateAppointment(input);
      else await h.service.createAppointmentFromHold({ ...input, holdId: 'hold-1' });
      expect(h.whatsapp.created).toHaveBeenCalledOnce();
      expect(h.whatsapp.created).toHaveBeenCalledWith('clinic-1', 'appointment-1', h.tx);
      expect(h.whatsapp.kick).toHaveBeenCalledOnce();
      expect(h.state.appointmentCount).toBe(1);
    },
  );

  it.each(['fresh', 'held'] as const)(
    'rolls back the %s appointment if its durable notification cannot be saved',
    async (path) => {
      const h = createHarness();
      h.whatsapp.created.mockRejectedValueOnce(new Error('Outbox write failed'));
      const input = {
        clinicId: 'clinic-1',
        slotId: 'slot-1',
        patientName: 'Patient One',
        reasonForVisit: 'Check-up',
      };
      const result =
        path === 'fresh'
          ? h.service.holdSlotAndCreateAppointment(input)
          : h.service.createAppointmentFromHold({ ...input, holdId: 'hold-1' });
      await expect(result).rejects.toThrow('Outbox write failed');
      expect(h.state.committed).toBe(false);
      expect(h.state.appointmentCount).toBe(0);
      expect(h.whatsapp.kick).not.toHaveBeenCalled();
    },
  );

  it('does not notify when capacity validation rejects a booking', async () => {
    const h = createHarness();
    h.slots.countSlotLoad.mockResolvedValue({ activeAppointments: 1, activeHolds: 0 });
    await expect(
      h.service.holdSlotAndCreateAppointment({
        clinicId: 'clinic-1',
        slotId: 'slot-1',
        patientName: 'Patient',
        reasonForVisit: 'Check-up',
      }),
    ).rejects.toMatchObject({ code: 'SLOT_FULL' });
    expect(h.whatsapp.created).not.toHaveBeenCalled();
    expect(h.whatsapp.kick).not.toHaveBeenCalled();
  });

  it.each(['confirmed', 'cancelled'])(
    'legacy patient cancellation is idempotent for status %s',
    async (status) => {
      const h = createHarness(status);
      await expect(h.service.cancelAppointment('clinic-1', 'appointment-1')).resolves.toMatchObject(
        { status: 'cancelled' },
      );
      expect(h.whatsapp.changed).toHaveBeenCalledTimes(status === 'cancelled' ? 0 : 1);
      expect(h.whatsapp.kick).toHaveBeenCalledTimes(status === 'cancelled' ? 0 : 1);
      expect(h.insertAppointmentEvent).toHaveBeenCalledTimes(status === 'cancelled' ? 0 : 1);
      if (status === 'confirmed')
        expect(h.insertAppointmentEvent).toHaveBeenCalledWith(
          expect.objectContaining({
            eventType: 'appointment.cancelled',
            actorType: 'patient_call',
            oldValuesJson: { status: 'confirmed' },
            newValuesJson: { status: 'cancelled' },
          }),
          h.tx,
        );
      if (status === 'confirmed')
        expect(h.whatsapp.changed).toHaveBeenCalledWith('clinic-1', 'appointment-1', 'cancel', {
          tx: h.tx,
        });
    },
  );

  it('does not dispatch a cancellation whose outbox transaction fails', async () => {
    const h = createHarness();
    h.whatsapp.changed.mockRejectedValueOnce(new Error('Outbox write failed'));
    await expect(h.service.cancelAppointment('clinic-1', 'appointment-1')).rejects.toThrow(
      'Outbox write failed',
    );
    expect(h.state.committed).toBe(false);
    expect(h.whatsapp.kick).not.toHaveBeenCalled();
  });

  it('persists and dispatches automatic confirmation after the pending booking transaction', async () => {
    const booking = Object.create(BookingAppointmentService.prototype) as BookingAppointmentService;
    const appointment = { id: 'appointment-1', status: 'pending_confirmation' };
    const hold = { id: 'hold-1' };
    const confirmTx = { transaction: 'confirm' };
    const holdSlotAndCreateAppointment = vi.fn().mockResolvedValue({ appointment, hold });
    const updateAppointmentStatus = vi
      .fn()
      .mockResolvedValue([{ ...appointment, status: 'confirmed' }]);
    dependency(booking, 'slotHoldService', { holdSlotAndCreateAppointment });
    dependency(booking, 'dbService', {
      withTransaction: (work: (tx: typeof confirmTx) => Promise<unknown>) => work(confirmTx),
    });
    const confirmedNotification = vi.fn().mockResolvedValue(undefined);
    const kick = vi.fn();
    dependency(booking, 'whatsapp', { confirmed: confirmedNotification, kick });
    dependency(booking, 'repos', {
      clinics: { findClinicSettings: vi.fn().mockResolvedValue([{ bookingMode: 'auto_confirm' }]) },
      platform: {
        findClinicSubscription: vi
          .fn()
          .mockResolvedValue([{ planSnapshotJson: { auto_confirm_allowed: true } }]),
      },
      slots: { updateAppointmentStatus },
    });
    await expect(
      booking.createAppointmentFromFreshHold({
        clinicId: 'clinic-1',
        slotId: 'slot-1',
        patientName: 'Patient',
        reasonForVisit: 'Check-up',
      }),
    ).resolves.toEqual({ appointment: { ...appointment, status: 'confirmed' }, hold });
    expect(holdSlotAndCreateAppointment).toHaveBeenCalledOnce();
    expect(updateAppointmentStatus).toHaveBeenCalledOnce();
    expect(updateAppointmentStatus).toHaveBeenCalledWith(
      'clinic-1',
      'appointment-1',
      'confirmed',
      confirmTx,
    );
    expect(confirmedNotification).toHaveBeenCalledWith('clinic-1', 'appointment-1', confirmTx);
    expect(kick).toHaveBeenCalledOnce();
  });
});
