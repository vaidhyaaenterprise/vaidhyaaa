import { describe, expect, it } from 'vitest';

import { mapAppointmentRow, mapActionRequestRow } from '@/lib/api/appointment-mappers';
import type { AppointmentApiRow, AppointmentActionRequestApiRow } from '@/lib/api/appointments';

function buildRow(appointmentStart: string): AppointmentApiRow {
  return {
    id: '11111111-1111-1111-1111-111111111111',
    patient_name: 'Test Patient',
    patient_phone: '+919876543210',
    doctor_id: '22222222-2222-2222-2222-222222222222',
    doctor_name: 'Dr. Murugan',
    clinic_service_id: '33333333-3333-3333-3333-333333333333',
    service_name: 'General Consultation',
    created_at: '2026-08-02T18:30:00.000Z',
    appointment_start: appointmentStart,
    appointment_end: '2026-08-03 00:30:00',
    reason_for_visit: 'Body pain',
    visit_type: 'new',
    routing_source: 'manual',
    source: 'manual',
    status: 'confirmed',
    has_history: false,
  };
}

describe('mapAppointmentRow', () => {
  it('maps timestamp values when appointment_start uses a T separator', () => {
    const appointment = mapAppointmentRow(buildRow('2026-08-03T00:00:00'));

    expect(appointment.appointmentDate).toBe('2026-08-03');
    expect(appointment.appointmentTime).toBe('00:00');
    expect(appointment.bookedAt).toBe('2026-08-02T18:30:00.000Z');
  });

  it('maps timestamp values when appointment_start uses a space separator', () => {
    const appointment = mapAppointmentRow(buildRow('2026-08-03 00:00:00'));

    expect(appointment.appointmentDate).toBe('2026-08-03');
    expect(appointment.appointmentTime).toBe('00:00');
  });
});

describe('mapActionRequestRow', () => {
  const request: AppointmentActionRequestApiRow = {
    id: 'request-1',
    appointment_id: 'appointment-1',
    patient_name: 'Latha',
    doctor_id: 'doctor-1',
    doctor_name: 'Prem',
    clinic_service_id: 'service-1',
    service_name: 'Cardiology',
    requested_date: '2026-12-08',
    requested_time_preference: 'morning',
    requested_new_slot_id: 'slot-2',
    reason: null,
    action_type: 'reschedule',
    status: 'pending',
  };

  it('keeps the original booking and actual requested slot separate from a semantic preference', () => {
    expect(
      mapActionRequestRow({
        ...request,
        appointment_start: '2026-12-07 09:00:00',
        appointment_end: '2026-12-07 09:30:00',
        requested_appointment_start: '2026-12-08T10:30:00',
        requested_appointment_end: '2026-12-08T11:00:00',
      }),
    ).toMatchObject({
      originalDate: '2026-12-07',
      originalTime: '09:00',
      requestedSlotDate: '2026-12-08',
      requestedSlotTime: '10:30',
      requestedTime: 'morning',
    });
  });

  it('does not invent slot times when the legacy response contains only preferences', () => {
    expect(mapActionRequestRow(request)).toMatchObject({
      originalDate: '',
      originalTime: '',
      requestedSlotDate: '',
      requestedSlotTime: '',
      requestedDate: '2026-12-08',
      requestedTime: 'morning',
    });
  });
});
