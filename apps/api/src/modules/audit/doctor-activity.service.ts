import { Inject, Injectable } from '@nestjs/common';
import { createRepositories, type DatabaseConnection, type Repositories } from '@vaidya/db';
import { AppError, type AuthContext } from '@vaidya/shared';
import { z } from 'zod';
import { DATABASE_CONNECTION } from '../database/database.module';
import {
  doctorActivityEventSchema, doctorActivityQuerySchema, doctorManualActivitySchema,
  parseDoctorActivityInput, type DoctorActivityQuery,
} from './doctor-activity.schemas';
import {
  activityDateInTimezone, activityDateStart, doctorActivityCutoff, nextActivityDate,
} from './doctor-activity.time';

const PAGE_SIZE = 30;
const cursorSchema = z.object({
  id: z.string().uuid(), createdAt: z.string().datetime(),
  from: z.string().nullable(), to: z.string().nullable(), order: z.enum(['asc', 'desc']),
}).strict();

type ActivityRow = {
  id: string; action: string; summary: string; source: 'automatic' | 'manual'; createdAt: Date;
};

export function requireDoctorActivityScope(auth: AuthContext, clinicId?: string) {
  if (auth.clinicRole !== 'doctor' || !auth.clinicId || !auth.doctorId || !auth.userId ||
    (clinicId !== undefined && auth.clinicId !== clinicId)) {
    throw new AppError('FORBIDDEN', 'A doctor profile for this clinic is required.');
  }
  return { clinicId: auth.clinicId, doctorId: auth.doctorId, actorUserId: auth.userId };
}

function present(row: ActivityRow) {
  return { id: row.id, action: row.action, summary: row.summary, source: row.source, occurredAt: row.createdAt.toISOString() };
}

@Injectable()
export class DoctorActivityService {
  private readonly repos: Repositories;

  constructor(@Inject(DATABASE_CONNECTION) connection: DatabaseConnection) {
    this.repos = createRepositories(connection.db);
  }

  async list(auth: AuthContext, clinicId: string, input: unknown) {
    const scope = requireDoctorActivityScope(auth, clinicId);
    const query = parseDoctorActivityInput(doctorActivityQuerySchema, input);
    const [clinic] = await this.repos.clinics.findClinicById(scope.clinicId);
    if (!clinic) throw new AppError('NOT_FOUND', 'Clinic not found.');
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
    const cursor = this.parseCursor(query);
    const rows = await this.repos.doctorActivity.list(scope, {
      cutoff,
      ...(query.from ? { from: activityDateStart(query.from, timezone) } : {}),
      toExclusive: activityDateStart(nextActivityDate(query.to ?? todayDate), timezone),
      order: query.order,
      limit: PAGE_SIZE + 1,
      ...(cursor ? { cursor } : {}),
    });
    const page = rows.slice(0, PAGE_SIZE);
    const last = page.at(-1);
    const nextCursor = rows.length > PAGE_SIZE && last
      ? Buffer.from(JSON.stringify({
        id: last.id, createdAt: last.createdAt.toISOString(),
        from: query.from ?? null, to: query.to ?? null, order: query.order,
      })).toString('base64url') : null;
    return { entries: page.map(present), nextCursor, timezone, earliestDate, todayDate };
  }

  async addManual(auth: AuthContext, clinicId: string, input: unknown) {
    const scope = requireDoctorActivityScope(auth, clinicId);
    const { summary } = parseDoctorActivityInput(doctorManualActivitySchema, input);
    const [row] = await this.repos.doctorActivity.insert({
      ...scope, source: 'manual', action: 'manual_activity_added', summary,
    });
    if (!row) throw new AppError('INTERNAL_ERROR', 'The activity could not be saved.');
    return present(row);
  }

  async recordAutomatic(auth: AuthContext, entry: {
    action: string; summary: string; targetType?: string; targetId?: string;
  }): Promise<void> {
    const scope = requireDoctorActivityScope(auth);
    await this.repos.doctorActivity.insert({ ...scope, ...entry, source: 'automatic' });
  }

  async recordClientEvent(auth: AuthContext, clinicId: string, input: unknown) {
    const scope = requireDoctorActivityScope(auth, clinicId);
    const event = parseDoctorActivityInput(doctorActivityEventSchema, input);
    let summary: string;
    let targetType: string | undefined;
    let targetId: string | undefined;
    if (event.event === 'portal_page_viewed') {
      const pages = { today: 'Today', activity: 'Activity Log', analytics: 'Analytics', history: 'Patient History', settings: 'Settings' };
      summary = `Opened ${pages[event.page]}.`;
    } else if (event.event === 'portal_signed_out') {
      summary = 'Signed out of the doctor portal.';
    } else if (event.event === 'patient_history_viewed') {
      const [patient] = await this.repos.patients.findById(scope.clinicId, event.target_id);
      if (!patient) throw new AppError('NOT_FOUND', 'Patient not found.');
      summary = `Viewed patient history for ${patient.name.replace(/\s+/g, ' ').slice(0, 120)}.`;
      targetType = 'patient'; targetId = patient.id;
    } else {
      const [appointment] = await this.repos.appointmentLifecycle.findAppointmentById(scope.clinicId, event.target_id);
      if (!appointment || appointment.doctorId !== scope.doctorId) {
        throw new AppError('NOT_FOUND', 'Appointment not found.');
      }
      const summaries = {
        appointment_viewed: 'Viewed appointment details.',
        consultation_started: 'Started a consultation.',
        consultation_skipped: 'Skipped a consultation in the queue.',
        consultation_draft_saved: 'Kept consultation notes as a draft in this tab.',
      };
      const patientName = appointment.patientName.replace(/\s+/g, ' ').slice(0, 120);
      const localStart = appointment.appointmentStart.replace('T', ' ');
      const context = `${patientName} (${localStart.slice(0, 10)} at ${localStart.slice(11, 16)})`;
      summary = `${summaries[event.event]} Patient: ${context}.`;
      targetType = 'appointment'; targetId = appointment.id;
    }
    const [row] = await this.repos.doctorActivity.insert({
      ...scope, source: 'automatic', action: event.event, summary,
      ...(targetType ? { targetType } : {}), ...(targetId ? { targetId } : {}),
    });
    if (!row) throw new AppError('INTERNAL_ERROR', 'The activity could not be recorded.');
    return present(row);
  }

  private parseCursor(query: DoctorActivityQuery) {
    if (!query.cursor) return undefined;
    try {
      const cursor = cursorSchema.parse(JSON.parse(Buffer.from(query.cursor, 'base64url').toString('utf8')));
      if (cursor.from !== (query.from ?? null) || cursor.to !== (query.to ?? null) || cursor.order !== query.order) throw new Error('Changed filters');
      return { id: cursor.id, createdAt: cursor.createdAt };
    } catch {
      throw new AppError('VALIDATION_ERROR', 'The activity page has expired. Apply the filters again.');
    }
  }
}
