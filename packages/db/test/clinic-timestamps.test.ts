import { afterAll, describe, expect, it } from 'vitest';

import { closeDatabaseConnection, createDatabaseConnection } from '../src/client';
import { ClinicalSetupRepository } from '../src/repositories/clinical-setup.repository';
import { VoiceRepository } from '../src/repositories/voice.repository';

const connection = createDatabaseConnection('postgresql://postgres:postgres@localhost:5432/test');
afterAll(() => closeDatabaseConnection(connection));

const clinicId = '00000000-0000-0000-0000-000000000001';
const callId = '00000000-0000-0000-0000-000000000002';

describe('clinic-local timestamp queries', () => {
  it('projects an appointment instant and a visit wall clock using the same clinic timezone', () => {
    const repository = new ClinicalSetupRepository(connection.db);
    const appointments = repository.listAppointmentsForPatientHistory(clinicId, ['patient-1']);
    const visits = repository.listVisitsForPatientHistory(clinicId, ['patient-1']);
    if (!('toSQL' in appointments) || !('toSQL' in visits)) {
      throw new Error('Expected history queries for a nonempty patient list');
    }

    const appointmentSql = appointments.toSQL().sql;
    expect(appointmentSql).toContain('"appointment_requests"."appointment_start"');
    expect(appointmentSql).toContain(
      '"appointment_requests"."appointment_start" AT TIME ZONE "clinics"."timezone"',
    );
    expect(appointmentSql).toContain('"clinics"."id" = "appointment_requests"."clinic_id"');

    const visitSql = visits.toSQL().sql;
    expect(visitSql).toContain('"patient_visits"."visited_at" AT TIME ZONE "clinics"."timezone"');
    expect(visitSql).toContain('"clinics"."id" = "patient_visits"."clinic_id"');
  });

  it('inserts both the instant and the clinic wall clock for local and offset-bearing call times', () => {
    const wallClock = '2026-12-03 00:10:00';
    const end = new Date('2026-12-03T00:15:00+05:30');
    const query = new VoiceRepository(connection.db)
      .createCall({ clinicId, startedAt: wallClock, endedAt: end })
      .toSQL();

    expect(query.sql).toContain('"started_at", "ended_at", "started_at_local", "ended_at_local"');
    expect(query.sql).toMatch(/\$\d+::timestamp AT TIME ZONE coalesce\(/);
    expect(query.sql).toMatch(/\$\d+::timestamptz AT TIME ZONE coalesce\(/);
    expect(query.sql).toContain('select "clinics"."timezone" from "clinics"');
    expect(query.params.filter((value) => value === wallClock)).toHaveLength(2);
    expect(query.params.filter((value) => value === '2026-12-02T18:45:00.000Z')).toHaveLength(2);
  });

  it('changes both end fields together while leaving a previously saved start intact', () => {
    const newEnd = new Date('2026-12-02T18:45:00Z');
    const repository = new VoiceRepository(connection.db);
    const query = repository.updateCall(clinicId, callId, { endedAt: newEnd }).toSQL();
    const setClause = query.sql.split(' returning ')[0];

    expect(setClause).toContain('"ended_at" =');
    expect(setClause).toContain('"ended_at_local" =');
    expect(setClause).not.toContain('"started_at" =');
    expect(setClause).not.toContain('"started_at_local" =');
    expect(query.params.slice(-2)).toEqual([clinicId, callId]);
  });
});
