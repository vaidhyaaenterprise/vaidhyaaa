import { and, eq, gt, gte, inArray, isNotNull, isNull, lte, notExists, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
  APPOINTMENT_DAY_BEFORE_REMINDER_HOURS,
  APPOINTMENT_DAY_BEFORE_REMINDER_MIN_LEAD_MS,
  APPOINTMENT_DAY_BEFORE_REMINDER_WINDOW_MS,
  APPOINTMENT_REMINDER_HOURS,
  APPOINTMENT_REMINDER_WINDOW_MS,
} from '@vaidya/shared';

import type { Database } from '../client';
import {
  appointmentRequests,
  clinicServices,
  clinics,
  clinicUsers,
  doctors,
  patients,
  users,
  notificationEvents,
  whatsappAnnouncementRecipients,
  whatsappAnnouncements,
  whatsappAppointmentNotificationPolicies,
  whatsappNotificationPreferences,
} from '../schema';

export const APPOINTMENT_NOTIFICATION_EVENT_KEYS = [
  'pending_appointment',
  'confirmed_appointment',
  'cancelled_appointment',
  'missed_appointment_actions',
  'visited_appointment',
  'reschedule_cancel_requests',
] as const;
export const APPOINTMENT_NOTIFICATION_RECIPIENT_ROLES = ['clinic_admin', 'doctor'] as const;

export type AppointmentNotificationEventKey = (typeof APPOINTMENT_NOTIFICATION_EVENT_KEYS)[number];
export type AppointmentNotificationRecipientRole =
  (typeof APPOINTMENT_NOTIFICATION_RECIPIENT_ROLES)[number];
export type AppointmentNotificationMatrix = Record<
  AppointmentNotificationEventKey,
  Record<AppointmentNotificationRecipientRole, boolean>
>;
export type AppointmentNotificationPatch = Partial<{
  [EventKey in AppointmentNotificationEventKey]: Partial<
    Record<AppointmentNotificationRecipientRole, boolean>
  >;
}>;

export const DEFAULT_APPOINTMENT_NOTIFICATION_MATRIX: Readonly<AppointmentNotificationMatrix> = {
  pending_appointment: { clinic_admin: false, doctor: false },
  confirmed_appointment: { clinic_admin: true, doctor: true },
  cancelled_appointment: { clinic_admin: true, doctor: true },
  missed_appointment_actions: { clinic_admin: false, doctor: false },
  visited_appointment: { clinic_admin: false, doctor: false },
  reschedule_cancel_requests: { clinic_admin: true, doctor: true },
};

function defaultAppointmentNotificationMatrix(): AppointmentNotificationMatrix {
  return Object.fromEntries(
    APPOINTMENT_NOTIFICATION_EVENT_KEYS.map((eventKey) => [
      eventKey,
      { ...DEFAULT_APPOINTMENT_NOTIFICATION_MATRIX[eventKey] },
    ]),
  ) as AppointmentNotificationMatrix;
}

export type WhatsAppAnnouncementCategory =
  | 'app_release'
  | 'new_feature'
  | 'policy_change'
  | 'terms_change'
  | 'scheduled_maintenance'
  | 'downtime_notice';
export type WhatsAppAnnouncement = typeof whatsappAnnouncements.$inferSelect;
export type WhatsAppAdminContact = { userId: string; name: string | null; phone: string | null };
export type WhatsAppDailyDigest = {
  clinicId: string;
  clinicName: string;
  clinicTimezone: string;
  reportDate: string;
  bookedCount: number;
  cancelledCount: number;
  visitedCount: number;
  noShowCount: number;
  todayScheduleCount: number;
  pendingCount: number;
  actualRevenue: null;
  admins: WhatsAppAdminContact[];
};

