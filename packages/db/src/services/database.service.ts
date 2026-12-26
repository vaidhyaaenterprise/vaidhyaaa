import { and, eq, gt, inArray, isNotNull, isNull, sql as drizzleSql } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';

import { AppError, CLINIC_ACCOUNT_DELETED_EVENT, type ApiErrorCode } from '@vaidya/shared';
import { getLogger } from '@vaidya/logging';

import type { Database } from '../client';
import { slotConfigurationReady } from './slot-configuration-ready';
import { slotMatchesEffectiveRule } from './slot-effective-rule';
import {
  apiRequestWindows,
  appointmentSlots,
  auditLogs,
  backgroundJobs,
  clinicServices,
  clinicSettings,
  clinicTelephonySettings,
  clinicUsers,
  clinics,
  doctorServices,
  doctors,
  notificationEvents,
} from '../schema';

type ClinicScopedTable = PgTable & {
  clinicId: PgColumn;
  id: PgColumn;
};

export type AuditLogInsert = {
  clinicId?: string;
  actorUserId?: string;
  actorType: string;
  eventType: string;
  entityType?: string;
  entityId?: string;
  oldValues?: Record<string, unknown>;
  newValues?: Record<string, unknown>;
  eventData?: Record<string, unknown>;
  source?: string;
  requestId?: string;
};

export class DatabaseService {
  constructor(private readonly db: Database) {}

  get database(): Database {
    return this.db;
  }

  async checkConnection(): Promise<void> {
    const startedAt = Date.now();
    try {
      await this.db.execute(drizzleSql`SELECT 1`);
      const executionTime = Date.now() - startedAt;
      const logger = getLogger('vaidhyaa-database');
      const attributes = {
        event: 'database.connection_check',
        db_system: 'postgresql',
        execution_time: executionTime,
      };
      if (executionTime >= 1_000) {
        logger.warn('Database connection check was slow', attributes);
      } else {
        logger.debug('Database connection check completed', attributes);
      }
    } catch (error) {
      getLogger('vaidhyaa-database').error('Database connection check failed', {
        event: 'database.connection_check_failed',
        db_system: 'postgresql',
        execution_time: Date.now() - startedAt,
        error,
      });
      throw error;
    }
  }

  async withTransaction<T>(fn: (tx: Database) => Promise<T>): Promise<T> {
    return this.db.transaction(async (tx) => fn(tx));
  }

  async lockClinicSettings(clinicId: string, tx: Database) {
    const [settings] = await tx
      .select()
      .from(clinicSettings)
      .where(eq(clinicSettings.clinicId, clinicId))
      .for('update')
      .limit(1);
    if (!settings) throw new AppError('NOT_FOUND', 'Clinic settings not found.');
    if (await this.isClinicDeleted(clinicId, tx)) {
      throw new AppError('CLINIC_NOT_FOUND', 'Clinic not found.');
    }
    return settings;
  }

  async isClinicDeleted(clinicId: string, db: Database = this.db): Promise<boolean> {
    const [clinic] = await db
      .select({ id: clinics.id })
      .from(clinics)
      .where(and(eq(clinics.id, clinicId), isNotNull(clinics.deletedAt)))
      .limit(1);
    return Boolean(clinic);
  }

  async softDeleteClinicAccount(clinicId: string, actorUserId: string, tx: Database) {
    // Use the slot generator's lock so it completes before the clinic is archived.
    await tx.execute(
      drizzleSql`SELECT pg_advisory_xact_lock(hashtext(${`clinic-schedule:${clinicId}`}))`,
    );
    const now = new Date();
    const [clinic] = await tx
      .update(clinics)
      .set({
        active: false,
        onboardingStatus: 'archived',
        deletedAt: now,
        deletedByUserId: actorUserId,
        updatedAt: now,
      })
      .where(and(eq(clinics.id, clinicId), isNull(clinics.deletedAt)))
      .returning({ id: clinics.id, name: clinics.name, uniqueNumber: clinics.uniqueNumber });
    if (!clinic) throw new AppError('CLINIC_NOT_FOUND', 'Clinic not found.');

    await tx
      .update(clinicUsers)
      .set({ active: false, updatedAt: now })
      .where(and(eq(clinicUsers.clinicId, clinicId), eq(clinicUsers.active, true)));
    await tx
      .update(clinicTelephonySettings)
      .set({ active: false, updatedAt: now })
      .where(
        and(eq(clinicTelephonySettings.clinicId, clinicId), eq(clinicTelephonySettings.active, true)),
      );
    await tx
      .update(backgroundJobs)
      .set({ status: 'cancelled', lockedAt: null, lockedBy: null, updatedAt: now })
      .where(
        and(eq(backgroundJobs.clinicId, clinicId), inArray(backgroundJobs.status, ['pending', 'processing'])),
      );
    const deletionError = drizzleSql`CASE WHEN ${notificationEvents.channel} = 'whatsapp'
      THEN 'whatsapp_clinic_account_deleted' ELSE 'clinic_account_deleted' END`;
    await tx
      .update(notificationEvents)
      .set({ status: 'cancelled', lastError: deletionError, updatedAt: now })
      .where(
        and(
          eq(notificationEvents.clinicId, clinicId),
          inArray(notificationEvents.status, ['pending', 'failed']),
          drizzleSql`${notificationEvents.attemptCount} < ${notificationEvents.maxAttempts}`,
        ),
      );
    // A worker may already have handed a processing notification to its provider.
    await tx
      .update(notificationEvents)
      .set({
        status: 'uncertain',
        lastError: deletionError,
        deliveryLeaseExpiresAt: null,
        updatedAt: now,
      })
      .where(
        and(eq(notificationEvents.clinicId, clinicId), eq(notificationEvents.status, 'processing')),
      );

    await tx.insert(auditLogs).values({
      clinicId,
      actorUserId,
      actorType: 'clinic_admin',
      eventType: CLINIC_ACCOUNT_DELETED_EVENT,
      entityType: 'clinic',
      entityId: clinicId,
      newValuesJson: { deleted_at: now.toISOString(), active: false },
      source: 'clinic_settings',
    });

    return { ...clinic, deletedAt: now };
  }

