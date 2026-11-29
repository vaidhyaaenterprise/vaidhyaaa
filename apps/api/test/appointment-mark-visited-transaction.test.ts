import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppointmentAdminService } from '../src/modules/appointment/appointment-admin.service';

function installPrivateDependency(target: object, name: string, value: unknown): void {
  Object.defineProperty(target, name, { value });
}

function createHarness(
  status: 'confirmed' | 'visited' = 'confirmed',
  appointmentStart = '2026-11-21 09:30:00',
) {
  const tx = { transaction: true };
  const appointment = {
    id: 'appointment-1',
    clinicId: 'clinic-1',
    patientId: null,
    patientName: 'Patient One',
    patientPhone: '+91 98765 43210',
    doctorId: 'doctor-1',
    clinicServiceId: 'service-1',
    appointmentStart,
    status,
  };
  const patient = { id: 'patient-1' };
  const patientVisit = { id: 'visit-1', appointmentRequestId: appointment.id };
  const updatedAppointment = { ...appointment, patientId: patient.id, status: 'visited' };
  const appointmentLifecycle = {
    findAppointmentByIdForUpdate: vi.fn().mockResolvedValue([appointment]),
    insertAppointmentEvent: vi.fn().mockResolvedValue([{ id: 'event-1' }]),
  };
  const patients = {
    findVisitByAppointmentId: vi.fn().mockResolvedValue([]),
    upsertByPhone: vi.fn().mockResolvedValue([patient]),
    insertVisit: vi.fn().mockResolvedValue([patientVisit]),
  };
  const slots = {
    findClinicTimezone: vi.fn().mockResolvedValue([{ timezone: 'Asia/Kolkata' }]),
    updateAppointmentStatus: vi.fn().mockResolvedValue([updatedAppointment]),
  };
  const doctorActivity = { insert: vi.fn().mockResolvedValue([{ id: 'activity-1' }]) };
  const withTransaction = vi.fn(async (callback: (transaction: typeof tx) => Promise<unknown>) =>
    callback(tx),
  );
  const service = Object.create(AppointmentAdminService.prototype) as AppointmentAdminService;

  installPrivateDependency(service, 'repos', {
    appointmentLifecycle,
    patients,
    slots,
    doctorActivity,
  });
  installPrivateDependency(service, 'dbService', { withTransaction });
  const whatsapp = { visited: vi.fn().mockResolvedValue(undefined), kick: vi.fn() };
  installPrivateDependency(service, 'whatsapp', whatsapp);

  return {
    service,
    tx,
    appointment,
    patient,
    patientVisit,
    updatedAppointment,
    appointmentLifecycle,
    patients,
    slots,
    doctorActivity,
    whatsapp,
    withTransaction,
  };
}