const doctorUsers = alias(users, 'whatsapp_doctor_user');
const startUtc = sql`(${appointmentRequests.appointmentStart} AT TIME ZONE ${clinics.timezone})`;
const appointmentScheduleVersion = sql<string>`coalesce((
  SELECT e.id::text FROM appointment_events e
  WHERE e.clinic_id = ${appointmentRequests.clinicId}
    AND e.appointment_request_id = ${appointmentRequests.id}
    AND e.event_type IN ('appointment.created', 'appointment.created_manual', 'appointment.rescheduled')
  ORDER BY e.created_at DESC, e.id DESC LIMIT 1
), to_char(${appointmentRequests.createdAt} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))`;
const portalNotificationPhone = sql<string | null>`coalesce(
  nullif(btrim(${clinicUsers.notificationPhone}), ''),
  ${users.phone}
)`;
const verifiedAdminNotificationPhone = sql<string | null>`CASE
  WHEN ${users.phoneVerifiedAt} IS NOT NULL THEN nullif(btrim(${users.phone}), '')
END`;
const appointmentStaffPhone = sql<string | null>`CASE
  WHEN ${clinicUsers.role} = 'doctor' THEN
    CASE WHEN ${clinicUsers.notificationPhoneVerifiedAt} IS NOT NULL
      THEN ${clinicUsers.notificationPhone} END
  ELSE ${verifiedAdminNotificationPhone}
END`;

export class WhatsAppNotificationRepository {
  constructor(private readonly db: Database) {}

  private appointmentQuery(db: Database = this.db) {
    return db
      .select({
        clinicId: clinics.id,
        clinicName: clinics.name,
        clinicAddress: sql<string | null>`nullif(concat_ws(', ',
          nullif(btrim(${clinics.addressLine1}), ''),
          nullif(btrim(${clinics.addressLine2}), ''),
          nullif(btrim(${clinics.city}), ''),
          nullif(btrim(${clinics.state}), ''),
          nullif(btrim(${clinics.postalCode}), '')
        ), '')`,
        clinicTimezone: clinics.timezone,
        clinicPhone: clinics.primaryPhone,
        appointmentId: appointmentRequests.id,
        appointmentStart: appointmentRequests.appointmentStart,
        appointmentEnd: appointmentRequests.appointmentEnd,
        appointmentStartUtc: sql`${startUtc}`.mapWith((value: string | Date) => new Date(value)),
        appointmentEndUtc:
          sql`(${appointmentRequests.appointmentEnd} AT TIME ZONE ${clinics.timezone})`.mapWith(
            (value: string | Date) => new Date(value),
          ),
        appointmentUpdatedAt: appointmentRequests.updatedAt,
        appointmentCreatedAt: appointmentRequests.createdAt,
        scheduleVersion: appointmentScheduleVersion,
        status: appointmentRequests.status,
        patientId: appointmentRequests.patientId,
        patientName: appointmentRequests.patientName,
        patientPhone: sql<
          string | null
        >`coalesce(nullif(btrim(${appointmentRequests.patientPhone}), ''), ${patients.phone})`,
        doctorId: doctors.id,
        doctorName: doctors.name,
        doctorUserId: doctors.userId,
        doctorPhone: sql<string | null>`CASE WHEN ${doctorUsers.active} = true THEN (
        SELECT cu.notification_phone
        FROM clinic_users cu WHERE cu.clinic_id = ${clinics.id}
          AND cu.user_id = ${doctorUsers.id} AND cu.doctor_id = ${doctors.id}
          AND cu.role = 'doctor' AND cu.active = true AND cu.deleted_at IS NULL
          AND cu.notification_phone_verified_at IS NOT NULL
        LIMIT 1
      ) ELSE NULL END`,
        clinicServiceId: clinicServices.id,
        serviceName: clinicServices.serviceName,
      })
      .from(appointmentRequests)
      .innerJoin(clinics, eq(clinics.id, appointmentRequests.clinicId))
      .innerJoin(
        doctors,
        and(
          eq(doctors.clinicId, appointmentRequests.clinicId),
          eq(doctors.id, appointmentRequests.doctorId),
        ),
      )
      .innerJoin(
        clinicServices,
        and(
          eq(clinicServices.clinicId, appointmentRequests.clinicId),
          eq(clinicServices.id, appointmentRequests.clinicServiceId),
        ),
      )
      .leftJoin(
        patients,
        and(
          eq(patients.clinicId, appointmentRequests.clinicId),
          eq(patients.id, appointmentRequests.patientId),
        ),
      )
      .leftJoin(doctorUsers, eq(doctorUsers.id, doctors.userId));
  }

  async findAppointment(clinicId: string, appointmentId: string, db: Database = this.db) {
    const [row] = await this.appointmentQuery(db)
      .where(
        and(eq(appointmentRequests.clinicId, clinicId), eq(appointmentRequests.id, appointmentId)),
      )
      .limit(1);
    return row ?? null;
  }