  async claimApiRequest(requestKey: string, windowMs = 1_000, maxRequests = 1): Promise<boolean> {
    // The unique key serializes claims across instances. A rejected claim
    // leaves the existing window's expiry in place.
    const [result] = await this.db.execute<{ accepted: boolean }>(drizzleSql`
      WITH claimed AS (
        INSERT INTO ${apiRequestWindows} (request_key, expires_at)
        VALUES (${requestKey}, statement_timestamp() + ${windowMs} * interval '1 millisecond')
        ON CONFLICT (request_key) DO UPDATE SET
          expires_at = CASE
            WHEN ${apiRequestWindows.expiresAt} <= statement_timestamp() THEN excluded.expires_at
            ELSE ${apiRequestWindows.expiresAt}
          END,
          request_count = CASE
            WHEN ${apiRequestWindows.expiresAt} <= statement_timestamp() THEN 1
            ELSE ${apiRequestWindows.requestCount} + 1
          END
        WHERE ${apiRequestWindows.expiresAt} <= statement_timestamp()
          OR ${apiRequestWindows.requestCount} < ${maxRequests}
        RETURNING 1
      ), expired AS (
        DELETE FROM ${apiRequestWindows}
        WHERE request_key IN (
          SELECT request_key FROM ${apiRequestWindows}
          WHERE expires_at <= statement_timestamp()
            AND request_key <> ${requestKey}
            AND EXISTS (SELECT 1 FROM claimed)
          ORDER BY expires_at
          LIMIT 32
          FOR UPDATE SKIP LOCKED
        )
      )
      SELECT EXISTS (SELECT 1 FROM claimed) AS accepted
    `);
    return result?.accepted === true;
  }

  async getApiRequestRetryAfterSeconds(requestKey: string): Promise<number> {
    const [result] = await this.db.execute<{ retry_after_seconds: number }>(drizzleSql`
      SELECT GREATEST(1, CEIL(EXTRACT(EPOCH FROM (expires_at - statement_timestamp()))))::integer
        AS retry_after_seconds
      FROM ${apiRequestWindows}
      WHERE request_key = ${requestKey}
    `);
    return result?.retry_after_seconds ?? 1;
  }

  async getClinicScopedRecordOrThrow<T extends Record<string, unknown>>(
    table: ClinicScopedTable,
    clinicId: string,
    recordId: string,
    errorCode: ApiErrorCode = 'NOT_FOUND',
  ): Promise<T> {
    const rows = await this.db
      .select()
      .from(table)
      .where(and(eq(table.clinicId, clinicId), eq(table.id, recordId)))
      .limit(1);

    const record = rows[0];
    if (!record) {
      throw new AppError(errorCode, 'Clinic-scoped record not found.', {
        clinic_id: clinicId,
        id: recordId,
      });
    }

    return record as T;
  }

  async assertDoctorBelongsToClinic(clinicId: string, doctorId: string): Promise<void> {
    const [doctor] = await this.db
      .select({ id: doctors.id })
      .from(doctors)
      .where(and(eq(doctors.clinicId, clinicId), eq(doctors.id, doctorId)))
      .limit(1);

    if (!doctor) {
      throw new AppError('CLINIC_NOT_FOUND', 'Doctor does not belong to clinic.', {
        clinic_id: clinicId,
        doctor_id: doctorId,
      });
    }
  }

