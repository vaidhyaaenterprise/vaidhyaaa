import { afterEach, describe, expect, it, vi } from 'vitest';
import { DoctorHistoryService } from '../src/modules/clinic-setup/doctor-history.service';

function setup(status: string) {
  const visit = {
    id: 'visit-1',
    appointmentStatus: null as string | null,
    patientId: 'patient-1',
    appointmentRequestId: 'appointment-1',
    doctorId: 'doctor-1',
    doctorName: 'Doctor',
    clinicServiceId: 'service-1',
    clinicServiceName: 'Consultation',
    reasonForVisit: 'Recorded reason',
    examinationNotes: 'Preserved examination',
    diagnosis: 'Preserved diagnosis',
    advice: 'Preserved advice',
    visitedAt: new Date('2026-11-12T04:00:00Z'),
    visitedAtLocal: '2026-11-12 09:30:00',
  };
  const appointment = {
    id: 'appointment-1',
    patientId: 'patient-1',
    doctorId: 'doctor-1',
    doctorName: 'Doctor',
    clinicServiceId: 'service-1',
    clinicServiceName: 'Consultation',
    reasonForVisit: 'Booking reason',
    appointmentStart: '2026-11-12 09:00:00',
    appointmentStartInstant: new Date('2026-11-12T03:30:00Z'),
    status,
  };
  const markPastConfirmedNoShows = vi.fn().mockResolvedValue(1);
  const clinicalSetup = {
    searchPatientsForHistory: vi.fn().mockResolvedValue([
      {
        id: 'patient-1',
        name: 'Patient',
        phone: '9876543210',
        gender: null,
        ageYears: 40,
        dateOfBirth: null,
      },
    ]),
    listVisitsForPatientHistory: vi
      .fn()
      .mockResolvedValue([visit, { ...visit, id: 'unlinked', appointmentRequestId: null }]),
    listAppointmentsForPatientHistory: vi.fn().mockResolvedValue([appointment]),
  };
  const service = Object.create(DoctorHistoryService.prototype) as DoctorHistoryService;
  Object.defineProperty(service, 'repos', {
    value: { clinicalSetup, appointmentLifecycle: { markPastConfirmedNoShows } },
  });
  return { service, appointment, visit, clinicalSetup, markPastConfirmedNoShows };
}