  listReminderCandidates(now: Date) {
    const upcoming = gt(startUtc, sql`${now.toISOString()}::timestamptz`);
    const reminderWindowEnd = new Date(now.getTime() + APPOINTMENT_REMINDER_WINDOW_MS);
    const dayBeforeWindowStart = new Date(
      now.getTime() + APPOINTMENT_DAY_BEFORE_REMINDER_MIN_LEAD_MS,
    );
    const dayBeforeWindowEnd = new Date(now.getTime() + APPOINTMENT_DAY_BEFORE_REMINDER_WINDOW_MS);
    const startsWithinThreeHours = lte(
      startUtc,
      sql`${reminderWindowEnd.toISOString()}::timestamptz`,
    );
    const dayBeforeReminderDue = and(
      gte(startUtc, sql`${dayBeforeWindowStart.toISOString()}::timestamptz`),
      lte(startUtc, sql`${dayBeforeWindowEnd.toISOString()}::timestamptz`),
      sql`${startUtc} > ${appointmentRequests.createdAt} + make_interval(hours => ${APPOINTMENT_DAY_BEFORE_REMINDER_HOURS}::int)`,
    );
    const keyPrefix = sql`concat('appointment.reminder:', ${appointmentRequests.id}, ':', ${appointmentScheduleVersion}, ':')`;
    const reminderHours = sql`CASE WHEN ${startsWithinThreeHours}
      THEN ${String(APPOINTMENT_REMINDER_HOURS)}::text
      ELSE ${String(APPOINTMENT_DAY_BEFORE_REMINDER_HOURS)}::text END`;
    const existingReminder = this.db
      .select({ id: notificationEvents.id })
      .from(notificationEvents)
      .where(
        and(
          eq(notificationEvents.clinicId, appointmentRequests.clinicId),
          or(
            eq(notificationEvents.deduplicationKey, sql`${keyPrefix} || (${reminderHours})`),
            // A legacy one-hour reminder covers the same appointment-day reminder.
            and(
              startsWithinThreeHours,
              inArray(notificationEvents.status, ['sent', 'processing', 'uncertain']),
              eq(notificationEvents.deduplicationKey, sql`${keyPrefix} || '1'`),
            ),
          ),
        ),
      );

    // Appointment wall clocks must be interpreted in their own clinic timezone.
    return this.appointmentQuery()
      .where(
        and(
          eq(clinics.active, true),
          eq(doctors.active, true),
          eq(clinicServices.active, true),
          eq(appointmentRequests.status, 'confirmed'),
          upcoming,
          or(startsWithinThreeHours, dayBeforeReminderDue),
          notExists(existingReminder),
        ),
      )
      .orderBy(startUtc, appointmentRequests.id);
  }

  listMissedAppointmentActionCandidates(now: Date) {
    // A missed action is an appointment that is still awaiting confirmation
    // after its clinic-local appointment date has passed. It is intentionally
    // distinct from a confirmed appointment that later becomes a no-show.
    return this.appointmentQuery()
      .where(
        and(
          eq(clinics.active, true),
          eq(appointmentRequests.status, 'pending_confirmation'),
          sql`${appointmentRequests.appointmentStart}::date < (${now.toISOString()}::timestamptz AT TIME ZONE ${clinics.timezone})::date`,
        ),
      )
      .orderBy(appointmentRequests.appointmentStart, appointmentRequests.id);
  }

  listActiveClinicAdmins(clinicId: string, db: Database = this.db) {
    return db
      .select({ userId: users.id, name: users.name, phone: verifiedAdminNotificationPhone })
      .from(clinicUsers)
      .innerJoin(users, eq(users.id, clinicUsers.userId))
      .where(
        and(
          eq(clinicUsers.clinicId, clinicId),
          eq(clinicUsers.role, 'clinic_admin'),
          eq(clinicUsers.active, true),
          isNull(clinicUsers.deletedAt),
          eq(users.active, true),
          isNotNull(verifiedAdminNotificationPhone),
        ),
      );
  }