  async assertServiceBelongsToClinic(clinicId: string, serviceId: string): Promise<void> {
    const [service] = await this.db
      .select({ id: clinicServices.id })
      .from(clinicServices)
      .where(and(eq(clinicServices.clinicId, clinicId), eq(clinicServices.id, serviceId)))
      .limit(1);

    if (!service) {
      throw new AppError('CLINIC_NOT_FOUND', 'Service does not belong to clinic.', {
        clinic_id: clinicId,
        clinic_service_id: serviceId,
      });
    }
  }

  async assertDoctorHandlesService(
    clinicId: string,
    doctorId: string,
    serviceId: string,
  ): Promise<void> {
    await this.assertDoctorBelongsToClinic(clinicId, doctorId);
    await this.assertServiceBelongsToClinic(clinicId, serviceId);

    const [mapping] = await this.db
      .select({ id: doctorServices.id })
      .from(doctorServices)
      .where(
        and(
          eq(doctorServices.clinicId, clinicId),
          eq(doctorServices.doctorId, doctorId),
          eq(doctorServices.clinicServiceId, serviceId),
          eq(doctorServices.active, true),
        ),
      )
      .limit(1);

    if (!mapping) {
      throw new AppError('DOCTOR_NOT_OWNER', 'Doctor does not handle this service.', {
        clinic_id: clinicId,
        doctor_id: doctorId,
        clinic_service_id: serviceId,
      });
    }
  }

  async withSlotForUpdate<T>(
    clinicId: string,
    slotId: string,
    fn: (slot: typeof appointmentSlots.$inferSelect, tx: Database) => Promise<T>,
    options?: { futureOnly?: boolean },
  ): Promise<T> {
    return this.withTransaction(async (tx) => {
      // Schedule writes take the exclusive version of this lock, so an in-flight
      // booking finishes before the final conflict check and outbox commit.
      await tx.execute(
        drizzleSql`SELECT pg_advisory_xact_lock_shared(hashtext(${`clinic-schedule:${clinicId}`}))`,
      );
      const rows = await tx
        .select()
        .from(appointmentSlots)
        .where(
          and(
            eq(appointmentSlots.clinicId, clinicId),
            eq(appointmentSlots.id, slotId),
            options?.futureOnly
              ? gt(
                  appointmentSlots.startTime,
                  drizzleSql`(SELECT now() AT TIME ZONE ${clinics.timezone} FROM ${clinics} WHERE ${clinics.id} = ${clinicId})`,
                )
              : undefined,
            slotConfigurationReady(),
            slotMatchesEffectiveRule(),
          ),
        )
        .for('update')
        .limit(1);

      const slot = rows[0];
      if (!slot) {
        throw new AppError('SLOT_NOT_AVAILABLE', 'Slot not found for update.', {
          clinic_id: clinicId,
          slot_id: slotId,
        });
      }

      return fn(slot, tx);
    });
  }

  async insertAuditLog(input: AuditLogInsert): Promise<void> {
    await this.db.insert(auditLogs).values({
      actorType: input.actorType,
      eventType: input.eventType,
      eventDataJson: input.eventData ?? {},
      ...(input.clinicId !== undefined ? { clinicId: input.clinicId } : {}),
      ...(input.actorUserId !== undefined ? { actorUserId: input.actorUserId } : {}),
      ...(input.entityType !== undefined ? { entityType: input.entityType } : {}),
      ...(input.entityId !== undefined ? { entityId: input.entityId } : {}),
      ...(input.oldValues !== undefined ? { oldValuesJson: input.oldValues } : {}),
      ...(input.newValues !== undefined ? { newValuesJson: input.newValues } : {}),
      ...(input.source !== undefined ? { source: input.source } : {}),
      ...(input.requestId !== undefined ? { requestId: input.requestId } : {}),
    });
  }

  async findClinicById(clinicId: string) {
    const [clinic] = await this.db.select().from(clinics).where(eq(clinics.id, clinicId)).limit(1);

    if (!clinic) {
      throw new AppError('CLINIC_NOT_FOUND', 'Clinic not found.', { clinic_id: clinicId });
    }

    return clinic;
  }

  /** Ensures no table stores binary audio — recordings use object storage keys/URLs only. */
  async assertNoBinaryAudioColumns(): Promise<{ tableName: string; columnName: string }[]> {
    const rows = await this.db.execute<{ table_name: string; column_name: string }>(drizzleSql`
      SELECT table_name, column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND udt_name = 'bytea'
        AND table_name IN ('calls', 'call_transcripts', 'knowledge_files', 'clinic_knowledge_base')
    `);

    return [...rows].map((row) => ({
      tableName: row.table_name,
      columnName: row.column_name,
    }));
  }
}
