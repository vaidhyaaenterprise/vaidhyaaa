import { and, asc, desc, eq, gt, gte, inArray, lt, not, or } from 'drizzle-orm';

import type { Database } from '../client';
import { clinicNotDeleted } from './clinic-deletion';
import { portalActivityLogs as doctorActivityLogs } from '../schema/tables/doctor-activity';
import { assertPortalActivityCanBeRecorded, IGNORED_PORTAL_ACTIVITY_ACTIONS } from './portal-activity-policy';

export type DoctorActivityScope = {
  clinicId: string;
  doctorId: string;
  actorUserId: string;
};

export type DoctorActivityRow = Omit<typeof doctorActivityLogs.$inferSelect, 'doctorId' | 'actorRole'> & { doctorId: string; actorRole: 'doctor' };
export type DoctorActivityInsert = DoctorActivityScope & {
  action: string;
  source: 'automatic' | 'manual';
  summary: string;
  targetType?: string | null;
  targetId?: string | null;
};

export type DoctorActivityListOptions = {
  cutoff: Date;
  from?: Date;
  toExclusive?: Date;
  order?: 'asc' | 'desc';
  limit?: number;
  cursor?: { createdAt: string; id: string };
};

export class DoctorActivityRepository {
  constructor(private readonly db: Database) {}

  insert(values: DoctorActivityInsert, transaction: Database = this.db) {
    assertPortalActivityCanBeRecorded(values.action, values.source);
    // Copy the allowed columns explicitly: client timestamps/IDs cannot rewrite
    // chronology or extend the retention of a manually added activity.
    return transaction.insert(doctorActivityLogs).values({
      clinicId: values.clinicId,
      doctorId: values.doctorId,
      actorUserId: values.actorUserId,
      actorRole: 'doctor',
      action: values.action,
      source: values.source,
      summary: values.summary,
      targetType: values.targetType ?? null,
      targetId: values.targetId ?? null,
    }).returning();
  }

  list(scope: DoctorActivityScope, options: DoctorActivityListOptions) {
    const ascending = options.order === 'asc';
    const compare = ascending ? gt : lt;
    const sort = ascending ? asc : desc;
    const filters = [
      eq(doctorActivityLogs.clinicId, scope.clinicId),
      eq(doctorActivityLogs.doctorId, scope.doctorId),
      eq(doctorActivityLogs.actorUserId, scope.actorUserId),
      eq(doctorActivityLogs.actorRole, 'doctor'),
      gte(doctorActivityLogs.createdAt, options.cutoff),
    ];
    if (options.from) filters.push(gte(doctorActivityLogs.createdAt, options.from));
    if (options.toExclusive) filters.push(lt(doctorActivityLogs.createdAt, options.toExclusive));
    if (options.cursor) {
      const cursorTime = new Date(options.cursor.createdAt);
      filters.push(or(
        compare(doctorActivityLogs.createdAt, cursorTime),
        and(eq(doctorActivityLogs.createdAt, cursorTime), compare(doctorActivityLogs.id, options.cursor.id)),
      )!);
    }
    filters.push(not(and(eq(doctorActivityLogs.source, 'automatic'), inArray(doctorActivityLogs.action, [...IGNORED_PORTAL_ACTIVITY_ACTIONS]))!));
    return this.db.select().from(doctorActivityLogs).where(and(...filters))
      .orderBy(sort(doctorActivityLogs.createdAt), sort(doctorActivityLogs.id))
      .limit(Math.max(1, Math.min(options.limit ?? 30, 101)));
  }

  deleteExpired(cutoff: Date, limit = 500) {
    const expired = this.db.select({ id: doctorActivityLogs.id }).from(doctorActivityLogs)
      .where(and(lt(doctorActivityLogs.createdAt, cutoff), clinicNotDeleted(doctorActivityLogs.clinicId)))
      .orderBy(asc(doctorActivityLogs.createdAt), asc(doctorActivityLogs.id))
      .limit(Math.max(1, Math.min(limit, 1000)))
      .for('update', { skipLocked: true });
    return this.db.delete(doctorActivityLogs).where(and(
      inArray(doctorActivityLogs.id, expired),
      lt(doctorActivityLogs.createdAt, cutoff),
      clinicNotDeleted(doctorActivityLogs.clinicId),
    )).returning({ id: doctorActivityLogs.id });
  }
}
