import { Inject, Injectable } from '@nestjs/common';
import { createRepositories, type DatabaseConnection, type Repositories } from '@vaidya/db';
import { AppError, type AuthContext } from '@vaidya/shared';
import { z } from 'zod';
import { DATABASE_CONNECTION } from '../database/database.module';
import { doctorManualActivitySchema, parseDoctorActivityInput } from './doctor-activity.schemas';
import { activityDateInTimezone, activityDateStart, doctorActivityCutoff, nextActivityDate } from './doctor-activity.time';
import { portalActivityEventSchema, portalActivityQuerySchema, type PortalActivityQuery } from './portal-activity.schemas';

type ActivityRow = {
  id: string; action: string; summary: string; source: 'automatic' | 'manual'; createdAt: Date;
  actorRole: 'doctor' | 'clinic_admin'; doctorId: string | null;
  actorName?: string | null; actorEmail?: string | null; doctorName?: string | null;
};
const PAGE_SIZE = 30;
const cursorSchema = z.object({
  id: z.string().uuid(), createdAt: z.string().datetime(), clinicId: z.string().uuid(),
  doctorId: z.string().uuid().nullable(), adminOnly: z.boolean(),
  from: z.string().nullable(), to: z.string().nullable(), order: z.enum(['asc', 'desc']),
}).strict();

export function requireClinicActivityScope(auth: AuthContext, clinicId?: string) {
  if (auth.clinicRole !== 'clinic_admin' || !auth.clinicId || !auth.userId ||
    (clinicId !== undefined && auth.clinicId !== clinicId)) {
    throw new AppError('FORBIDDEN', 'Clinic administrator access for this clinic is required.');
  }
  return { clinicId: auth.clinicId, actorUserId: auth.userId };
}

function present(row: ActivityRow, fallbackName?: string) {
  const actorName = (row.actorRole === 'doctor' ? row.doctorName?.trim() : '') ||
    row.actorName?.trim() || fallbackName || row.actorEmail?.trim() ||
    (row.actorRole === 'doctor' ? 'Doctor' : 'Clinic admin');
  return {
    id: row.id, action: row.action, summary: row.summary, source: row.source,
    occurredAt: row.createdAt.toISOString(), actorRole: row.actorRole, actorName,
    doctorId: row.doctorId,
  };
}

@Injectable()
export class PortalActivityService {
  private readonly repos: Repositories;

  constructor(@Inject(DATABASE_CONNECTION) connection: DatabaseConnection) {
    this.repos = createRepositories(connection.db);
  }

