import { describe, expect, it } from 'vitest';
import { computeClinicSetupProgress, type ClinicSetupSnapshot } from './clinic-setup-status';

const TODAY = '2026-11-26';
const confirmedRules = { completed_once: false, booking_rules_confirmed: true };
function configured(): ClinicSetupSnapshot {
  return {
    doctors: [
      { id: 'doctor-1', name: 'Doctor', qualification: 'MBBS', user_id: null, active: true },
    ],
    services: [
      {
        id: 'service-1',
        service_name: 'Consultation',
        service_key: 'general_consultation',
        active: true,
      },
    ],
    mappings: [
      {
        id: 'mapping-1',
        doctor_id: 'doctor-1',
        clinic_service_id: 'service-1',
        consultation_fee_amount: '500',
        active: true,
      },
    ],
    hours: [
      { id: 'hours-1', day_of_week: 1, start_time: '09:00', end_time: '13:00', active: true },
    ],
    schedules: [
      {
        id: 'schedule-1',
        doctor_id: 'doctor-1',
        doctor_service_id: 'mapping-1',
        day_of_week: 1,
        start_time: '09:00:00',
        end_time: '12:00:00',
        active: true,
      },
    ],
    rules: [
      {
        id: 'rule-1',
        doctor_id: 'doctor-1',
        clinic_service_id: 'service-1',
        slot_duration_minutes: 15,
        capacity_per_slot: 1,
        booking_horizon_days: 45,
        active: true,
      },
    ],
  };
}

describe('saved clinic setup progress', () => {
  it('gives a new clinic four stable steps and links', () => {
    const progress = computeClinicSetupProgress(
      { doctors: [], services: [], mappings: [], hours: [], schedules: [], rules: [] },
      TODAY,
    );
    expect(progress.complete).toBe(false);
    expect(progress.guidanceComplete).toBe(false);
    expect(progress.completedCount).toBe(0);
    expect(progress.steps.map(({ id, href, complete }) => ({ id, href, complete }))).toEqual(
      ['doctors', 'hours', 'schedules', 'booking'].map((id) => ({
        id,
        href: `/clinic-setup?section=${id}`,
        complete: false,
      })),
    );
  });

  it('waits at three steps when the only booking rule is an unconfirmed default', () => {
    expect(computeClinicSetupProgress(configured(), TODAY)).toMatchObject({
      complete: false,
      guidanceComplete: false,
      completedCount: 3,
    });
    expect(computeClinicSetupProgress(configured(), TODAY, confirmedRules)).toMatchObject({
      complete: true,
      guidanceComplete: true,
      completedCount: 4,
    });
  });

  it('keeps historical guidance completion separate from current setup readiness', () => {
    const progress = computeClinicSetupProgress(
      { doctors: [], services: [], mappings: [], hours: [], schedules: [], rules: [] },
      TODAY,
      { ...confirmedRules, completed_once: true },
    );

    expect(progress).toMatchObject({
      complete: false,
      guidanceComplete: true,
      completedCount: 0,
    });
    expect(progress.steps.every((step) => !step.complete)).toBe(true);
  });

  it.each(['doctors', 'services', 'mappings'] as const)(
    'does not count an inactive %s row',
    (field) => {
      const snapshot = configured();
      snapshot[field] = snapshot[field].map((row) => ({ ...row, active: false })) as never;
      const progress = computeClinicSetupProgress(snapshot, TODAY, confirmedRules);
      expect(progress.steps.find((step) => step.id === 'doctors')?.complete).toBe(false);
      expect(progress.steps.find((step) => step.id === 'booking')?.complete).toBe(false);
    },
  );

  it.each([
    { doctor_id: 'other-doctor' },
    { doctor_service_id: 'other-mapping' },
    { active: false },
    { day_of_week: 2 },
    { start_time: '13:00', end_time: '14:00' },
    { start_time: '14:00', end_time: '09:00' },
    { start_time: '25:00' },
    { effective_to: '2026-11-25' },
    { effective_from: '2027-01-01', effective_to: '2026-12-01' },
  ])('ignores a schedule that cannot match the saved pair and clinic hours: %j', (patch) => {
    const snapshot = configured();
    snapshot.schedules = [{ ...snapshot.schedules[0]!, ...patch }];
    const progress = computeClinicSetupProgress(snapshot, TODAY, confirmedRules);
    expect(progress.steps.find((step) => step.id === 'schedules')?.complete).toBe(false);
    expect(progress.complete).toBe(false);
  });

  it.each([
    { doctor_id: 'other-doctor' },
    { clinic_service_id: 'other-service' },
    { active: false },
    { slot_duration_minutes: 5 },
    { slot_duration_minutes: 15.5 },
    { capacity_per_slot: 0 },
    { effective_to: '2026-11-25' },
  ])('does not combine a schedule with an unrelated or invalid rule: %j', (patch) => {
    const snapshot = configured();
    snapshot.rules = [{ ...snapshot.rules[0]!, ...patch }];
    expect(computeClinicSetupProgress(snapshot, TODAY, confirmedRules)).toMatchObject({
      complete: false,
      completedCount: 3,
    });
  });

  it('keeps unrelated active doctors from supplying different parts of a complete setup', () => {
    const snapshot = configured();
    snapshot.doctors = [...snapshot.doctors, { ...snapshot.doctors[0]!, id: 'doctor-2' }];
    snapshot.mappings = [
      ...snapshot.mappings,
      { ...snapshot.mappings[0]!, id: 'mapping-2', doctor_id: 'doctor-2' },
    ];
    snapshot.rules = [{ ...snapshot.rules[0]!, doctor_id: 'doctor-2' }];
    expect(computeClinicSetupProgress(snapshot, TODAY, confirmedRules).complete).toBe(false);
  });

  it('allows future saved configuration without promising slots within a booking horizon', () => {
    const snapshot = configured();
    snapshot.schedules = [{ ...snapshot.schedules[0]!, effective_from: '2028-01-01' }];
    snapshot.rules = [{ ...snapshot.rules[0]!, effective_from: '2028-01-01' }];
    expect(computeClinicSetupProgress(snapshot, TODAY, confirmedRules).complete).toBe(true);
    snapshot.schedules = [{ ...snapshot.schedules[0]!, effective_to: '2028-01-02' }];
    snapshot.rules = [{ ...snapshot.rules[0]!, effective_from: '2028-02-01' }];
    expect(computeClinicSetupProgress(snapshot, TODAY, confirmedRules).complete).toBe(false);
  });

  it('counts saved overlapping windows rather than reproducing slot availability validation', () => {
    const snapshot = configured();
    snapshot.schedules = [
      {
        ...snapshot.schedules[0]!,
        start_time: '12:59',
        end_time: '13:05',
        doctor_service_id: null,
      },
    ];
    expect(computeClinicSetupProgress(snapshot, TODAY, confirmedRules).complete).toBe(true);
  });
});
