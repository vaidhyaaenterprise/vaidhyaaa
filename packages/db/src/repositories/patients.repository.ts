import { and, desc, eq, inArray, lt, ne, sql } from 'drizzle-orm';

import type { Database } from '../client';
import {
  appointmentRequests,
  calls,
  clinicServices,
  clinics,
  conversationSessions,
  doctors,
  patientVisits,
  patients,
} from '../schema';

function normalizeName(value: string): string {
  return value.toLowerCase().trim().replace(/\s+/g, ' ');
}

const appointmentPatientName = sql<string>`regexp_replace(btrim(${appointmentRequests.patientName}), '[[:space:]]+', ' ', 'g')`;
const normalizedAppointmentPatientName = sql<string>`lower(${appointmentPatientName})`;
const appointmentPatientPhone = sql<string>`regexp_replace(coalesce(nullif(btrim(${appointmentRequests.patientPhone}), ''), ${patients.normalizedPhone}, ${patients.phone}), '[^0-9]', '', 'g')`;

type ServicePatientLookup = {
  clinicId: string;
  serviceKey: string;
  phoneVariants: string[];
};

export class PatientsRepository {
  constructor(private readonly db: Database) {}

  private appointmentContactFilters(input: ServicePatientLookup) {
    return and(
      eq(appointmentRequests.clinicId, input.clinicId),
      eq(clinicServices.serviceKey, input.serviceKey),
      inArray(appointmentPatientPhone, input.phoneVariants),
      ne(normalizedAppointmentPatientName, ''),
      // Appointment timestamps are clinic-local wall clocks. Exclude the whole
      // current clinic day, including appointment times that already elapsed.
      lt(
        appointmentRequests.appointmentStart,
        sql`date_trunc('day', current_timestamp at time zone ${clinics.timezone})`,
      ),
    );
  }

  /** Past appointments retain names even when older rows have no patient_id. */
  listNamesByPhoneAndService(input: ServicePatientLookup) {
    return this.db
      .selectDistinctOn([normalizedAppointmentPatientName], {
        patientName: appointmentPatientName,
      })
      .from(appointmentRequests)
      .innerJoin(clinics, eq(clinics.id, appointmentRequests.clinicId))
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
      .where(this.appointmentContactFilters(input))
      .orderBy(
        normalizedAppointmentPatientName,
        desc(appointmentRequests.appointmentStart),
        desc(appointmentRequests.createdAt),
        desc(appointmentRequests.id),
      );
  }

  findLatestDoctorByPhoneNameAndService(input: ServicePatientLookup & { normalizedName: string }) {
    return this.db
      .select({
        patientName: appointmentPatientName,
        doctorId: doctors.id,
        doctorName: doctors.name,
      })
      .from(appointmentRequests)
      .innerJoin(clinics, eq(clinics.id, appointmentRequests.clinicId))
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
      .leftJoin(
        doctors,
        and(
          eq(doctors.clinicId, appointmentRequests.clinicId),
          eq(doctors.id, appointmentRequests.doctorId),
        ),
      )
      .where(
        and(
          this.appointmentContactFilters(input),
          eq(normalizedAppointmentPatientName, input.normalizedName),
        ),
      )
      .orderBy(
        desc(appointmentRequests.appointmentStart),
        desc(appointmentRequests.createdAt),
        desc(appointmentRequests.id),
      )
      .limit(1);
  }

  findByPhone(clinicId: string, normalizedPhone: string | string[], db: Database = this.db) {
    return db
      .select()
      .from(patients)
      .where(
        and(
          eq(patients.clinicId, clinicId),
          typeof normalizedPhone === 'string'
            ? eq(patients.normalizedPhone, normalizedPhone)
            : inArray(patients.normalizedPhone, normalizedPhone),
        ),
      )
      .orderBy(desc(patients.updatedAt));
  }

  findById(clinicId: string, patientId: string) {
    return this.db
      .select()
      .from(patients)
      .where(and(eq(patients.clinicId, clinicId), eq(patients.id, patientId)))
      .limit(1);
  }

  insertPatient(values: typeof patients.$inferInsert) {
    return this.db.insert(patients).values(values).returning();
  }

  updatePatient(
    clinicId: string,
    patientId: string,
    values: Partial<typeof patients.$inferInsert>,
    db: Database = this.db,
  ) {
    return db
      .update(patients)
      .set({ ...values, updatedAt: new Date() })
      .where(and(eq(patients.clinicId, clinicId), eq(patients.id, patientId)))
      .returning();
  }

