import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it, vi } from 'vitest';

import type { Database } from '../src/client';
import { AppointmentLifecycleRepository } from '../src/repositories/appointment-lifecycle.repository';

const clinicId = '00000000-0000-4000-8000-000000000301';
const doctorId = '00000000-0000-4000-8000-000000000401';
const fromDate = '2026-02-01';
const toDate = '2026-02-28';
const monthlyFromDate = '2025-09-01';
const monthlyToDate = toDate;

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

    await repository.getClinicAnalytics({
      clinicId,
      fromDate,
      toDate,
      monthlyFromDate,
      monthlyToDate,
    });

    expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'repeatable read',
      accessMode: 'read only',
    });
    expect(execute).toHaveBeenCalledTimes(6);
    const queries = compiledQueries(execute);
    for (const query of queries) {
      expect(query.params).toContain(clinicId);
      if (query === queries[3]) {
        expect(query.params).toContain(monthlyFromDate);
        expect(query.params).toContain(monthlyToDate);
      } else {
        expect(query.params).toContain(fromDate);
        expect(query.params).toContain(toDate);
      }
      expect(query.params).not.toContain(doctorId);
      expect(query.sql).toContain('a.clinic_id =');
      expect(query.sql).not.toContain('a.doctor_id =');
      expect(query.sql).toContain('a.appointment_start >= b.range_start');
      expect(query.sql).toContain("a.appointment_start < b.range_end + interval '1 day'");
      expect(query.sql).not.toMatch(/patient_name|patient_phone|examination_notes|advice/);
    }

    expect(queries[0]!.sql).toContain("a.status IN ('confirmed', 'visited', 'no_show')");
    expect(queries[0]!.sql).toContain("count(*) FILTER (WHERE status = 'visited')");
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
    expect(queries[3]!.sql).toContain('FROM account AS a');
    expect(queries[3]!.sql).toContain('c.created_at');
    expect(queries[3]!.sql).toContain('coalesce(d.created_at, c.created_at)');
    expect(queries[3]!.sql).toContain('a.activation_month');
    expect(queries[3]!.sql).toContain('b.first_month');
    expect(queries[4]!.sql).toContain("a.status = 'confirmed'");
    expect(queries[4]!.sql).toContain('LIMIT 5');
    expect(queries[5]!.sql).toContain("a.status IN ('confirmed', 'visited')");
    expect(queries[5]!.sql).toContain('SELECT DISTINCT');
  });

  it('adds the selected doctor predicate to every aggregate query', async () => {
    const { execute, repository } = repositoryHarness();

    await repository.getClinicAnalytics({
      clinicId,
      doctorId,
      fromDate,
      toDate,
      monthlyFromDate,
      monthlyToDate,
    });

    expect(execute).toHaveBeenCalledTimes(6);
    const queries = compiledQueries(execute);
    for (const query of queries) {
      expect(query.params).toContain(clinicId);
      expect(query.params).toContain(doctorId);
      if (query === queries[3]) {
        expect(query.params).toContain(monthlyFromDate);
        expect(query.params).toContain(monthlyToDate);
      } else {
        expect(query.params).toContain(fromDate);
        expect(query.params).toContain(toDate);
      }
      expect(query.sql).toContain('a.clinic_id =');
      expect(query.sql).toContain('a.doctor_id =');
      expect(query.sql).toContain('a.appointment_start >= b.range_start');
      expect(query.sql).toContain("a.appointment_start < b.range_end + interval '1 day'");
    }
    expect(queries[3]!.params).toContain(doctorId);
    expect(queries[3]!.sql).toContain('d.id =');
  });

  it('groups the full selected year by month independently of the history window', async () => {
    const { execute, repository } = repositoryHarness();
    const months = Array.from({ length: 12 }, (_, index) => {
      const month = String(index + 1).padStart(2, '0');
      return {
        period_start: `2026-${month}-01`,
        label: '01',
        total: index,
        new_patients: index,
        follow_ups: 0,
      };
    });
    const dailyRows = [
      ...months.flatMap((row) => [
        { ...row, status: 'confirmed' },
        { ...row, status: 'visited', total: 0, new_patients: 0 },
      ]),
      ...['confirmed', 'visited'].map((status) => ({
        status,
        period_start: '2026-01-18',
        label: '18 Jan',
        total: 3,
        new_patients: 2,
        follow_ups: 1,
      })),
    ].sort((left, right) => left.period_start.localeCompare(right.period_start));
    execute
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(dailyRows)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(
        months.slice(6).map((row) => ({ ...row, status: 'confirmed', average_per_day: 1 })),
      );

    const { trends, monthlySummary } = await repository.getClinicAnalytics({
      clinicId,
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      monthlyFromDate: '2026-07-01',
      monthlyToDate: '2026-12-31',
    });

    for (const trend of [trends.confirmed, trends.visited]) {
      expect(trend.monthly.map((point) => point.periodStart)).toEqual(
        months.map((row) => row.period_start),
      );
      expect(trend.monthly[0]).toEqual({
        periodStart: '2026-01-01',
        label: 'Jan 2026',
        total: 3,
        newPatients: 2,
        followUps: 1,
      });
      expect(trend.monthly.at(-1)?.label).toBe('Dec 2026');
    }
    expect(trends.confirmed.monthly.at(-1)?.total).toBe(11);
    expect(trends.visited.monthly.at(-1)?.total).toBe(0);
    expect(monthlySummary).toHaveLength(6);
    expect(monthlySummary[0]?.periodStart).toBe('2026-07-01');
  });
});
