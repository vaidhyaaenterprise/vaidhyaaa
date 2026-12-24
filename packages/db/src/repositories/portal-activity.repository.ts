import { and, asc, desc, eq, getTableColumns, gt, gte, inArray, lt, not, or } from 'drizzle-orm';
import { createHash } from 'node:crypto';

import type { Database } from '../client';
import { doctors, portalActivityLogs, users } from '../schema';
import type { DoctorActivityListOptions } from './doctor-activity.repository';
import { assertPortalActivityCanBeRecorded, IGNORED_PORTAL_ACTIVITY_ACTIONS } from './portal-activity-policy';

export type PortalActivityInsert = {
  clinicId: string;
  actorUserId: string;
  action: string;
  source: 'automatic' | 'manual';
  summary: string;
  targetType?: string | null;
  targetId?: string | null;
};
export type PortalActivityListOptions = DoctorActivityListOptions & { doctorId?: string; adminOnly?: boolean };
export type PortalAuthActivityInsert = {
  clinicId: string; actorUserId: string; requestId: string;
} & ({ actorRole: 'doctor'; doctorId: string } | { actorRole: 'clinic_admin' });

export class PortalActivityRepository {
  constructor(private readonly db: Database) {}

  insertAdmin(values: PortalActivityInsert, transaction: Database = this.db) {
    assertPortalActivityCanBeRecorded(values.action, values.source);
    return transaction.insert(portalActivityLogs).values({
      clinicId: values.clinicId,
      actorUserId: values.actorUserId,
      actorRole: 'clinic_admin',
      doctorId: null,
      action: values.action,
      source: values.source,
      summary: values.summary,
      targetType: values.targetType ?? null,
      targetId: values.targetId ?? null,
    }).returning();
  }

  insertAuthEvent(
    values: PortalAuthActivityInsert,
    transaction: Database = this.db,
    action: 'portal_signed_in' | 'portal_signed_out' = 'portal_signed_in',
  ) {
    const doctorId = values.actorRole === 'doctor' ? values.doctorId : null;
    const targetId = createHash('sha256').update(JSON.stringify([
      values.clinicId, values.actorUserId, values.actorRole, doctorId, values.requestId,
    ])).digest('hex');
    const portal = values.actorRole === 'doctor' ? 'doctor' : 'clinic administrator';
    const verb = action === 'portal_signed_in' ? 'Signed in to' : 'Signed out of';
    return transaction.insert(portalActivityLogs).values({
      clinicId: values.clinicId, actorUserId: values.actorUserId, actorRole: values.actorRole, doctorId,
      source: 'automatic', action, targetType: 'auth_request', targetId,
      summary: `${verb} the ${portal} portal.`,
    }).onConflictDoNothing().returning();
  }

  listClinic(scope: { clinicId: string }, options: PortalActivityListOptions) {
    const ascending = options.order === 'asc';
    const compare = ascending ? gt : lt;
    const sort = ascending ? asc : desc;
    const filters = [
      eq(portalActivityLogs.clinicId, scope.clinicId),
      gte(portalActivityLogs.createdAt, options.cutoff),
    ];
    if (options.adminOnly) filters.push(eq(portalActivityLogs.actorRole, 'clinic_admin'));
    if (options.doctorId) filters.push(eq(portalActivityLogs.doctorId, options.doctorId), eq(portalActivityLogs.actorRole, 'doctor'));
    if (options.from) filters.push(gte(portalActivityLogs.createdAt, options.from));
    if (options.toExclusive) filters.push(lt(portalActivityLogs.createdAt, options.toExclusive));
    if (options.cursor) {
      const cursorTime = new Date(options.cursor.createdAt);
      filters.push(or(
        compare(portalActivityLogs.createdAt, cursorTime),
        and(eq(portalActivityLogs.createdAt, cursorTime), compare(portalActivityLogs.id, options.cursor.id)),
      )!);
    }
    filters.push(not(and(eq(portalActivityLogs.source, 'automatic'), inArray(portalActivityLogs.action, [...IGNORED_PORTAL_ACTIVITY_ACTIONS]))!));
    return this.db.select({
      ...getTableColumns(portalActivityLogs),
      actorName: users.name,
      actorEmail: users.email,
      doctorName: doctors.name,
    }).from(portalActivityLogs)
      .leftJoin(users, eq(users.id, portalActivityLogs.actorUserId))
      .leftJoin(doctors, and(eq(doctors.id, portalActivityLogs.doctorId), eq(doctors.clinicId, portalActivityLogs.clinicId)))
      .where(and(...filters))
      .orderBy(sort(portalActivityLogs.createdAt), sort(portalActivityLogs.id))
      .limit(Math.max(1, Math.min(options.limit ?? 30, 101)));
  }
}
