import { afterAll, describe, expect, it } from 'vitest';

import { closeDatabaseConnection, createDatabaseConnection } from '../src/client';
import { AppointmentLifecycleRepository } from '../src/repositories/appointment-lifecycle.repository';

// Query compilation uses Postgres.js laziness; no live database is accessed.
const connection = createDatabaseConnection('postgresql://postgres:postgres@localhost:5432/test');
afterAll(() => closeDatabaseConnection(connection));

const CLINIC_ID = '00000000-0000-0000-0000-000000000001';
const CALLBACK_ID = '00000000-0000-0000-0000-000000000101';

describe('callback request completion queries', () => {
  it('updates only a pending callback belonging to the requested clinic', () => {
    const query = new AppointmentLifecycleRepository(connection.db)
      .completePendingCallbackRequest(CLINIC_ID, CALLBACK_ID)
      .toSQL();

    expect(query.sql).toContain('update "callback_requests"');
    expect(query.sql).toContain('"callback_requests"."clinic_id" =');
    expect(query.sql).toContain('"callback_requests"."id" =');
    expect(query.sql).toContain('"callback_requests"."status" =');
    expect(query.params).toContain('completed');
    expect(query.params).toContain(CLINIC_ID);
    expect(query.params).toContain(CALLBACK_ID);
    expect(query.params).toContain('pending');
  });

  it('looks up callbacks by both clinic and callback id', () => {
    const query = new AppointmentLifecycleRepository(connection.db)
      .findCallbackRequestById(CLINIC_ID, CALLBACK_ID)
      .toSQL();

    expect(query.sql).toContain('"callback_requests"."clinic_id" =');
    expect(query.sql).toContain('"callback_requests"."id" =');
    expect(query.params).toEqual([CLINIC_ID, CALLBACK_ID, 1]);
  });
});
