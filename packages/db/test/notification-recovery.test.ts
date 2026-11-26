import { afterAll, describe, expect, it } from 'vitest';
import { closeDatabaseConnection, createDatabaseConnection } from '../src/client';
import { NotificationRepository } from '../src/repositories/notification.repository';

const connection = createDatabaseConnection('postgresql://postgres:postgres@localhost:5432/test');
afterAll(() => closeDatabaseConnection(connection));

describe('notification delivery lease recovery', () => {
  it('reclaims only expired processing leases below the retry limit and encodes timestamps', () => {
    const cutoff = new Date('2026-11-26T04:00:00Z');
    const query = new NotificationRepository(connection.db).releaseStaleProcessing(cutoff).toSQL();
    expect(query.sql).toContain('"status" =');
    expect(query.sql).toContain('"updated_at" <=');
    expect(query.sql).toContain('"attempt_count" < "notification_events"."max_attempts"');
    expect(query.params).toContain('processing');
    expect(query.params).toContain(cutoff.toISOString());
    expect(query.params.some((value) => value instanceof Date)).toBe(false);
  });
});