describe('patient history status projection', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each(['confirmed', 'cancelled', 'no_show', 'visited'])(
    'shows a linked appointment only once with %s status and its clinical details',
    async (status) => {
      const h = setup(status);
      const result = await h.service.searchPatientHistory('clinic-1', { phone: '9876543210' });
      const history = result.patients[0]!.history;
      expect(history).toHaveLength(2);
      expect(history.some((row) => row.kind === 'appointment')).toBe(false);
      expect(history.find((row) => row.id === 'visit-1')).toMatchObject({
        status,
        appointment_request_id: 'appointment-1',
        reason_for_visit: 'Recorded reason',
        examination_notes: 'Preserved examination',
        diagnosis: 'Preserved diagnosis',
        advice: 'Preserved advice',
        at: h.visit.visitedAt.toISOString(),
        at_local: '2026-11-12T09:30:00',
      });
      const unlinked = history.find((row) => row.id === 'unlinked');
      expect(unlinked?.appointment_request_id).toBeNull();
      expect(unlinked).not.toHaveProperty('status');
      expect(h.markPastConfirmedNoShows).toHaveBeenCalledWith('clinic-1');
      expect(h.markPastConfirmedNoShows.mock.invocationCallOrder[0]).toBeLessThan(
        h.clinicalSetup.listAppointmentsForPatientHistory.mock.invocationCallOrder[0]!,
      );
    },
  );

  it('shows a pending booking as not confirmed from its scheduled start while allowing later confirmation', async () => {
    const h = setup('pending_confirmation');
    h.clinicalSetup.listVisitsForPatientHistory.mockResolvedValue([]);
    const startTime = h.appointment.appointmentStartInstant.getTime();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(startTime - 1);
    const search = () => h.service.searchPatientHistory('clinic-1', { name: 'Patient' });

    expect((await search()).patients[0]?.history).toMatchObject([
      { id: 'appointment-1', status: 'pending_confirmation' },
    ]);
    clock.mockReturnValue(startTime);
    expect((await search()).patients[0]?.history).toMatchObject([
      { id: 'appointment-1', status: 'not_confirmed' },
    ]);
    expect(h.appointment.status).toBe('pending_confirmation');

    h.appointment.status = 'confirmed';
    clock.mockReturnValue(startTime + 1);
    expect((await search()).patients[0]?.history).toMatchObject([
      { id: 'appointment-1', status: 'confirmed' },
    ]);
  });

  it('uses the latest linked visit and keeps a separate booking at the same time', async () => {
    const h = setup('visited');
    h.clinicalSetup.listVisitsForPatientHistory.mockResolvedValue([
      h.visit,
      {
        ...h.visit,
        id: 'older-visit',
        visitedAt: new Date('2026-11-12T03:55:00Z'),
        visitedAtLocal: '2026-11-12 09:25:00',
      },
    ]);
    h.clinicalSetup.listAppointmentsForPatientHistory.mockResolvedValue([
      h.appointment,
      {
        ...h.appointment,
        id: 'other-appointment',
        doctorId: 'other-doctor',
        status: 'confirmed',
        appointmentStart: h.visit.visitedAtLocal,
        appointmentStartInstant: h.visit.visitedAt,
      },
    ]);

    const result = await h.service.searchPatientHistory('clinic-1', { name: 'Patient' });
    expect(result.patients[0]?.history).toMatchObject([
      { kind: 'visit', id: 'visit-1', status: 'visited', at: h.visit.visitedAt.toISOString() },
      { kind: 'appointment', id: 'other-appointment', at: h.visit.visitedAt.toISOString() },
    ]);
  });

  it('shows a recorded visit as visited when a legacy linked booking is still pending', async () => {
    const h = setup('pending_confirmation');
    h.clinicalSetup.listVisitsForPatientHistory.mockResolvedValue([h.visit]);
    const result = await h.service.searchPatientHistory('clinic-1', { name: 'Patient' });
    expect(result.patients[0]?.history).toMatchObject([{ id: 'visit-1', status: 'visited' }]);
  });

  it('sorts a visit and a separate appointment by instant after clinic midnight', async () => {
    const h = setup('visited');
    h.clinicalSetup.listAppointmentsForPatientHistory.mockResolvedValue([
      {
        ...h.appointment,
        id: 'other-appointment',
        appointmentStart: '2026-11-12 00:10:00',
        appointmentStartInstant: new Date('2026-11-11T18:40:00Z'),
      },
    ]);
    h.clinicalSetup.listVisitsForPatientHistory.mockResolvedValue([
      {
        ...h.visit,
        visitedAt: new Date('2026-11-11T18:45:00Z'),
        visitedAtLocal: '2026-11-12 00:15:00',
      },
    ]);

    const result = await h.service.searchPatientHistory('clinic-1', { name: 'Patient' });
    expect(result.patients[0]?.history).toMatchObject([
      { kind: 'visit', at: '2026-11-11T18:45:00.000Z', at_local: '2026-11-12T00:15:00' },
      { kind: 'appointment', at: '2026-11-11T18:40:00.000Z', at_local: '2026-11-12T00:10:00' },
    ]);
  });
  it('uses the joined appointment status when a legacy visit links an appointment outside the patient-id list', async () => {
    const h = setup('confirmed');
    h.clinicalSetup.listAppointmentsForPatientHistory.mockResolvedValue([]);
    h.clinicalSetup.listVisitsForPatientHistory.mockResolvedValue([
      { ...h.visit, appointmentStatus: 'cancelled' },
    ]);
    const result = await h.service.searchPatientHistory('clinic-1', { phone: '9876543210' });
    expect(result.patients[0]!.history[0]).toMatchObject({
      kind: 'visit',
      status: 'cancelled',
      examination_notes: 'Preserved examination',
    });
  });
  it('does not reconcile unrelated records for an empty patient search', async () => {
    const h = setup('confirmed');
    h.clinicalSetup.searchPatientsForHistory.mockResolvedValue([]);
    await expect(
      h.service.searchPatientHistory('clinic-1', { phone: '9876543210' }),
    ).resolves.toEqual({ patients: [] });
    expect(h.markPastConfirmedNoShows).not.toHaveBeenCalled();
    expect(h.clinicalSetup.listVisitsForPatientHistory).not.toHaveBeenCalled();
  });
});
