import { describe, expect, it, vi } from 'vitest';
import { AppointmentsService } from '../src/modules/appointment/appointments.service';

function harness(actionChanges: Record<string, unknown> = {}) {
  const appointment = {
    id: 'appointment-1',
    patientName: 'Latha',
    doctorId: 'doctor-1',
    clinicServiceId: 'service-1',
    appointmentStart: '2026-12-07 09:00:00',
    appointmentEnd: '2026-12-07 09:30:00',
  };
  const action = {
    id: 'request-1',
    appointmentId: appointment.id,
    requestType: 'reschedule',
    status: 'pending',
    requestedNewDate: '2026-12-08',
    requestedNewTimePreference: 'morning',
    requestedNewSlotId: 'slot-2',
    requestedAppointmentStart: '2026-12-08 10:30:00',
    requestedAppointmentEnd: '2026-12-08 11:00:00',
    requestedSlotClinicId: 'clinic-1',
    requestedSlotDoctorId: appointment.doctorId,
    requestedSlotClinicServiceId: appointment.clinicServiceId,
    reason: 'Patient requested another day',
    ...actionChanges,
  };
  const appointmentLifecycle = {
    listPendingActionRequests: vi.fn().mockResolvedValue([action]),
    findAppointmentsByIds: vi.fn().mockResolvedValue([appointment]),
  };
  const service = Object.create(AppointmentsService.prototype) as AppointmentsService;
  Object.defineProperty(service, 'repos', {
    value: {
      appointmentLifecycle,
      clinical: {
        listDoctors: vi.fn().mockResolvedValue([{ id: 'doctor-1', name: 'Prem' }]),
        listServices: vi
          .fn()
          .mockResolvedValue([{ id: 'service-1', serviceName: 'Cardiology Consultation' }]),
      },
    },
  });
  return { service, appointment, action, appointmentLifecycle };
}

describe('pending appointment request slot details', () => {
  it('returns the booked and actual held slot without interpreting a semantic time preference', async () => {
    const h = harness();
    const [result] = await h.service.listActionRequests('clinic-1');
    expect(result).toMatchObject({
      id: 'request-1',
      appointment_id: 'appointment-1',
      doctor_name: 'Prem',
      appointment_start: '2026-12-07 09:00:00',
      appointment_end: '2026-12-07 09:30:00',
      requested_appointment_start: '2026-12-08 10:30:00',
      requested_appointment_end: '2026-12-08 11:00:00',
      requested_date: '2026-12-08',
      requested_time_preference: 'morning',
      requested_new_slot_id: 'slot-2',
      status: 'pending',
    });
    expect(h.appointmentLifecycle.findAppointmentsByIds).toHaveBeenCalledWith('clinic-1', [
      'appointment-1',
    ]);
    expect(h.appointment.appointmentStart).toBe('2026-12-07 09:00:00');
  });

  it('retains an unassigned request with its date and preference and no invented exact slot', async () => {
    const h = harness({
      requestedNewSlotId: null,
      requestedAppointmentStart: null,
      requestedAppointmentEnd: null,
      requestedSlotClinicId: null,
      requestedSlotDoctorId: null,
      requestedSlotClinicServiceId: null,
    });
    expect(await h.service.listActionRequests('clinic-1')).toEqual([
      expect.objectContaining({
        appointment_start: '2026-12-07 09:00:00',
        requested_date: '2026-12-08',
        requested_time_preference: 'morning',
        requested_appointment_start: null,
        requested_appointment_end: null,
        requested_new_slot_id: null,
      }),
    ]);
  });

  it.each([
    { requestedSlotClinicId: 'other-clinic' },
    { requestedSlotDoctorId: 'other-doctor' },
    { requestedSlotClinicServiceId: 'other-service' },
  ])('does not expose an exact slot outside the appointment scope: %j', async (changes) => {
    const h = harness(changes);
    expect(await h.service.listActionRequests('clinic-1')).toEqual([
      expect.objectContaining({
        appointment_start: '2026-12-07 09:00:00',
        requested_appointment_start: null,
        requested_appointment_end: null,
      }),
    ]);
  });

  it('keeps a request whose held slot no longer resolves without dropping its booked slot', async () => {
    const h = harness({
      requestedAppointmentStart: null,
      requestedAppointmentEnd: null,
      requestedSlotClinicId: null,
      requestedSlotDoctorId: null,
      requestedSlotClinicServiceId: null,
    });
    const [result] = await h.service.listActionRequests('clinic-1');
    expect(result).toMatchObject({
      id: 'request-1',
      appointment_start: '2026-12-07 09:00:00',
      requested_appointment_start: null,
      requested_appointment_end: null,
    });
  });
});
