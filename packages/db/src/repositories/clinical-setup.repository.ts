import { and, desc, eq, gte, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';

import type { Database } from '../client';
import {
  appointmentRequests,
  backgroundJobs,
  clinicHolidayDoctors,
  clinicHolidays,
  clinicHours,
  clinicServices,
  clinicUsers,
  clinics,
  doctorBlockedSlots,
  doctorSchedules,
  doctorServiceBookingRules,
  doctorServices,
  doctors,
  notificationEvents,
  patientVisits,
  patients,
} from '../schema';
import { calls } from '../schema/tables/appointments';
import { callbackRequests } from '../schema/tables/extended';
import { ACTIVE_APPOINTMENT_STATUSES } from '../services/slot-capacity';

export class ClinicalSetupRepository {
  constructor(private readonly db: Database) {}

  searchPatientsForHistory(
    clinicId: string,
    input: {
      phone?: string;
      name?: string;
      age?: number;
      date?: string;
      doctorId?: string;
      limit: number;
    },
  ) {
    const filters = [eq(patients.clinicId, clinicId)];

    if (input.phone) {
      filters.push(
        sql`(
          regexp_replace(coalesce(${patients.phone}, ''), '[^0-9]', '', 'g') = ${input.phone}
          OR regexp_replace(coalesce(${patients.phone}, ''), '[^0-9]', '', 'g') LIKE ${`%${input.phone}`}
        )`,
      );
    }

    if (input.name) {
      filters.push(sql`lower(coalesce(${patients.name}, '')) like ${`%${input.name}%`}`);
    }

    if (input.age !== undefined) {
      filters.push(sql`(
        ${patients.ageYears} = ${input.age}
        OR (
          ${patients.ageYears} IS NULL
          AND ${patients.dateOfBirth} IS NOT NULL
          AND extract(year from age(current_date, ${patients.dateOfBirth}))::int = ${input.age}
        )
      )`);
    }

    if (input.date || input.doctorId) {
      const appointmentMatch = sql`EXISTS (
        SELECT 1 FROM appointment_requests AS history_appointment
        WHERE history_appointment.clinic_id = ${patients.clinicId}
          AND (
            history_appointment.patient_id = ${patients.id}
            OR EXISTS (
              SELECT 1 FROM patient_visits AS history_visit
              WHERE history_visit.clinic_id = ${patients.clinicId}
                AND history_visit.patient_id = ${patients.id}
                AND history_visit.appointment_request_id = history_appointment.id
            )
          )
          ${input.doctorId ? sql`AND history_appointment.doctor_id = ${input.doctorId}` : sql``}
          ${
            input.date
              ? sql`AND history_appointment.appointment_start >= ${input.date}::date
            AND history_appointment.appointment_start < ${input.date}::date + interval '1 day'`
              : sql``
          }
      )`;
      // The date filter is for appointments. A visit without an appointment can
      // establish a doctor's access for the name, age and phone searches.
      filters.push(
        input.date
          ? appointmentMatch
          : sql`(${appointmentMatch} OR EXISTS (
        SELECT 1 FROM patient_visits AS history_visit
        WHERE history_visit.clinic_id = ${patients.clinicId}
          AND history_visit.patient_id = ${patients.id}
          AND history_visit.doctor_id = ${input.doctorId}
      ))`,
      );
    }

    const query = this.db
      .select({
        id: patients.id,
        name: patients.name,
        phone: patients.phone,
        gender: patients.gender,
        dateOfBirth: patients.dateOfBirth,
        ageYears: sql<number | null>`
          case
            when ${patients.ageYears} is not null then ${patients.ageYears}
            when ${patients.dateOfBirth} is null then null
            else extract(year from age(current_date, ${patients.dateOfBirth}))::int
          end
        `,
      })
      .from(patients)
      .where(and(...filters))
      .orderBy(desc(patients.updatedAt));
    // A day's appointment list must not silently drop patients after the usual
    // broad name/phone search limit. EXISTS also avoids duplicate patient rows.
    return input.date ? query : query.limit(input.limit);
  }

  listVisitsForPatientHistory(clinicId: string, patientIds: string[], doctorId?: string) {
    if (patientIds.length === 0) {
      return Promise.resolve([]);
    }

    return this.db
      .select({
        id: patientVisits.id,
        patientId: patientVisits.patientId,
        appointmentRequestId: patientVisits.appointmentRequestId,
        appointmentStatus: appointmentRequests.status,
        doctorId: patientVisits.doctorId,
        doctorName: doctors.name,
        clinicServiceId: patientVisits.clinicServiceId,
        clinicServiceName: clinicServices.serviceName,
        reasonForVisit: patientVisits.reasonForVisit,
        examinationNotes: patientVisits.examinationNotes,
        diagnosis: patientVisits.diagnosis,
        advice: patientVisits.advice,
        visitedAt: patientVisits.visitedAt,
        visitedAtLocal: sql<string>`(${patientVisits.visitedAt} AT TIME ZONE ${clinics.timezone})`,
      })
      .from(patientVisits)
      .innerJoin(clinics, eq(clinics.id, patientVisits.clinicId))
      .leftJoin(
        appointmentRequests,
        and(
          eq(appointmentRequests.clinicId, patientVisits.clinicId),
          eq(appointmentRequests.id, patientVisits.appointmentRequestId),
        ),
      )
      .innerJoin(
        doctors,
        and(eq(doctors.clinicId, patientVisits.clinicId), eq(doctors.id, patientVisits.doctorId)),
      )
      .innerJoin(
        clinicServices,
        and(
          eq(clinicServices.clinicId, patientVisits.clinicId),
          eq(clinicServices.id, patientVisits.clinicServiceId),
        ),
      )
      .where(
        and(
          eq(patientVisits.clinicId, clinicId),
          inArray(patientVisits.patientId, patientIds),
          doctorId ? eq(patientVisits.doctorId, doctorId) : undefined,
        ),
      )
      .orderBy(desc(patientVisits.visitedAt), desc(patientVisits.createdAt), desc(patientVisits.id));
  }

  listAppointmentsForPatientHistory(clinicId: string, patientIds: string[], doctorId?: string) {
    if (patientIds.length === 0) {
      return Promise.resolve([]);
    }

    return this.db
      .select({
        id: appointmentRequests.id,
        patientId: appointmentRequests.patientId,
        doctorId: appointmentRequests.doctorId,
        doctorName: doctors.name,
        clinicServiceId: appointmentRequests.clinicServiceId,
        clinicServiceName: clinicServices.serviceName,
        appointmentStart: appointmentRequests.appointmentStart,
        appointmentStartInstant:
          sql`(${appointmentRequests.appointmentStart} AT TIME ZONE ${clinics.timezone})`.mapWith(
            patientVisits.visitedAt,
          ),
        appointmentEnd: appointmentRequests.appointmentEnd,
        reasonForVisit: appointmentRequests.reasonForVisit,
        status: appointmentRequests.status,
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
      .where(
        and(
          eq(appointmentRequests.clinicId, clinicId),
          inArray(appointmentRequests.patientId, patientIds),
          doctorId ? eq(appointmentRequests.doctorId, doctorId) : undefined,
        ),
      )
      .orderBy(desc(appointmentRequests.appointmentStart));
  }

  listClinicHours(clinicId: string) {
    return this.db
      .select()
      .from(clinicHours)
      .where(eq(clinicHours.clinicId, clinicId))
      .orderBy(clinicHours.dayOfWeek, clinicHours.startTime);
  }

  async replaceClinicHours(
    clinicId: string,
    windows: Array<{
      dayOfWeek: number;
      startTime: string;
      endTime: string;
      active: boolean;
    }>,
  ) {
    return this.db.transaction(async (transaction) => {
      await transaction
        .update(clinicHours)
        .set({ active: false, updatedAt: new Date() })
        .where(eq(clinicHours.clinicId, clinicId));

      if (windows.length === 0) {
        return [];
      }

      return transaction
        .insert(clinicHours)
        .values(
          windows.map((window) => ({
            clinicId,
            dayOfWeek: window.dayOfWeek,
            startTime: window.startTime,
            endTime: window.endTime,
            active: window.active,
          })),
        )
        .returning();
    });
  }

  listHolidays(clinicId: string) {
    return this.db
      .select()
      .from(clinicHolidays)
      .where(eq(clinicHolidays.clinicId, clinicId))
      .orderBy(desc(clinicHolidays.holidayDate));
  }

  findHoliday(clinicId: string, holidayId: string) {
    return this.db
      .select()
      .from(clinicHolidays)
      .where(and(eq(clinicHolidays.clinicId, clinicId), eq(clinicHolidays.id, holidayId)))
      .limit(1);
  }

  listHolidayDoctorMappings(clinicId: string) {
    return this.db
      .select({
        holidayId: clinicHolidayDoctors.holidayId,
        doctorId: clinicHolidayDoctors.doctorId,
      })
      .from(clinicHolidayDoctors)
      .where(eq(clinicHolidayDoctors.clinicId, clinicId));
  }

  listHolidayDoctors(clinicId: string, holidayId: string) {
    return this.db
      .select({ doctorId: clinicHolidayDoctors.doctorId })
      .from(clinicHolidayDoctors)
      .where(
        and(
          eq(clinicHolidayDoctors.clinicId, clinicId),
          eq(clinicHolidayDoctors.holidayId, holidayId),
        ),
      );
  }

  insertHoliday(values: typeof clinicHolidays.$inferInsert) {
    return this.db.insert(clinicHolidays).values(values).returning();
  }

  patchHoliday(
    clinicId: string,
    holidayId: string,
    values: Partial<typeof clinicHolidays.$inferInsert>,
  ) {
    return this.db
      .update(clinicHolidays)
      .set({ ...values, updatedAt: new Date() })
      .where(and(eq(clinicHolidays.clinicId, clinicId), eq(clinicHolidays.id, holidayId)))
      .returning();
  }

  async replaceHolidayDoctors(clinicId: string, holidayId: string, doctorIds: string[]) {
    return this.db.transaction(async (transaction) => {
      await transaction
        .delete(clinicHolidayDoctors)
        .where(
          and(
            eq(clinicHolidayDoctors.clinicId, clinicId),
            eq(clinicHolidayDoctors.holidayId, holidayId),
          ),
        );

      if (doctorIds.length === 0) {
        return [];
      }

      return transaction
        .insert(clinicHolidayDoctors)
        .values(
          doctorIds.map((doctorId) => ({
            clinicId,
            holidayId,
            doctorId,
          })),
        )
        .returning();
    });
  }

  listDoctorSchedules(clinicId: string, doctorId?: string) {
    const filters = [eq(doctorSchedules.clinicId, clinicId)];
    if (doctorId) {
      filters.push(eq(doctorSchedules.doctorId, doctorId));
    }
    return this.db
      .select()
      .from(doctorSchedules)
      .where(and(...filters))
      .orderBy(doctorSchedules.doctorId, doctorSchedules.dayOfWeek, doctorSchedules.startTime);
  }

  listActiveDoctorScheduleWindows(clinicId: string) {
    return this.db
      .select({
        doctorName: doctors.name,
        dayOfWeek: doctorSchedules.dayOfWeek,
        startTime: doctorSchedules.startTime,
        endTime: doctorSchedules.endTime,
      })
      .from(doctorSchedules)
      .innerJoin(
        doctors,
        and(
          eq(doctors.id, doctorSchedules.doctorId),
          eq(doctors.clinicId, doctorSchedules.clinicId),
        ),
      )
      .innerJoin(clinics, eq(clinics.id, doctorSchedules.clinicId))
      .where(
        and(
          eq(doctorSchedules.clinicId, clinicId),
          eq(doctorSchedules.active, true),
          eq(doctors.active, true),
          or(
            isNull(doctorSchedules.effectiveTo),
            gte(
              doctorSchedules.effectiveTo,
              sql<string>`(current_timestamp at time zone ${clinics.timezone})::date`,
            ),
          ),
        ),
      )
      .orderBy(doctors.name, doctorSchedules.dayOfWeek, doctorSchedules.startTime);
  }

  async replaceDoctorSchedules(
    clinicId: string,
    doctorId: string,
    windows: Array<{
      doctorServiceId?: string | null;
      dayOfWeek: number;
      startTime: string;
      endTime: string;
      effectiveFrom?: string | null;
      effectiveTo?: string | null;
      active: boolean;
    }>,
  ) {
    return this.db.transaction(async (transaction) => {
      await transaction
        .update(doctorSchedules)
        .set({ active: false, updatedAt: new Date() })
        .where(and(eq(doctorSchedules.clinicId, clinicId), eq(doctorSchedules.doctorId, doctorId)));

      if (windows.length === 0) {
        return [];
      }

      return transaction
        .insert(doctorSchedules)
        .values(
          windows.map((window) => ({
            clinicId,
            doctorId,
            doctorServiceId: window.doctorServiceId ?? null,
            dayOfWeek: window.dayOfWeek,
            startTime: window.startTime,
            endTime: window.endTime,
            effectiveFrom: window.effectiveFrom ?? null,
            effectiveTo: window.effectiveTo ?? null,
            active: window.active,
          })),
        )
        .returning();
    });
  }

  listDoctorServiceMappings(clinicId: string) {
    return this.db.select().from(doctorServices).where(eq(doctorServices.clinicId, clinicId));
  }

  findDoctorServiceMappingByDoctorAndService(
    clinicId: string,
    doctorId: string,
    clinicServiceId: string,
  ) {
    return this.db
      .select()
      .from(doctorServices)
      .where(
        and(
          eq(doctorServices.clinicId, clinicId),
          eq(doctorServices.doctorId, doctorId),
          eq(doctorServices.clinicServiceId, clinicServiceId),
        ),
      )
      .limit(1);
  }

  createDoctorServiceMapping(values: typeof doctorServices.$inferInsert) {
    return this.db.insert(doctorServices).values(values).returning();
  }

  patchDoctorServiceMapping(
    clinicId: string,
    mappingId: string,
    values: Partial<typeof doctorServices.$inferInsert>,
  ) {
    return this.db
      .update(doctorServices)
      .set({ ...values, updatedAt: new Date() })
      .where(and(eq(doctorServices.clinicId, clinicId), eq(doctorServices.id, mappingId)))
      .returning();
  }

  patchClinicService(
    clinicId: string,
    serviceId: string,
    values: Partial<typeof clinicServices.$inferInsert>,
  ) {
    return this.db
      .update(clinicServices)
      .set({ ...values, updatedAt: new Date() })
      .where(and(eq(clinicServices.clinicId, clinicId), eq(clinicServices.id, serviceId)))
      .returning();
  }

  createClinicService(values: typeof clinicServices.$inferInsert) {
    return this.db.insert(clinicServices).values(values).returning();
  }

  upsertClinicService(values: typeof clinicServices.$inferInsert) {
    return this.db
      .insert(clinicServices)
      .values(values)
      .onConflictDoUpdate({
        target: [clinicServices.clinicId, clinicServices.serviceKey],
        set: {
          serviceName: values.serviceName,
          active: values.active ?? true,
          updatedAt: new Date(),
        },
      })
      .returning();
  }

  listBookingRules(clinicId: string) {
    return this.db
      .select()
      .from(doctorServiceBookingRules)
      .where(eq(doctorServiceBookingRules.clinicId, clinicId));
  }

  listBookingRulesForDoctorService(clinicId: string, doctorId: string, clinicServiceId: string) {
    return this.db
      .select()
      .from(doctorServiceBookingRules)
      .where(
        and(
          eq(doctorServiceBookingRules.clinicId, clinicId),
          eq(doctorServiceBookingRules.doctorId, doctorId),
          eq(doctorServiceBookingRules.clinicServiceId, clinicServiceId),
        ),
      )
      .orderBy(desc(doctorServiceBookingRules.version));
  }

  createBookingRule(values: typeof doctorServiceBookingRules.$inferInsert) {
    return this.db.insert(doctorServiceBookingRules).values(values).returning();
  }

  patchBookingRule(
    clinicId: string,
    ruleId: string,
    values: Partial<typeof doctorServiceBookingRules.$inferInsert>,
  ) {
    return this.db
      .update(doctorServiceBookingRules)
      .set({ ...values, updatedAt: new Date() })
      .where(
        and(
          eq(doctorServiceBookingRules.clinicId, clinicId),
          eq(doctorServiceBookingRules.id, ruleId),
        ),
      )
      .returning();
  }

  listCalls(clinicId: string, from?: string, to?: string) {
    const filters = [eq(calls.clinicId, clinicId)];
    if (from) {
      filters.push(gte(calls.startedAt, new Date(from)));
    }
    if (to) {
      filters.push(lte(calls.startedAt, new Date(to)));
    }
    return this.db
      .select()
      .from(calls)
      .where(and(...filters))
      .orderBy(desc(calls.startedAt));
  }

  findCall(clinicId: string, callId: string) {
    return this.db
      .select()
      .from(calls)
      .where(and(eq(calls.clinicId, clinicId), eq(calls.id, callId)))
      .limit(1);
  }

  listCallbackRequests(clinicId: string, status?: string) {
    const filters = [eq(callbackRequests.clinicId, clinicId)];
    if (status) {
      filters.push(eq(callbackRequests.status, status));
    }
    return this.db
      .select()
      .from(callbackRequests)
      .where(and(...filters))
      .orderBy(desc(callbackRequests.createdAt));
  }

  listNotificationEvents(clinicId?: string, limit = 100) {
    if (clinicId) {
      return this.db
        .select()
        .from(notificationEvents)
        .where(eq(notificationEvents.clinicId, clinicId))
        .orderBy(desc(notificationEvents.createdAt))
        .limit(limit);
    }
    return this.db
      .select()
      .from(notificationEvents)
      .orderBy(desc(notificationEvents.createdAt))
      .limit(limit);
  }

  listBackgroundJobHealth() {
    return this.db
      .select({
        status: backgroundJobs.status,
        count: sql<number>`count(*)::int`,
      })
      .from(backgroundJobs)
      .groupBy(backgroundJobs.status);
  }

  listRecentBackgroundJobs(limit = 50) {
    return this.db
      .select()
      .from(backgroundJobs)
      .orderBy(desc(backgroundJobs.createdAt))
      .limit(limit);
  }

  listDoctors(clinicId: string) {
    return this.db.select().from(doctors).where(eq(doctors.clinicId, clinicId));
  }

  listActiveDoctors(clinicId: string) {
    return this.db
      .select()
      .from(doctors)
      .where(and(eq(doctors.clinicId, clinicId), eq(doctors.active, true)));
  }

  listPreviouslyBookedInactiveDoctors(clinicId: string) {
    const lastAppointment = sql`(${this.db
      .select({ start: appointmentRequests.appointmentStart })
      .from(appointmentRequests)
      .where(
        and(
          eq(appointmentRequests.clinicId, clinicId),
          eq(appointmentRequests.doctorId, doctors.id),
          inArray(appointmentRequests.status, [...ACTIVE_APPOINTMENT_STATUSES, 'visited']),
        ),
      )
      .orderBy(desc(appointmentRequests.appointmentStart))
      .limit(1)})`;

    return this.db
      .select()
      .from(doctors)
      .where(and(eq(doctors.clinicId, clinicId), eq(doctors.active, false), isNotNull(lastAppointment)))
      .orderBy(desc(lastAppointment));
  }

  listServices(clinicId: string) {
    return this.db.select().from(clinicServices).where(eq(clinicServices.clinicId, clinicId));
  }

  findDoctorServiceMapping(clinicId: string, mappingId: string) {
    return this.db
      .select()
      .from(doctorServices)
      .where(and(eq(doctorServices.clinicId, clinicId), eq(doctorServices.id, mappingId)))
      .limit(1);
  }

  /**
   * Removes a doctor from active clinic operations without deleting the row.
   *
   * Doctor IDs are referenced by appointments, visits, slots and audit/history
   * records. A hard delete is therefore both unsafe and rejected by the database
   * once the doctor has activity. Keep the profile for those historical joins and
   * atomically disable every entry point that could create new availability.
   */
  archiveDoctor(clinicId: string, doctorId: string) {
    return this.db.transaction(async (transaction) => {
      const [doctor] = await transaction
        .select()
        .from(doctors)
        .where(and(eq(doctors.clinicId, clinicId), eq(doctors.id, doctorId)))
        .limit(1);

      if (!doctor) {
        return null;
      }

      const now = new Date();

      const [archivedDoctor] = await transaction
        .update(doctors)
        .set({ active: false, updatedAt: now })
        .where(and(eq(doctors.clinicId, clinicId), eq(doctors.id, doctorId)))
        .returning();

      await transaction
        .update(doctorServices)
        .set({ active: false, updatedAt: now })
        .where(and(eq(doctorServices.clinicId, clinicId), eq(doctorServices.doctorId, doctorId)));

      await transaction
        .update(doctorServiceBookingRules)
        .set({ active: false, updatedAt: now })
        .where(
          and(
            eq(doctorServiceBookingRules.clinicId, clinicId),
            eq(doctorServiceBookingRules.doctorId, doctorId),
          ),
        );

      await transaction
        .update(doctorSchedules)
        .set({ active: false, updatedAt: now })
        .where(and(eq(doctorSchedules.clinicId, clinicId), eq(doctorSchedules.doctorId, doctorId)));

      await transaction
        .update(doctorBlockedSlots)
        .set({ active: false, updatedAt: now })
        .where(
          and(eq(doctorBlockedSlots.clinicId, clinicId), eq(doctorBlockedSlots.doctorId, doctorId)),
        );

      await transaction
        .update(clinicUsers)
        .set({ active: false, updatedAt: now })
        .where(and(eq(clinicUsers.clinicId, clinicId), eq(clinicUsers.doctorId, doctorId)));

      return archivedDoctor ?? null;
    });
  }

  deleteClinicService(clinicId: string, serviceId: string) {
    return this.db
      .delete(clinicServices)
      .where(and(eq(clinicServices.clinicId, clinicId), eq(clinicServices.id, serviceId)))
      .returning();
  }

  deleteDoctorServiceMapping(clinicId: string, mappingId: string) {
    return this.db
      .delete(doctorServices)
      .where(and(eq(doctorServices.clinicId, clinicId), eq(doctorServices.id, mappingId)))
      .returning();
  }

  deleteDoctorServiceMappingsForService(clinicId: string, serviceId: string) {
    return this.db
      .delete(doctorServices)
      .where(
        and(eq(doctorServices.clinicId, clinicId), eq(doctorServices.clinicServiceId, serviceId)),
      )
      .returning();
  }

  deleteBookingRulesForService(clinicId: string, serviceId: string) {
    return this.db
      .delete(doctorServiceBookingRules)
      .where(
        and(
          eq(doctorServiceBookingRules.clinicId, clinicId),
          eq(doctorServiceBookingRules.clinicServiceId, serviceId),
        ),
      )
      .returning();
  }

  deleteBookingRulesForDoctorService(clinicId: string, doctorId: string, clinicServiceId: string) {
    return this.db
      .delete(doctorServiceBookingRules)
      .where(
        and(
          eq(doctorServiceBookingRules.clinicId, clinicId),
          eq(doctorServiceBookingRules.doctorId, doctorId),
          eq(doctorServiceBookingRules.clinicServiceId, clinicServiceId),
        ),
      )
      .returning();
  }
}
