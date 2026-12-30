import { Inject, Injectable } from '@nestjs/common';
import { createRepositories, type DatabaseConnection, type Repositories } from '@vaidya/db';
import { AppError, PORTAL_ACTIVITY_RETENTION_DAYS, type AuthContext } from '@vaidya/shared';
import { z } from 'zod';
import { DATABASE_CONNECTION } from '../database/database.module';
import {
  doctorActivityEventSchema, doctorActivityQuerySchema,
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
    const [[clinic], [subscription]] = await Promise.all([
      this.repos.clinics.findClinicById(scope.clinicId),
      this.repos.platform.findClinicSubscription(scope.clinicId),
    ]);
    if (!clinic) throw new AppError('NOT_FOUND', 'Clinic not found.');
    const timezone = clinic.timezone;
    const now = new Date();
    const visibleDays = subscription?.activityLogVisibleDays ?? PORTAL_ACTIVITY_RETENTION_DAYS;
    const cutoff = doctorActivityCutoff(now, visibleDays);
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
    const nextCursor =
      rows.length > PAGE_SIZE && last
        ? Buffer.from(
            JSON.stringify({
              id: last.id,
              createdAt: last.createdAt.toISOString(),
              from: query.from ?? null,
              to: query.to ?? null,
              order: query.order,
            }),
          ).toString('base64url')
        : null;
    return {
      entries: page.map(present),
      nextCursor,
      timezone,
      earliestDate,
      todayDate,
      visibleDays,
    };
  }

  async recordAutomatic(auth: AuthContext, entry: {
    action: string; summary: string; targetType?: string; targetId?: string;
  }): Promise<void> {
    const scope = requireDoctorActivityScope(auth);
    await this.repos.doctorActivity.insert({ ...scope, ...entry, source: 'automatic' });
  }

  async recordClientEvent(auth: AuthContext, clinicId: string, input: unknown) {
    requireDoctorActivityScope(auth, clinicId);
    parseDoctorActivityInput(doctorActivityEventSchema, input);
    return { ignored: true };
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