describe('AppointmentAdminService.markVisited', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-21T10:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('includes the doctor activity in the visit transaction without duplicating clinical notes', async () => {
    const h = createHarness();
    await h.service.markVisited({
      clinicId: 'clinic-1',
      appointmentId: 'appointment-1',
      visitReason: 'Private reason',
      diagnosis: 'Private diagnosis',
      actorUserId: 'doctor-user-1',
      actorClinicRole: 'doctor',
      actorDoctorId: 'doctor-1',
    });
    expect(h.doctorActivity.insert).toHaveBeenCalledWith(
      {
        clinicId: 'clinic-1',
        doctorId: 'doctor-1',
        actorUserId: 'doctor-user-1',
        action: 'appointment_visited',
        source: 'automatic',
        targetType: 'appointment',
        targetId: 'appointment-1',
        summary: 'Marked an appointment as visited for Patient One (2026-11-21, 09:30).',
      },
      h.tx,
    );
    expect(JSON.stringify(h.doctorActivity.insert.mock.calls)).not.toContain('Private');
    expect(h.whatsapp.visited).toHaveBeenCalledWith('clinic-1', 'appointment-1', h.tx);
    expect(h.whatsapp.kick).toHaveBeenCalledOnce();
  });

  it('rejects the visit transaction if recording the doctor activity fails', async () => {
    const h = createHarness();
    h.doctorActivity.insert.mockRejectedValueOnce(new Error('Activity write failed'));
    await expect(
      h.service.markVisited({
        clinicId: 'clinic-1',
        appointmentId: 'appointment-1',
        visitReason: 'Consultation',
        actorUserId: 'doctor-user-1',
        actorClinicRole: 'doctor',
        actorDoctorId: 'doctor-1',
      }),
    ).rejects.toThrow('Activity write failed');
    expect(h.withTransaction).toHaveBeenCalledOnce();
  });

  it('rechecks doctor ownership under the appointment lock before recording a visit or activity', async () => {
    const h = createHarness();
    await expect(
      h.service.markVisited({
        clinicId: 'clinic-1',
        appointmentId: 'appointment-1',
        visitReason: 'Consultation',
        actorUserId: 'doctor-user-2',
        actorClinicRole: 'doctor',
        actorDoctorId: 'doctor-2',
      }),
    ).rejects.toMatchObject({ code: 'DOCTOR_NOT_OWNER' });
    expect(h.slots.updateAppointmentStatus).not.toHaveBeenCalled();
    expect(h.doctorActivity.insert).not.toHaveBeenCalled();
  });
  it('locks the appointment and writes the patient, visit, status, and event in one transaction', async () => {
    const harness = createHarness();

    await expect(
      harness.service.markVisited({
        clinicId: 'clinic-1',
        appointmentId: 'appointment-1',
        visitReason: 'Consultation completed',
        diagnosis: 'Resolved',
        actorUserId: 'admin-1',
        actorClinicRole: 'clinic_admin',
      }),
    ).resolves.toEqual({
      appointment: harness.updatedAppointment,
      patient_visit: harness.patientVisit,
    });

    expect(harness.withTransaction).toHaveBeenCalledOnce();
    expect(harness.appointmentLifecycle.findAppointmentByIdForUpdate).toHaveBeenCalledWith(
      'clinic-1',
      'appointment-1',
      harness.tx,
    );
    expect(harness.slots.findClinicTimezone).toHaveBeenCalledWith('clinic-1', harness.tx);
    expect(harness.patients.upsertByPhone).toHaveBeenCalledWith(
      {
        clinicId: 'clinic-1',
        name: 'Patient One',
        phone: '+91 98765 43210',
        normalizedPhone: '919876543210',
      },
      harness.tx,
    );
    expect(harness.patients.findVisitByAppointmentId).toHaveBeenCalledWith(
      'clinic-1',
      'appointment-1',
      harness.tx,
    );
    expect(harness.patients.insertVisit).toHaveBeenCalledWith(
      expect.objectContaining({
        clinicId: 'clinic-1',
        patientId: harness.patient.id,
        appointmentRequestId: 'appointment-1',
        reasonForVisit: 'Consultation completed',
        diagnosis: 'Resolved',
      }),
      harness.tx,
    );
    expect(harness.slots.updateAppointmentStatus).toHaveBeenCalledWith(
      'clinic-1',
      'appointment-1',
      'visited',
      harness.tx,
    );
    expect(harness.appointmentLifecycle.insertAppointmentEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        appointmentRequestId: 'appointment-1',
        eventType: 'appointment.visited',
        oldValuesJson: { status: 'confirmed' },
        newValuesJson: expect.objectContaining({
          status: 'visited',
          visit_reason: 'Consultation completed',
        }),
      }),
      harness.tx,
    );
  });

  it.each([
    ['past', '2026-11-20 09:30:00'],
    ['future', '2026-11-22 09:30:00'],
  ])(
    'rejects a confirmed %s appointment before creating any visit data',
    async (_datePosition, appointmentStart) => {
      const harness = createHarness('confirmed', appointmentStart);

      await expect(
        harness.service.markVisited({
          clinicId: 'clinic-1',
          appointmentId: 'appointment-1',
          visitReason: 'Must not be recorded',
          actorUserId: 'admin-1',
          actorClinicRole: 'clinic_admin',
        }),
      ).rejects.toMatchObject({
        code: 'VALIDATION_ERROR',
        message: 'Appointments can be marked visited only on their scheduled date.',
        details: {
          appointment_date: appointmentStart.slice(0, 10),
          clinic_today: '2026-11-21',
          timezone: 'Asia/Kolkata',
        },
      });

      expect(harness.appointmentLifecycle.findAppointmentByIdForUpdate).toHaveBeenCalledWith(
        'clinic-1',
        'appointment-1',
        harness.tx,
      );
      expect(harness.slots.findClinicTimezone).toHaveBeenCalledWith('clinic-1', harness.tx);
      expect(harness.patients.findVisitByAppointmentId).not.toHaveBeenCalled();
      expect(harness.patients.upsertByPhone).not.toHaveBeenCalled();
      expect(harness.patients.insertVisit).not.toHaveBeenCalled();
      expect(harness.slots.updateAppointmentStatus).not.toHaveBeenCalled();
      expect(harness.appointmentLifecycle.insertAppointmentEvent).not.toHaveBeenCalled();
      expect(harness.doctorActivity.insert).not.toHaveBeenCalled();
    },
  );

  it('uses the clinic timezone when UTC and the clinic are on different dates', async () => {
    vi.setSystemTime(new Date('2026-11-21T20:00:00.000Z'));
    const harness = createHarness('confirmed', '2026-11-22 00:15:00');

    await expect(
      harness.service.markVisited({
        clinicId: 'clinic-1',
        appointmentId: 'appointment-1',
        visitReason: 'Clinic-local same-day visit',
        actorUserId: 'admin-1',
        actorClinicRole: 'clinic_admin',
      }),
    ).resolves.toEqual({
      appointment: harness.updatedAppointment,
      patient_visit: harness.patientVisit,
    });

    expect(harness.slots.findClinicTimezone).toHaveBeenCalledWith('clinic-1', harness.tx);
    expect(harness.slots.updateAppointmentStatus).toHaveBeenCalledOnce();
  });

  it('reuses a retained clinical visit after re-confirmation and preserves its original notes', async () => {
    const harness = createHarness();
    const retainedVisit = Object.freeze({
      id: 'retained-visit',
      patientId: 'original-patient',
      appointmentRequestId: harness.appointment.id,
      visitedAt: new Date('2026-10-12T05:00:00Z'),
      reasonForVisit: 'Original consultation',
      examinationNotes: 'Original examination findings',
      diagnosis: 'Original diagnosis',
      advice: 'Original advice',
    });
    harness.patients.findVisitByAppointmentId.mockResolvedValue([retainedVisit]);

    const result = await harness.service.markVisited({
      clinicId: 'clinic-1',
      appointmentId: 'appointment-1',
      visitReason: 'Replacement reason must not overwrite the original',
      examinationNotes: 'Replacement notes',
      diagnosis: 'Replacement diagnosis',
      advice: 'Replacement advice',
      actorUserId: 'admin-1',
    });

    expect(result.patient_visit).toBe(retainedVisit);
    expect(result.appointment).toBe(harness.updatedAppointment);
    expect(harness.patients.upsertByPhone).not.toHaveBeenCalled();
    expect(harness.patients.insertVisit).not.toHaveBeenCalled();
    expect(
      harness.appointmentLifecycle.findAppointmentByIdForUpdate.mock.invocationCallOrder[0],
    ).toBeLessThan(harness.patients.findVisitByAppointmentId.mock.invocationCallOrder[0]!);
    expect(harness.slots.updateAppointmentStatus).toHaveBeenCalledWith(
      'clinic-1',
      'appointment-1',
      'visited',
      harness.tx,
    );
    expect(harness.appointmentLifecycle.insertAppointmentEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        newValuesJson: {
          status: 'visited',
          visit_reason: 'Original consultation',
          examination_notes: 'Original examination findings',
          diagnosis: 'Original diagnosis',
          advice: 'Original advice',
        },
      }),
      harness.tx,
    );
  });

  it('does not create a duplicate visit after the row lock observes an already-visited appointment', async () => {
    const harness = createHarness('visited');

    await expect(
      harness.service.markVisited({
        clinicId: 'clinic-1',
        appointmentId: 'appointment-1',
        visitReason: 'Duplicate submission',
        actorUserId: 'admin-1',
      }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'Only confirmed appointments can be marked visited.',
    });

    expect(harness.appointmentLifecycle.findAppointmentByIdForUpdate).toHaveBeenCalledWith(
      'clinic-1',
      'appointment-1',
      harness.tx,
    );
    expect(harness.patients.upsertByPhone).not.toHaveBeenCalled();
    expect(harness.patients.findVisitByAppointmentId).not.toHaveBeenCalled();
    expect(harness.patients.insertVisit).not.toHaveBeenCalled();
    expect(harness.slots.updateAppointmentStatus).not.toHaveBeenCalled();
    expect(harness.appointmentLifecycle.insertAppointmentEvent).not.toHaveBeenCalled();
  });
});
