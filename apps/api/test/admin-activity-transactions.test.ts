import { describe, expect, it, vi } from 'vitest';
import { AppointmentAdminService } from '../src/modules/appointment/appointment-admin.service';
import { AppointmentLifecycleService } from '../src/modules/appointment/appointment-lifecycle.service';

function dependency(target: object, name: string, value: unknown) {
  Object.defineProperty(target, name, { value });
}

function transactionHarness() {
  const tx = { transaction: true };
  const state = { active: false, committed: false };
  const withTransaction = vi.fn(async (callback: (transaction: typeof tx) => Promise<unknown>) => {
    state.active = true;
    try {
      const result = await callback(tx);
      state.committed = true;
      return result;
    } finally {
      state.active = false;
    }
  });
  const insertAppointmentEvent = vi.fn(async (_event: unknown, transaction: unknown) => {
    if (!state.active || transaction !== tx)
      throw new Error('Activity escaped the appointment transaction');
    return [{ id: 'event-1' }];
  });
  return { tx, state, withTransaction, insertAppointmentEvent };
}

describe('administrator booking and confirmation activity transactions', () => {
  it.each([false, true])(
    'saves manual appointment and audit together; activity failure=%s',
    async (fail) => {
      const h = transactionHarness();
      if (fail) h.insertAppointmentEvent.mockRejectedValueOnce(new Error('Activity write failed'));
      const service = Object.create(AppointmentAdminService.prototype) as AppointmentAdminService;
      const insertAppointment = vi
        .fn()
        .mockResolvedValue([{ id: 'appointment-1', status: 'confirmed' }]);
      dependency(service, 'dbService', { withTransaction: h.withTransaction });
      const notifications = [{ id: 'notification-1' }];
      const created = vi.fn(async (_clinic: string, _id: string, tx: unknown) => {
        expect(h.state.active).toBe(true);
        expect(tx).toBe(h.tx);
        return notifications;
      });
      const kick = vi.fn(() => {
        expect(h.state.committed).toBe(true);
        expect(h.state.active).toBe(false);
      });
      dependency(service, 'whatsapp', { created, kick });
      dependency(service, 'repos', {
        slots: {
          findSlotWindow: vi.fn().mockResolvedValue([]),
          findClinicTimezone: vi.fn().mockResolvedValue([{ timezone: 'Asia/Kolkata' }]),
          isDoctorHolidayForWindow: vi.fn().mockResolvedValue([]),
          insertAppointment,
        },
        patients: {
          findByPhone: vi.fn().mockResolvedValue([]),
          insertPatient: vi.fn().mockResolvedValue([{ id: 'patient-1' }]),
        },
        appointmentLifecycle: { insertAppointmentEvent: h.insertAppointmentEvent },
      });
      const request = service.createManualAppointment(
        'clinic-1',
        {
          patient_name: 'Patient One',
          patient_phone: '9876543210',
          patient_age: 30,
          doctor_id: 'doctor-1',
          clinic_service_id: 'service-1',
          reason_for_visit: 'Consultation',
          appointment_start: '3000-11-21 09:00:00',
          appointment_end: '3000-11-21 09:30:00',
          override_reason: 'Manual clinic booking',
          status: 'confirmed',
          is_followup: false,
        },
        'admin-1',
      );
      if (fail) await expect(request).rejects.toThrow('Activity write failed');
      else await expect(request).resolves.toMatchObject({ id: 'appointment-1' });
      expect(insertAppointment).toHaveBeenCalledWith(expect.any(Object), h.tx);
      expect(h.insertAppointmentEvent).toHaveBeenCalledWith(
        expect.objectContaining({ actorType: 'clinic_admin', actorUserId: 'admin-1' }),
        h.tx,
      );
      expect(h.state.committed).toBe(!fail);
      expect(created).toHaveBeenCalledTimes(fail ? 0 : 1);
      expect(kick).toHaveBeenCalledTimes(fail ? 0 : 1);
      if (!fail) expect(kick).toHaveBeenCalledWith(notifications);
    },
  );

  it.each([false, true])(
    'confirms with its audit and durable confirmation notification; activity failure=%s',
    async (fail) => {
      const h = transactionHarness();
      if (fail) h.insertAppointmentEvent.mockRejectedValueOnce(new Error('Activity write failed'));
      const service = Object.create(
        AppointmentLifecycleService.prototype,
      ) as AppointmentLifecycleService;
      const appointment = {
        id: 'appointment-1',
        status: 'pending_confirmation',
        patientPhone: '9876543210',
        appointmentStart: '2026-11-21 09:00:00',
      };
      const findAppointmentByIdForUpdate = vi.fn().mockResolvedValue([appointment]);
      const updateAppointmentStatus = vi
        .fn()
        .mockResolvedValue([{ ...appointment, status: 'confirmed' }]);
      const whatsapp = {
        created: vi.fn(),
        confirmed: vi.fn(),
        changed: vi.fn(),
        kick: vi.fn(),
      };
      dependency(service, 'dbService', { withTransaction: h.withTransaction });
      dependency(service, 'repos', {
        slots: { updateAppointmentStatus },
        appointmentLifecycle: {
          findAppointmentByIdForUpdate,
          insertAppointmentEvent: h.insertAppointmentEvent,
        },
      });
      dependency(service, 'whatsapp', whatsapp);
      const request = service.confirmAppointment({
        clinicId: 'clinic-1',
        appointmentId: 'appointment-1',
        actorUserId: 'admin-1',
      });
      if (fail) await expect(request).rejects.toThrow('Activity write failed');
      else await expect(request).resolves.toMatchObject({ status: 'confirmed' });
      expect(findAppointmentByIdForUpdate).toHaveBeenCalledWith('clinic-1', 'appointment-1', h.tx);
      expect(updateAppointmentStatus).toHaveBeenCalledWith(
        'clinic-1',
        'appointment-1',
        'confirmed',
        h.tx,
      );
      expect(h.state.committed).toBe(!fail);
      expect(whatsapp.created).not.toHaveBeenCalled();
      expect(whatsapp.confirmed).toHaveBeenCalledTimes(fail ? 0 : 1);
      if (!fail) expect(whatsapp.confirmed).toHaveBeenCalledWith('clinic-1', 'appointment-1', h.tx);
      expect(whatsapp.changed).not.toHaveBeenCalled();
      expect(whatsapp.kick).toHaveBeenCalledTimes(fail ? 0 : 1);
    },
  );
});
