import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  closeDatabaseConnection,
  createDatabaseConnection,
  type DatabaseConnection,
} from '../src/client';
import { AppointmentLifecycleRepository } from '../src/repositories';

const CLINIC_ID = '00000000-0000-0000-0000-000000000001';
const DOCTOR_ID = '00000000-0000-0000-0000-000000000201';

describe('appointment conflict detail queries', () => {
  let connection: DatabaseConnection;
  let repository: AppointmentLifecycleRepository;

  beforeAll(() => {
    // Postgres.js is lazy, so compiling these queries does not open a connection.
    connection = createDatabaseConnection('postgresql://postgres:postgres@localhost:5432/test');
    repository = new AppointmentLifecycleRepository(connection.db);
  });

  afterAll(async () => {
    await closeDatabaseConnection(connection);
  });

  it('loads doctor and service names with tenant-scoped joins for future appointments', () => {
    const query = repository.listFutureActiveAppointments(CLINIC_ID, DOCTOR_ID).toSQL();

    expect(query.sql).toContain('left join "doctors"');
    expect(query.sql).toContain('left join "clinic_services"');
    expect(query.sql).toContain('"doctors"."clinic_id" = "appointment_requests"."clinic_id"');
    expect(query.sql).toContain(
      '"clinic_services"."clinic_id" = "appointment_requests"."clinic_id"',
    );
    expect(query.sql).toContain('"doctors"."name"');
    expect(query.sql).toContain('"clinic_services"."service_name"');
    expect(query.params).toContain(CLINIC_ID);
    expect(query.params).toContain(DOCTOR_ID);
  });

  it('uses the same enriched tenant-scoped projection for holiday conflicts', () => {
    const query = repository
      .listActiveAppointmentsOnDate(CLINIC_ID, '2026-09-21', [DOCTOR_ID])
      .toSQL();

    expect(query.sql).toContain('left join "doctors"');
    expect(query.sql).toContain('left join "clinic_services"');
    expect(query.sql).toContain('"doctors"."clinic_id" = "appointment_requests"."clinic_id"');
    expect(query.sql).toContain(
      '"clinic_services"."clinic_id" = "appointment_requests"."clinic_id"',
    );
    expect(query.params).toContain(CLINIC_ID);
    expect(query.params).toContain('2026-09-21');
    expect(query.params).toContain(DOCTOR_ID);
  });

  it('includes patient-call and doctor changes with the existing date retention and tenant guards', () => {
    const query = repository.listClinicAdminAppointmentActivities(CLINIC_ID).toSQL();
    const normalizedSql = query.sql.toLowerCase();

    expect(normalizedSql).toContain('"appointment_events"."created_at" at time zone');
    expect(normalizedSql).toContain('"appointment_requests"."appointment_start"::date');
    expect(normalizedSql).toContain('::date - 3');
    expect(normalizedSql).not.toContain('"actor_type"');
    expect(normalizedSql).toContain(
      '"appointment_requests"."clinic_id" = "appointment_events"."clinic_id"',
    );
    expect(normalizedSql).toContain('"doctors"."clinic_id" = "appointment_events"."clinic_id"');
    expect(normalizedSql).toContain(
      '"clinic_services"."clinic_id" = "appointment_events"."clinic_id"',
    );
    expect(query.params).toContain('appointment.cancelled');
    expect(query.params).toContain('appointment.rescheduled');
    expect(query.params).toContain(CLINIC_ID);
  });

  it('selects one latest change per appointment before retention and the 100-appointment limit', () => {
    const { sql, params } = repository.listClinicAdminAppointmentActivities(CLINIC_ID).toSQL();
    const normalizedSql = sql.toLowerCase();
    expect(normalizedSql).toContain(
      'select distinct on ("appointment_events"."appointment_request_id")',
    );
    const latestSelection = normalizedSql.slice(
      normalizedSql.indexOf('inner join (select distinct on'),
      normalizedSql.indexOf('"latest_appointment_changes" on'),
    );
    expect(latestSelection).toContain('"appointment_events"."clinic_id" =');
    expect(latestSelection).not.toContain('"actor_type"');
    expect(latestSelection).toContain(
      'order by "appointment_events"."appointment_request_id", "appointment_events"."created_at" desc, "appointment_events"."id" desc',
    );
    expect(latestSelection).not.toContain('::date - 3');
    expect(latestSelection).not.toContain('limit');
    expect(normalizedSql).toContain(
      'order by "appointment_events"."created_at" desc, "appointment_events"."id" desc limit',
    );
    expect(params.at(-1)).toBe(100);
  });
});
