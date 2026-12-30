import { and, desc, eq, gte, isNotNull, isNull, lt, or, sql, type SQL } from 'drizzle-orm';
import { DEFAULT_CLINIC_TIMEZONE } from '@vaidya/shared';

import type { Database } from '../client';
import { clinicNotDeleted } from './clinic-deletion';
import {
  callTranscripts,
  calls,
  clinicHolidays,
  clinicHours,
  clinicTelephonySettings,
  clinics,
} from '../schema';

export type CallRow = typeof calls.$inferSelect;

// Callers can supply an instant or an offset-free timestamp on the clinic clock.
type CallTimestamp = Date | string | null | undefined;
type CallWrite = Omit<
  typeof calls.$inferInsert,
  'startedAt' | 'endedAt' | 'startedAtLocal' | 'endedAtLocal'
> & {
  startedAt?: CallTimestamp;
  endedAt?: CallTimestamp;
};

function callTimestamp(value: CallTimestamp, timezone: SQL) {
  if (value == null) return { instant: value, local: value };
  if (typeof value === 'string') {
    return { instant: sql`(${value}::timestamp AT TIME ZONE ${timezone})`, local: value };
  }
  return {
    instant: value,
    local: sql`(${value.toISOString()}::timestamptz AT TIME ZONE ${timezone})`,
  };
}

function callTimestampFields(clinicId: string, values: Pick<CallWrite, 'startedAt' | 'endedAt'>) {
  const timezone = sql`coalesce(
    (select ${clinics.timezone} from ${clinics} where ${clinics.id} = ${clinicId}),
    ${DEFAULT_CLINIC_TIMEZONE}
  )`;
  const start = callTimestamp(values.startedAt, timezone);
  const end = callTimestamp(values.endedAt, timezone);
  return {
    startedAt: start.instant,
    startedAtLocal: start.local,
    endedAt: end.instant,
    endedAtLocal: end.local,
  };
}

export class VoiceRepository {
  constructor(private readonly db: Database) {}

  async sumCallDurationSeconds(clinicId: string, from: Date, to: Date) {
    const occurredAt = sql`coalesce(${calls.startedAt}, ${calls.createdAt})`;
    const duration = sql`coalesce(
      ${calls.durationSeconds}, extract(epoch from ${calls.endedAt} - ${calls.startedAt}), 0
    )`;
    const [usage] = await this.db
      .select({
        seconds: sql<number>`coalesce(sum(greatest(0, ${duration})), 0)`.mapWith(Number),
      })
      .from(calls)
      .where(
        and(
          eq(calls.clinicId, clinicId),
          gte(occurredAt, sql.param(from, calls.startedAt)),
          lt(occurredAt, sql.param(to, calls.startedAt)),
          sql`${calls.outcome} is distinct from 'forwarded'`,
        ),
      );
    return Math.floor(usage?.seconds ?? 0);
  }

  findTelephonyByProviderNumber(provider: string, providerNumber: string) {
    return this.db
      .select()
      .from(clinicTelephonySettings)
      .where(
        and(
          eq(clinicTelephonySettings.provider, provider),
          eq(clinicTelephonySettings.providerNumber, providerNumber),
          eq(clinicTelephonySettings.active, true),
        ),
      )
      .limit(1);
  }

  findCallById(clinicId: string, callId: string) {
    return this.db
      .select()
      .from(calls)
      .where(and(eq(calls.clinicId, clinicId), eq(calls.id, callId)))
      .limit(1);
  }

  findCallByIdGlobal(callId: string) {
    return this.db
      .select()
      .from(calls)
      .where(and(eq(calls.id, callId), clinicNotDeleted(calls.clinicId)))
      .limit(1);
  }

  findCallByProviderCallId(clinicId: string, provider: string, providerCallId: string) {
    return this.db
      .select()
      .from(calls)
      .where(
        and(
          eq(calls.clinicId, clinicId),
          eq(calls.provider, provider),
          eq(calls.providerCallId, providerCallId),
        ),
      )
      .limit(1);
  }