  listAppointmentStaffRecipients(
    clinicId: string,
    doctorUserId: string | null,
    db: Database = this.db,
  ) {
    return db
      .select({
        userId: users.id,
        role: clinicUsers.role,
        phone: appointmentStaffPhone,
      })
      .from(clinicUsers)
      .innerJoin(users, eq(users.id, clinicUsers.userId))
      .where(
        and(
          eq(clinicUsers.clinicId, clinicId),
          inArray(clinicUsers.role, [...APPOINTMENT_NOTIFICATION_RECIPIENT_ROLES]),
          eq(clinicUsers.active, true),
          isNull(clinicUsers.deletedAt),
          eq(users.active, true),
          isNotNull(appointmentStaffPhone),
          doctorUserId
            ? or(
                eq(clinicUsers.role, 'clinic_admin'),
                and(eq(clinicUsers.role, 'doctor'), eq(clinicUsers.userId, doctorUserId)),
              )
            : eq(clinicUsers.role, 'clinic_admin'),
        ),
      );
  }

  async getAppointmentNotificationPolicies(
    clinicId: string,
    db: Database = this.db,
  ): Promise<AppointmentNotificationMatrix> {
    const rows = await db
      .select({
        eventKey: whatsappAppointmentNotificationPolicies.eventKey,
        recipientRole: whatsappAppointmentNotificationPolicies.recipientRole,
        enabled: whatsappAppointmentNotificationPolicies.enabled,
      })
      .from(whatsappAppointmentNotificationPolicies)
      .where(eq(whatsappAppointmentNotificationPolicies.clinicId, clinicId));
    const matrix = defaultAppointmentNotificationMatrix();
    for (const row of rows) matrix[row.eventKey][row.recipientRole] = row.enabled;
    return matrix;
  }

  async setAppointmentNotificationPolicies(
    clinicId: string,
    updatedByUserId: string,
    patch: AppointmentNotificationPatch,
  ): Promise<AppointmentNotificationMatrix> {
    const values = APPOINTMENT_NOTIFICATION_EVENT_KEYS.flatMap((eventKey) =>
      APPOINTMENT_NOTIFICATION_RECIPIENT_ROLES.flatMap((recipientRole) => {
        const enabled = patch[eventKey]?.[recipientRole];
        return typeof enabled === 'boolean'
          ? [{ clinicId, recipientRole, eventKey, enabled, updatedByUserId }]
          : [];
      }),
    );
    if (values.length) {
      await this.db
        .insert(whatsappAppointmentNotificationPolicies)
        .values(values)
        .onConflictDoUpdate({
          target: [
            whatsappAppointmentNotificationPolicies.clinicId,
            whatsappAppointmentNotificationPolicies.recipientRole,
            whatsappAppointmentNotificationPolicies.eventKey,
          ],
          set: {
            enabled: sql`excluded.enabled`,
            updatedByUserId,
            updatedAt: new Date(),
          },
        });
    }
    return this.getAppointmentNotificationPolicies(clinicId);
  }