  async reassignPatientReferences(clinicId: string, fromPatientId: string, toPatientId: string) {
    if (fromPatientId === toPatientId) {
      return;
    }

    await this.db
      .update(appointmentRequests)
      .set({ patientId: toPatientId })
      .where(
        and(
          eq(appointmentRequests.clinicId, clinicId),
          eq(appointmentRequests.patientId, fromPatientId),
        ),
      );

    await this.db
      .update(patientVisits)
      .set({ patientId: toPatientId })
      .where(and(eq(patientVisits.clinicId, clinicId), eq(patientVisits.patientId, fromPatientId)));

    await this.db
      .update(conversationSessions)
      .set({ patientId: toPatientId })
      .where(
        and(
          eq(conversationSessions.clinicId, clinicId),
          eq(conversationSessions.patientId, fromPatientId),
        ),
      );

    await this.db
      .update(calls)
      .set({ patientId: toPatientId })
      .where(and(eq(calls.clinicId, clinicId), eq(calls.patientId, fromPatientId)));
  }

  deletePatient(clinicId: string, patientId: string) {
    return this.db
      .delete(patients)
      .where(and(eq(patients.clinicId, clinicId), eq(patients.id, patientId)))
      .returning();
  }

  async upsertByPhone(
    input: {
      clinicId: string;
      name: string;
      phone: string;
      normalizedPhone: string;
      normalizedName?: string;
      ageYears?: number | null;
      dateOfBirth?: string | null;
    },
    db: Database = this.db,
  ) {
    const normalizedName = input.normalizedName ?? normalizeName(input.name);
    const candidates = await this.findByPhone(input.clinicId, input.normalizedPhone, db);

    const existing = normalizedName
      ? candidates.find((row) => {
          const currentName = row.normalizedName ?? normalizeName(row.name);
          return currentName === normalizedName;
        })
      : candidates[0];

    if (existing) {
      const [updated] = await db
        .update(patients)
        .set({
          name: input.name,
          normalizedName,
          phone: input.phone,
          ...(input.ageYears !== undefined ? { ageYears: input.ageYears } : {}),
          ...(input.dateOfBirth !== undefined ? { dateOfBirth: input.dateOfBirth } : {}),
          updatedAt: new Date(),
        })
        .where(eq(patients.id, existing.id))
        .returning();
      return updated ? [updated] : [];
    }

    return db
      .insert(patients)
      .values({
        clinicId: input.clinicId,
        name: input.name,
        normalizedName,
        phone: input.phone,
        normalizedPhone: input.normalizedPhone,
        ...(input.ageYears !== undefined ? { ageYears: input.ageYears } : {}),
        ...(input.dateOfBirth !== undefined ? { dateOfBirth: input.dateOfBirth } : {}),
      })
      .returning();
  }

  insertVisit(values: typeof patientVisits.$inferInsert, db: Database = this.db) {
    return db.insert(patientVisits).values(values).returning();
  }

  findVisitByAppointmentId(clinicId: string, appointmentId: string, db: Database = this.db) {
    return db
      .select()
      .from(patientVisits)
      .where(
        and(
          eq(patientVisits.clinicId, clinicId),
          eq(patientVisits.appointmentRequestId, appointmentId),
        ),
      )
      .orderBy(desc(patientVisits.createdAt), desc(patientVisits.id))
      .limit(1);
  }

  listVisitsByAppointmentIds(clinicId: string, appointmentIds: string[]) {
    if (appointmentIds.length === 0) {
      return Promise.resolve([]);
    }

    return this.db
      .select({
        appointmentRequestId: patientVisits.appointmentRequestId,
        reasonForVisit: patientVisits.reasonForVisit,
        examinationNotes: patientVisits.examinationNotes,
        diagnosis: patientVisits.diagnosis,
        advice: patientVisits.advice,
        visitedAt: patientVisits.visitedAt,
      })
      .from(patientVisits)
      .where(
        and(
          eq(patientVisits.clinicId, clinicId),
          inArray(patientVisits.appointmentRequestId, appointmentIds),
        ),
      )
      .orderBy(desc(patientVisits.visitedAt));
  }

  listRecentVisits(clinicId: string, patientId: string, limit = 5) {
    return this.db
      .select()
      .from(patientVisits)
      .where(and(eq(patientVisits.clinicId, clinicId), eq(patientVisits.patientId, patientId)))
      .orderBy(desc(patientVisits.visitedAt))
      .limit(limit);
  }

  findVisitById(clinicId: string, visitId: string) {
    return this.db
      .select()
      .from(patientVisits)
      .where(and(eq(patientVisits.clinicId, clinicId), eq(patientVisits.id, visitId)))
      .limit(1);
  }
}