  async list(auth: AuthContext, clinicId: string, input: unknown) {
    const scope = requireClinicActivityScope(auth, clinicId);
    const query = parseDoctorActivityInput(portalActivityQuerySchema, input);
    const [[clinic], doctorRows] = await Promise.all([
      this.repos.clinics.findClinicById(scope.clinicId),
      this.repos.clinical.listDoctors(scope.clinicId),
    ]);
    if (!clinic) throw new AppError('NOT_FOUND', 'Clinic not found.');
    if (query.doctor_id && !doctorRows.some((doctor) => doctor.id === query.doctor_id)) {
      throw new AppError('NOT_FOUND', 'Doctor not found in this clinic.');
    }
    const timezone = clinic.timezone;
    const now = new Date();
    const cutoff = doctorActivityCutoff(now);
    const earliestDate = activityDateInTimezone(cutoff, timezone);
    const todayDate = activityDateInTimezone(now, timezone);
    for (const date of [query.from, query.to]) {
      if (date !== undefined && (date < earliestDate || date > todayDate)) {
        throw new AppError('VALIDATION_ERROR', `Choose dates between ${earliestDate} and ${todayDate}.`);
      }
    }
    if (query.from && query.to && query.from > query.to) {
      throw new AppError('VALIDATION_ERROR', 'From date must be on or before To date.');
    }
    const cursor = this.parseCursor(query, scope.clinicId);
    const rows = await this.repos.portalActivity.listClinic({ clinicId: scope.clinicId }, {
      cutoff,
      ...(query.from ? { from: activityDateStart(query.from, timezone) } : {}),
      toExclusive: activityDateStart(nextActivityDate(query.to ?? todayDate), timezone),
      ...(query.doctor_id ? { doctorId: query.doctor_id } : {}),
      ...(query.actor_role ? { adminOnly: true } : {}),
      order: query.order, limit: PAGE_SIZE + 1,
      ...(cursor ? { cursor } : {}),
    });
    const page = rows.slice(0, PAGE_SIZE);
    const last = page.at(-1);
    const nextCursor = rows.length > PAGE_SIZE && last ? Buffer.from(JSON.stringify({
      id: last.id, createdAt: last.createdAt.toISOString(), clinicId: scope.clinicId,
      from: query.from ?? null, to: query.to ?? null, order: query.order,
      doctorId: query.doctor_id ?? null, adminOnly: Boolean(query.actor_role),
    })).toString('base64url') : null;
    const doctors = doctorRows.map(({ id, name }) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    return { entries: page.map((row) => present(row)), doctors, nextCursor, timezone, earliestDate, todayDate };
  }

  async addManual(auth: AuthContext, clinicId: string, input: unknown) {
    const scope = requireClinicActivityScope(auth, clinicId);
    const { summary } = parseDoctorActivityInput(doctorManualActivitySchema, input);
    const actorName = await this.actorName(scope.actorUserId);
    const [row] = await this.repos.portalActivity.insertAdmin({
      ...scope, action: 'manual_activity_added', source: 'manual', summary,
    });
    if (!row) throw new AppError('INTERNAL_ERROR', 'The activity could not be saved.');
    return present(row, actorName);
  }

  async recordAutomatic(auth: AuthContext, entry: {
    action: string; summary: string; targetType?: string; targetId?: string;
  }): Promise<void> {
    const scope = requireClinicActivityScope(auth);
    await this.repos.portalActivity.insertAdmin({ ...scope, ...entry, source: 'automatic' });
  }

  async recordClientEvent(auth: AuthContext, clinicId: string, input: unknown) {
    const scope = requireClinicActivityScope(auth, clinicId);
    const event = parseDoctorActivityInput(portalActivityEventSchema, input);
    let summary: string;
    let targetType: string | undefined;
    let targetId: string | undefined;
    if (event.event === 'portal_page_viewed') {
      const pages = {
        home: 'Home', 'call-inbox': 'Call inbox', appointments: 'Appointments',
        'patient-history': 'Patient History', 'clinic-setup': 'Clinic setup',
        'knowledge-base': 'Knowledge base', settings: 'Settings', 'activity-log': 'Activity Log',
      };
      summary = `Opened ${pages[event.page]}.`;
    } else if (event.event === 'portal_signed_out') {
      summary = 'Signed out of the clinic administrator portal.';
    } else if (event.event === 'inbox_item_viewed') {
      summary = 'Opened a call inbox record.';
    } else if (event.event === 'patient_history_viewed') {
      const [patient] = await this.repos.patients.findById(scope.clinicId, event.target_id);
      if (!patient) throw new AppError('NOT_FOUND', 'Patient not found.');
      summary = `Viewed patient history for ${patient.name.replace(/\s+/g, ' ').slice(0, 120)}.`;
      targetType = 'patient'; targetId = patient.id;
    } else {
      const [[call], [clinic]] = await Promise.all([
        this.repos.clinicalSetup.findCall(scope.clinicId, event.target_id),
        this.repos.clinics.findClinicById(scope.clinicId),
      ]);
      if (!call) throw new AppError('NOT_FOUND', 'Call not found.');
      if (!clinic) throw new AppError('NOT_FOUND', 'Clinic not found.');
      const callTime = new Intl.DateTimeFormat('en-IN', {
        timeZone: clinic.timezone, day: 'numeric', month: 'short', year: 'numeric',
        hour: 'numeric', minute: '2-digit',
      }).format(call.startedAt ?? call.createdAt);
      summary = `Viewed call details from ${callTime}.`;
      targetType = 'call'; targetId = call.id;
    }
    const actorName = await this.actorName(scope.actorUserId);
    const [row] = await this.repos.portalActivity.insertAdmin({
      ...scope, source: 'automatic', action: event.event, summary,
      ...(targetType ? { targetType } : {}), ...(targetId ? { targetId } : {}),
    });
    if (!row) throw new AppError('INTERNAL_ERROR', 'The activity could not be recorded.');
    return present(row, actorName);
  }

  private async actorName(userId: string) {
    const [user] = await this.repos.users.findUserById(userId);
    return user?.name?.trim() || user?.email?.trim() || 'Clinic admin';
  }

  private parseCursor(query: PortalActivityQuery, clinicId: string) {
    if (!query.cursor) return undefined;
    try {
      const cursor = cursorSchema.parse(JSON.parse(Buffer.from(query.cursor, 'base64url').toString('utf8')));
      if (cursor.clinicId !== clinicId || cursor.from !== (query.from ?? null) ||
        cursor.to !== (query.to ?? null) || cursor.order !== query.order ||
        cursor.doctorId !== (query.doctor_id ?? null) || cursor.adminOnly !== Boolean(query.actor_role)) {
        throw new Error('Changed filters');
      }
      return { id: cursor.id, createdAt: cursor.createdAt };
    } catch {
      throw new AppError('VALIDATION_ERROR', 'The activity page has expired. Apply the filters again.');
    }
  }
}
