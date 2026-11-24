import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it, vi } from 'vitest';

import type { Database } from '../src/client';
import { AppointmentLifecycleRepository } from '../src/repositories/appointment-lifecycle.repository';

const clinicId = '00000000-0000-4000-8000-000000000301';
const doctorId = '00000000-0000-4000-8000-000000000401';
const fromDate = '2026-02-01';
const toDate = '2026-02-28';

function repositoryHarness() {
  const execute = vi.fn().mockResolvedValue([]);
  const transaction = vi.fn(
    async (callback: (context: { execute: typeof execute }) => Promise<unknown>) =>
      callback({ execute }),
  );
  const repository = new AppointmentLifecycleRepository({
    execute,
    transaction,
  } as unknown as Database);
  return { execute, transaction, repository };
}

function compiledQueries(execute: ReturnType<typeof vi.fn>) {
  return execute.mock.calls.map(([statement]) => new PgDialect().sqlToQuery(statement));
}

describe('clinic administrator analytics aggregation queries', () => {
  it('scopes all six all-doctor queries to the clinic and inclusive date range', async () => {
    const { execute, transaction, repository } = repositoryHarness();

    await repository.getClinicAnalytics({ clinicId, fromDate, toDate });

    expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'repeatable read',
      accessMode: 'read only',
    });
    expect(execute).toHaveBeenCalledTimes(6);
    const queries = compiledQueries(execute);
    for (const query of queries) {
      expect(query.params).toContain(clinicId);
      expect(query.params).toContain(fromDate);
      expect(query.params).toContain(toDate);
      expect(query.params).not.toContain(doctorId);
      expect(query.sql).toContain('a.clinic_id =');
      expect(query.sql).not.toContain('a.doctor_id =');
      expect(query.sql).toContain('a.appointment_start >= b.range_start');
      expect(query.sql).toContain("a.appointment_start < b.range_end + interval '1 day'");
      expect(query.sql).not.toMatch(/patient_name|patient_phone|examination_notes|advice/);
    }

    expect(queries[0]!.sql).toContain("a.status IN ('confirmed', 'visited', 'no_show')");
    expect(queries[0]!.sql).toContain('count(DISTINCT appointment_date)');
    expect(queries[1]!.sql).toContain(
      "generate_series(b.range_start, b.range_end, interval '1 day')",
    );
    for (const query of queries.slice(1, 4)) {
      expect(query.sql).toContain("a.status IN ('confirmed', 'visited', 'no_show')");
      expect(query.sql).toContain("VALUES ('confirmed'), ('visited')");
      expect(query.sql).toContain('CROSS JOIN statuses AS s');
      expect(query.sql).toContain('CROSS JOIN LATERAL');
      expect(query.sql).toContain("SELECT 'confirmed'::text AS status");
      expect(query.sql).toContain("SELECT 'visited'::text AS status");
      expect(query.sql).toContain("WHERE a.status = 'visited'");
      expect(query.sql).toContain('reporting.status');
    }
    expect(queries[4]!.sql).toContain("a.status = 'confirmed'");
    expect(queries[4]!.sql).toContain('LIMIT 5');
    expect(queries[5]!.sql).toContain("a.status IN ('confirmed', 'visited')");
    expect(queries[5]!.sql).toContain('SELECT DISTINCT');
  });

  it('adds the selected doctor predicate to every aggregate query', async () => {
    const { execute, repository } = repositoryHarness();

    await repository.getClinicAnalytics({ clinicId, doctorId, fromDate, toDate });

    expect(execute).toHaveBeenCalledTimes(6);
    const queries = compiledQueries(execute);
    for (const query of queries) {
      expect(query.params).toContain(clinicId);
      expect(query.params).toContain(doctorId);
      expect(query.params).toContain(fromDate);
      expect(query.params).toContain(toDate);
      expect(query.sql).toContain('a.clinic_id =');
      expect(query.sql).toContain('a.doctor_id =');
      expect(query.sql).toContain('a.appointment_start >= b.range_start');
      expect(query.sql).toContain("a.appointment_start < b.range_end + interval '1 day'");
    }
  });
});