  findCallBySessionId(clinicId: string, sessionId: string) {
    return this.db
      .select()
      .from(calls)
      .where(and(eq(calls.clinicId, clinicId), eq(calls.sessionId, sessionId)))
      .limit(1);
  }

  withSarvamInteraction<T>(
    clinicId: string,
    interactionId: string,
    work: (tx: Database) => Promise<T>,
  ) {
    return this.db.transaction(async (tx) => {
      // The summary and the transcript can arrive concurrently on different instances.
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`sarvam-call:${clinicId}:${interactionId}`}, 0))`,
      );
      return work(tx);
    });
  }

  findSarvamCall(clinicId: string, interactionId: string, sessionId: string | null = null) {
    const exact = eq(calls.sarvamInteractionId, interactionId);
    const legacy = and(
      isNull(calls.sarvamInteractionId),
      or(
        sessionId ? eq(calls.sessionId, sessionId) : undefined,
        and(
          eq(calls.provider, 'sarvam'),
          eq(calls.providerCallId, interactionId),
          sessionId ? or(isNull(calls.sessionId), eq(calls.sessionId, sessionId)) : undefined,
        ),
      ),
    );
    return this.db
      .select()
      .from(calls)
      .where(and(eq(calls.clinicId, clinicId), or(exact, legacy)))
      .orderBy(
        sql`case when ${exact} then 0 else 1 end`,
        sql`nullif(btrim(${calls.summary}), '') is null`,
        desc(calls.updatedAt),
        desc(calls.id),
      )
      .limit(1);
  }

  createCall(values: CallWrite) {
    return this.db
      .insert(calls)
      .values({ ...values, ...callTimestampFields(values.clinicId, values) })
      .returning();
  }

  updateCall(clinicId: string, callId: string, values: Partial<CallWrite>) {
    return this.db
      .update(calls)
      .set({ ...values, ...callTimestampFields(clinicId, values), updatedAt: new Date() })
      .where(and(eq(calls.clinicId, clinicId), eq(calls.id, callId)))
      .returning();
  }

  insertCallTranscript(values: typeof callTranscripts.$inferInsert) {
    return this.db.insert(callTranscripts).values(values).returning();
  }

  async hasSarvamTranscript(clinicId: string, callId: string) {
    const [turn] = await this.db
      .select({ id: callTranscripts.id })
      .from(callTranscripts)
      .where(
        and(
          eq(callTranscripts.clinicId, clinicId),
          eq(callTranscripts.callId, callId),
          isNotNull(callTranscripts.turnIndex),
        ),
      )
      .limit(1);
    return Boolean(turn);
  }

  async insertSarvamTranscript(turns: Array<typeof callTranscripts.$inferInsert>) {
    // Keep batched inserts below PostgreSQL's query parameter limit.
    const batchSize = 500;
    for (let index = 0; index < turns.length; index += batchSize) {
      await this.db.insert(callTranscripts).values(turns.slice(index, index + batchSize));
    }
  }

  listClinicHours(clinicId: string) {
    return this.db
      .select()
      .from(clinicHours)
      .where(and(eq(clinicHours.clinicId, clinicId), eq(clinicHours.active, true)));
  }

  findHolidayOnDate(clinicId: string, date: string) {
    return this.db
      .select()
      .from(clinicHolidays)
      .where(
        and(
          eq(clinicHolidays.clinicId, clinicId),
          eq(clinicHolidays.holidayDate, date),
          eq(clinicHolidays.active, true),
        ),
      )
      .limit(1);
  }

  getClinicTimezone(clinicId: string) {
    return this.db
      .select({ timezone: clinics.timezone })
      .from(clinics)
      .where(eq(clinics.id, clinicId))
      .limit(1);
  }
}
