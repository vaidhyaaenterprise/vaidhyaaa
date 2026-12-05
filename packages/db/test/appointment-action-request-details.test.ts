import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  closeDatabaseConnection,
  createDatabaseConnection,
  type DatabaseConnection,
} from '../src/client';
import { AppointmentLifecycleRepository } from '../src/repositories';

const CLINIC_ID = '00000000-0000-0000-0000-000000000001';

describe('pending appointment request slot query', () => {
  let connection: DatabaseConnection;
  let repository: AppointmentLifecycleRepository;
  beforeAll(() => {
    // Compiling the lazy Postgres query does not connect to a database.
    connection = createDatabaseConnection('postgresql://postgres:postgres@localhost:5432/test');
    repository = new AppointmentLifecycleRepository(connection.db);
  });
  afterAll(async () => closeDatabaseConnection(connection));

  it('joins the actual requested slot by ID and clinic without losing requests with no slot', () => {
    const { sql, params } = repository.listPendingActionRequests(CLINIC_ID).toSQL();
    expect(sql).toContain('left join "appointment_slots"');
    expect(sql).toContain(
      '"appointment_slots"."clinic_id" = "appointment_action_requests"."clinic_id"',
    );
    expect(sql).toContain(
      '"appointment_slots"."id" = "appointment_action_requests"."requested_new_slot_id"',
    );
    expect(sql).toContain('"appointment_slots"."start_time"');
    expect(sql).toContain('"appointment_slots"."end_time"');
    expect(sql).toContain('"appointment_action_requests"."clinic_id" =');
    expect(sql).toContain('"appointment_action_requests"."status" =');
    expect(params).toContain(CLINIC_ID);
    expect(params).toContain('pending');
  });
});