  async findActivePortalUser(clinicId: string, userId: string) {
    const [row] = await this.db
      .select({
        userId: users.id,
        name: users.name,
        phone: portalNotificationPhone,
        role: clinicUsers.role,
      })
      .from(clinicUsers)
      .innerJoin(users, eq(users.id, clinicUsers.userId))
      .where(
        and(
          eq(clinicUsers.clinicId, clinicId),
          eq(clinicUsers.userId, userId),
          eq(clinicUsers.active, true),
          isNull(clinicUsers.deletedAt),
          eq(users.active, true),
          inArray(clinicUsers.role, ['clinic_admin', 'doctor']),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async findAnnouncement(announcementId: string) {
    const [row] = await this.db
      .select()
      .from(whatsappAnnouncements)
      .where(eq(whatsappAnnouncements.id, announcementId))
      .limit(1);
    return row ?? null;
  }

  cancelPendingAppointmentReminders(
    clinicId: string,
    appointmentId: string,
    db: Database = this.db,
  ) {
    return db
      .update(notificationEvents)
      .set({
        status: 'cancelled',
        updatedAt: new Date(),
        lastError: 'Appointment changed; this reminder is no longer current.',
      })
      .where(
        and(
          eq(notificationEvents.clinicId, clinicId),
          eq(notificationEvents.channel, 'whatsapp'),
          eq(notificationEvents.eventType, 'appointment.reminder'),
          inArray(notificationEvents.status, ['pending', 'failed']),
          sql`${notificationEvents.payloadJson}->>'appointment_id' = ${appointmentId}`,
        ),
      )
      .returning({ id: notificationEvents.id });
  }

  async listDailyDigestCandidates(reportDate: string): Promise<WhatsAppDailyDigest[]> {
    // The requested digest is an IST calendar report. There is no payments ledger:
    // consultation prices must never be presented as money actually collected.
    const rows = await this.db.execute<WhatsAppDailyDigest>(sql`
      SELECT c.id AS "clinicId", c.name AS "clinicName", c.timezone AS "clinicTimezone",
        ${reportDate}::text AS "reportDate",
        (SELECT count(*)::integer FROM appointment_requests a WHERE a.clinic_id = c.id
          AND (a.created_at AT TIME ZONE 'Asia/Kolkata')::date = ${reportDate}::date) AS "bookedCount",
        (SELECT count(*)::integer FROM appointment_events e WHERE e.clinic_id = c.id
          AND e.event_type = 'appointment.cancelled'
          AND (e.created_at AT TIME ZONE 'Asia/Kolkata')::date = ${reportDate}::date) AS "cancelledCount",
        (SELECT count(*)::integer FROM appointment_requests a WHERE a.clinic_id = c.id
          AND a.status = 'visited' AND a.appointment_start::date = ${reportDate}::date) AS "visitedCount",
        (SELECT count(*)::integer FROM appointment_requests a WHERE a.clinic_id = c.id
          AND a.status = 'no_show' AND a.appointment_start::date = ${reportDate}::date) AS "noShowCount",
        (SELECT count(*)::integer FROM appointment_requests a WHERE a.clinic_id = c.id
          AND a.status IN ('confirmed', 'pending_confirmation')
          AND a.appointment_start::date = ${reportDate}::date + 1) AS "todayScheduleCount",
        (SELECT count(*)::integer FROM appointment_requests a WHERE a.clinic_id = c.id
          AND a.status = 'pending_confirmation') AS "pendingCount",
        NULL AS "actualRevenue",
        coalesce((SELECT jsonb_agg(jsonb_build_object(
          'userId', u.id,
          'name', u.name,
          'phone', btrim(u.phone)
        ))
          FROM clinic_users cu JOIN users u ON u.id = cu.user_id
          WHERE cu.clinic_id = c.id AND cu.role = 'clinic_admin' AND cu.active = true
            AND cu.deleted_at IS NULL AND u.active = true
            AND u.phone_verified_at IS NOT NULL AND nullif(btrim(u.phone), '') IS NOT NULL), '[]'::jsonb) AS admins
      FROM clinics c WHERE c.active = true ORDER BY c.id
    `);
    return [...rows];
  }

  async getUserPreferences(clinicId: string, userId: string) {
    const [row] = await this.db
      .select({
        majorUpdatesOptIn: sql<boolean>`coalesce(${whatsappNotificationPreferences.majorUpdatesOptIn}, false)`,
      })
      .from(clinicUsers)
      .innerJoin(users, eq(users.id, clinicUsers.userId))
      .leftJoin(
        whatsappNotificationPreferences,
        and(
          eq(whatsappNotificationPreferences.clinicId, clinicUsers.clinicId),
          eq(whatsappNotificationPreferences.recipientType, 'user'),
          eq(whatsappNotificationPreferences.recipientId, clinicUsers.userId),
        ),
      )
      .where(
        and(
          eq(clinicUsers.clinicId, clinicId),
          eq(clinicUsers.userId, userId),
          inArray(clinicUsers.role, ['clinic_admin', 'doctor']),
          eq(clinicUsers.active, true),
          isNull(clinicUsers.deletedAt),
          eq(users.active, true),
        ),
      )
      .limit(1);
    return row ?? null;
  }

  async setUserMajorUpdatesOptIn(clinicId: string, userId: string, majorUpdatesOptIn: boolean) {
    if (!(await this.getUserPreferences(clinicId, userId))) return null;
    const [row] = await this.db
      .insert(whatsappNotificationPreferences)
      .values({
        clinicId,
        recipientType: 'user',
        recipientId: userId,
        majorUpdatesOptIn,
      })
      .onConflictDoUpdate({
        target: [
          whatsappNotificationPreferences.clinicId,
          whatsappNotificationPreferences.recipientType,
          whatsappNotificationPreferences.recipientId,
        ],
        set: { majorUpdatesOptIn, updatedAt: new Date() },
      })
      .returning();
    return row ?? null;
  }

  async getPatientPreferences(clinicId: string, patientId: string) {
    const [row] = await this.db
      .select({
        majorUpdatesOptIn: sql<boolean>`coalesce(${whatsappNotificationPreferences.majorUpdatesOptIn}, false)`,
      })
      .from(patients)
      .leftJoin(
        whatsappNotificationPreferences,
        and(
          eq(whatsappNotificationPreferences.clinicId, patients.clinicId),
          eq(whatsappNotificationPreferences.recipientType, 'patient'),
          eq(whatsappNotificationPreferences.recipientId, patients.id),
        ),
      )
      .where(and(eq(patients.clinicId, clinicId), eq(patients.id, patientId)))
      .limit(1);
    return row ?? null;
  }

  async setPatientMajorUpdatesOptIn(
    clinicId: string,
    patientId: string,
    majorUpdatesOptIn: boolean,
  ) {
    if (!(await this.getPatientPreferences(clinicId, patientId))) return null;
    const [row] = await this.db
      .insert(whatsappNotificationPreferences)
      .values({
        clinicId,
        recipientType: 'patient',
        recipientId: patientId,
        majorUpdatesOptIn,
      })
      .onConflictDoUpdate({
        target: [
          whatsappNotificationPreferences.clinicId,
          whatsappNotificationPreferences.recipientType,
          whatsappNotificationPreferences.recipientId,
        ],
        set: { majorUpdatesOptIn, updatedAt: new Date() },
      })
      .returning();
    return row ?? null;
  }

  async createAnnouncement(input: {
    category: WhatsAppAnnouncementCategory;
    title: string;
    message: string;
    createdByUserId: string;
    clinicId?: string;
  }) {
    return this.db.transaction(async (transaction) => {
      const [row] = await transaction.insert(whatsappAnnouncements).values(input).returning();
      if (!row) throw new Error('Announcement was not saved');
      // Snapshot membership, phone and opt-in atomically with publication. Only
      // active portal users are a broadcast audience; patient consent is separate.
      await transaction.execute(sql`
        INSERT INTO whatsapp_announcement_recipients
          (announcement_id, clinic_id, recipient_type, recipient_id, role, name, phone)
        SELECT ${row.id}::uuid, cu.clinic_id, 'user', u.id, cu.role, u.name,
          coalesce(nullif(btrim(cu.notification_phone), ''), u.phone)
        FROM whatsapp_notification_preferences p
        JOIN clinic_users cu ON cu.clinic_id = p.clinic_id AND cu.user_id = p.recipient_id
        JOIN users u ON u.id = cu.user_id JOIN clinics c ON c.id = cu.clinic_id
        WHERE p.recipient_type = 'user' AND p.major_updates_opt_in = true
          AND cu.active = true AND cu.deleted_at IS NULL AND u.active = true AND c.active = true
          AND cu.role IN ('clinic_admin', 'doctor')
          AND coalesce(nullif(btrim(cu.notification_phone), ''), nullif(btrim(u.phone), ''))
            IS NOT NULL
          ${input.clinicId ? sql`AND cu.clinic_id = ${input.clinicId}::uuid` : sql``}
        ON CONFLICT (announcement_id, clinic_id, recipient_type, recipient_id) DO NOTHING
      `);
      return row;
    });
  }

  listAnnouncements(limit = 30) {
    return this.db
      .select()
      .from(whatsappAnnouncements)
      .orderBy(sql`${whatsappAnnouncements.createdAt} DESC`, whatsappAnnouncements.id)
      .limit(Math.min(Math.max(limit, 1), 100));
  }

  listPendingAnnouncements(limit = 10) {
    return this.db
      .select()
      .from(whatsappAnnouncements)
      .where(eq(whatsappAnnouncements.status, 'published'))
      .orderBy(whatsappAnnouncements.createdAt, whatsappAnnouncements.id)
      .limit(Math.min(Math.max(limit, 1), 100));
  }

  listOptedInAnnouncementRecipients(announcementId: string, limit = 100) {
    // Revalidate consent and account state before enqueue, including revocations
    // after publication. A queued send is separately rechecked by the worker.
    return this.db
      .select({
        id: whatsappAnnouncementRecipients.id,
        announcementId: whatsappAnnouncementRecipients.announcementId,
        clinicId: whatsappAnnouncementRecipients.clinicId,
        clinicName: clinics.name,
        recipientType: whatsappAnnouncementRecipients.recipientType,
        recipientId: whatsappAnnouncementRecipients.recipientId,
        userId: users.id,
        patientId: sql<null>`NULL`,
        name: users.name,
        phone: portalNotificationPhone,
        role: whatsappAnnouncementRecipients.role,
        notificationEventId: whatsappAnnouncementRecipients.notificationEventId,
      })
      .from(whatsappAnnouncementRecipients)
      .innerJoin(clinics, eq(clinics.id, whatsappAnnouncementRecipients.clinicId))
      .innerJoin(users, eq(users.id, whatsappAnnouncementRecipients.recipientId))
      .innerJoin(
        clinicUsers,
        and(
          eq(clinicUsers.clinicId, whatsappAnnouncementRecipients.clinicId),
          eq(clinicUsers.userId, users.id),
        ),
      )
      .innerJoin(
        whatsappNotificationPreferences,
        and(
          eq(whatsappNotificationPreferences.clinicId, whatsappAnnouncementRecipients.clinicId),
          eq(whatsappNotificationPreferences.recipientType, 'user'),
          eq(whatsappNotificationPreferences.recipientId, users.id),
        ),
      )
      .where(
        and(
          eq(whatsappAnnouncementRecipients.announcementId, announcementId),
          eq(whatsappAnnouncementRecipients.recipientType, 'user'),
          isNull(whatsappAnnouncementRecipients.notificationEventId),
          eq(whatsappNotificationPreferences.majorUpdatesOptIn, true),
          eq(clinicUsers.active, true),
          inArray(clinicUsers.role, ['clinic_admin', 'doctor']),
          isNull(clinicUsers.deletedAt),
          eq(users.active, true),
          eq(clinics.active, true),
          sql`nullif(btrim(${portalNotificationPhone}), '') IS NOT NULL`,
        ),
      )
      .orderBy(whatsappAnnouncementRecipients.id)
      .limit(Math.min(Math.max(limit, 1), 1000));
  }

  async linkAnnouncementRecipient(recipientId: string, notificationEventId: string) {
    const [row] = await this.db
      .update(whatsappAnnouncementRecipients)
      .set({ notificationEventId })
      .where(
        and(
          eq(whatsappAnnouncementRecipients.id, recipientId),
          isNull(whatsappAnnouncementRecipients.notificationEventId),
        ),
      )
      .returning();
    return row ?? null;
  }

  async markAnnouncementCompleted(announcementId: string) {
    const [row] = await this.db
      .update(whatsappAnnouncements)
      .set({ status: 'completed', completedAt: new Date() })
      .where(
        and(
          eq(whatsappAnnouncements.id, announcementId),
          sql`NOT EXISTS (
        SELECT 1 FROM whatsapp_announcement_recipients r
        JOIN whatsapp_notification_preferences p ON p.clinic_id = r.clinic_id
          AND p.recipient_type = r.recipient_type AND p.recipient_id = r.recipient_id
        JOIN clinic_users cu ON cu.clinic_id = r.clinic_id AND cu.user_id = r.recipient_id
        JOIN users u ON u.id = cu.user_id JOIN clinics c ON c.id = cu.clinic_id
        WHERE r.announcement_id = ${announcementId}::uuid AND r.notification_event_id IS NULL
          AND p.major_updates_opt_in = true AND cu.active = true AND cu.deleted_at IS NULL
          AND cu.role IN ('clinic_admin', 'doctor') AND u.active = true AND c.active = true
          AND coalesce(nullif(btrim(cu.notification_phone), ''), nullif(btrim(u.phone), ''))
            IS NOT NULL
      )`,
        ),
      )
      .returning();
    return row ?? null;
  }
}

export type WhatsAppAppointment = NonNullable<
  Awaited<ReturnType<WhatsAppNotificationRepository['findAppointment']>>
>;
