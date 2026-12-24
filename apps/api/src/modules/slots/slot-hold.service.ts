import { Inject, Injectable } from '@nestjs/common';

import {
  ACTIVE_APPOINTMENT_STATUSES,
  ACTIVE_HOLD_STATUS,
  and,
  computeAvailableCount,
  createRepositories,
  DatabaseService,
  DEFAULT_HOLD_TTL_MS,
  eq,
  hasCapacityToConvertHold,
  slotHolds,
  sql,
  type appointmentRequests,
  type appointmentSlots,
  type Database,
  type Repositories,
} from '@vaidya/db';
import { AppError } from '@vaidya/shared';

import { DATABASE_CONNECTION } from '../database/database.module';
import { AppointmentWhatsAppService } from '../notification/appointment-whatsapp.service';
import type { DatabaseConnection } from '@vaidya/db';

export type HoldSlotInput = {
  clinicId: string;
  slotId: string;
  sessionId?: string;
  patientPhone?: string;
};

@Injectable()
export class SlotHoldService {
  private readonly repos: Repositories;

  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(DatabaseService) private readonly dbService: DatabaseService,
    @Inject(AppointmentWhatsAppService) private readonly whatsapp: AppointmentWhatsAppService,
  ) {
    this.repos = createRepositories(connection.db);
  }

  async holdSlot(input: HoldSlotInput) {
    return this.dbService.withSlotForUpdate(input.clinicId, input.slotId, (slot, tx) =>
      this.holdLockedSlot(input, slot, tx),
    );
  }

  private async holdLockedSlot(
    input: HoldSlotInput,
    slot: typeof appointmentSlots.$inferSelect,
    tx: Database,
    reservedHoldId?: string,
  ) {
    if (slot.status !== 'open') {
      throw new AppError('SLOT_NOT_AVAILABLE', 'Slot is not open for holds.', {
        clinic_id: input.clinicId,
        slot_id: input.slotId,
      });
    }

    const [holiday] = await this.repos.slots.isDoctorHolidayForWindow(
      input.clinicId,
      slot.doctorId,
      slot.startTime,
      slot.endTime,
      tx,
    );
    if (holiday) {
      throw new AppError('SLOT_NOT_AVAILABLE', 'Selected slot falls on doctor holiday.', {
        clinic_id: input.clinicId,
        slot_id: input.slotId,
      });
    }

    const load = await this.repos.slots.countSlotLoad(
      input.clinicId,
      input.slotId,
      reservedHoldId ? { excludeHoldId: reservedHoldId } : {},
      tx,
    );
    const activeAppointments = load.activeAppointments;
    const activeHolds = load.activeHolds;
    const availableCount = computeAvailableCount({
      capacityTotal: slot.capacityTotal,
      activeAppointments,
      activeHolds,
    });

    if (availableCount <= 0) {
      throw new AppError('SLOT_FULL', 'Slot capacity is full.', {
        clinic_id: input.clinicId,
        slot_id: input.slotId,
      });
    }

    const holdExpiresAt = new Date(Date.now() + DEFAULT_HOLD_TTL_MS);

    if (input.sessionId) {
      const [existingHold] = await this.repos.slots.findLatestHoldForSession(
        input.clinicId,
        input.sessionId,
        tx,
      );
      if (existingHold) {
        const [hold] = await this.repos.slots.updateHold(
          input.clinicId,
          existingHold.id,
          {
            slotId: input.slotId,
            status: 'active',
            holdExpiresAt,
            ...(input.patientPhone ? { patientPhone: input.patientPhone } : {}),
          },
          tx,
        );
        if (!hold) {
          throw new AppError('INTERNAL_ERROR', 'Failed to refresh slot hold.');
        }
        return hold;
      }
    }

    const [hold] = await this.repos.slots.insertHold(
      {
        clinicId: input.clinicId,
        slotId: input.slotId,
        sessionId: input.sessionId ?? null,
        patientPhone: input.patientPhone ?? null,
        status: 'active',
        holdExpiresAt,
      },
      tx,
    );

    if (!hold) {
      throw new AppError('INTERNAL_ERROR', 'Failed to create slot hold.');
    }

    return hold;
  }

  async holdSlotAndCreateAppointment(input: {
    clinicId: string;
    slotId: string;
    sessionId?: string;
    patientPhone?: string;
    patientId?: string | null;
    patientName: string;
    reasonForVisit: string;
    isFollowup?: boolean;
    routingSource?: string | null;
    expectedDoctorId?: string;
    expectedClinicServiceId?: string;
  }) {
    const saved = this.dbService.withSlotForUpdate(
      input.clinicId,
      input.slotId,
      async (slot, tx) => {
        if (slot.status !== 'open') {
          throw new AppError('SLOT_NOT_AVAILABLE', 'Slot is not open for holds.', {
            clinic_id: input.clinicId,
            slot_id: input.slotId,
          });
        }

        if (input.expectedDoctorId && slot.doctorId !== input.expectedDoctorId) {
          throw new AppError('SLOT_NOT_AVAILABLE', 'Slot does not belong to the selected doctor.', {
            clinic_id: input.clinicId,
            slot_id: input.slotId,
            doctor_id: input.expectedDoctorId,
          });
        }
        if (
          input.expectedClinicServiceId &&
          slot.clinicServiceId !== input.expectedClinicServiceId
        ) {
          throw new AppError(
            'SLOT_NOT_AVAILABLE',
            'Slot does not belong to the selected service.',
            {
              clinic_id: input.clinicId,
              slot_id: input.slotId,
              clinic_service_id: input.expectedClinicServiceId,
            },
          );
        }

        const [holiday] = await this.repos.slots.isDoctorHolidayForWindow(
          input.clinicId,
          slot.doctorId,
          slot.startTime,
          slot.endTime,
          tx,
        );
        if (holiday) {
          throw new AppError('SLOT_NOT_AVAILABLE', 'Selected slot falls on doctor holiday.', {
            clinic_id: input.clinicId,
            slot_id: input.slotId,
          });
        }

        const load = await this.repos.slots.countSlotLoad(input.clinicId, input.slotId, {}, tx);
        const activeAppointments = load.activeAppointments;
        const activeHolds = load.activeHolds;
        const availableCount = computeAvailableCount({
          capacityTotal: slot.capacityTotal,
          activeAppointments,
          activeHolds,
        });

        if (availableCount <= 0) {
          throw new AppError('SLOT_FULL', 'Slot capacity is full.', {
            clinic_id: input.clinicId,
            slot_id: input.slotId,
          });
        }

        const holdExpiresAt = new Date(Date.now() + DEFAULT_HOLD_TTL_MS);

        const [created] = await this.repos.slots.insertHold(
          {
            clinicId: input.clinicId,
            slotId: input.slotId,
            sessionId: input.sessionId ?? null,
            patientPhone: input.patientPhone ?? null,
            status: 'active',
            holdExpiresAt,
          },
          tx,
        );
        const hold = created;

        if (!hold) {
          throw new AppError('INTERNAL_ERROR', 'Failed to create slot hold.');
        }

        const [appointment] = await this.repos.slots.insertAppointment(
          {
            clinicId: input.clinicId,
            slotId: input.slotId,
            slotHoldId: hold.id,
            patientId: input.patientId ?? null,
            patientName: input.patientName,
            patientPhone: input.patientPhone ?? null,
            doctorId: slot.doctorId,
            clinicServiceId: slot.clinicServiceId,
            reasonForVisit: input.reasonForVisit,
            normalizedReason: input.reasonForVisit.toLowerCase(),
            appointmentStart: slot.startTime,
            appointmentEnd: slot.endTime,
            status: 'pending_confirmation',
            isFollowup: input.isFollowup ?? false,
            routingSource: input.routingSource ?? 'service_router',
            sourceSessionId: input.sessionId ?? null,
          },
          tx,
        );

        if (!appointment) {
          throw new AppError('INTERNAL_ERROR', 'Failed to create appointment.');
        }

        await this.repos.slots.updateHoldStatus(input.clinicId, hold.id, 'converted', tx);
        await this.whatsapp.created(input.clinicId, appointment.id, tx);

        return { appointment, hold };
      },
    );
    const result = await saved;
    this.whatsapp.kick();
    return result;
  }

  async confirmAfterExpiredHold(input: {
    clinicId: string;
    slotId: string;
    holdId: string;
    patientName: string;
    patientPhone?: string;
    reasonForVisit: string;
    sessionId?: string;
    patientId?: string | null;
    routingSource?: string | null;
  }) {
    const db = this.dbService.database;
    const [hold] = await db
      .select()
      .from(slotHolds)
      .where(and(eq(slotHolds.clinicId, input.clinicId), eq(slotHolds.id, input.holdId)))
      .limit(1);

    if (!hold) {
      throw new AppError('SLOT_HOLD_EXPIRED', 'Slot hold not found.', {
        clinic_id: input.clinicId,
        hold_id: input.holdId,
      });
    }

    if (hold.status === 'active' && hold.holdExpiresAt > new Date()) {
      return this.createAppointmentFromHold(input);
    }

    try {
      const refreshedHold = await this.holdSlot({
        clinicId: input.clinicId,
        slotId: input.slotId,
        ...(input.sessionId ? { sessionId: input.sessionId } : {}),
        ...(input.patientPhone ? { patientPhone: input.patientPhone } : {}),
      });

      return this.createAppointmentFromHold({
        ...input,
        holdId: refreshedHold.id,
      });
    } catch (error) {
      if (
        error instanceof AppError &&
        (error.code === 'SLOT_FULL' || error.code === 'SLOT_NOT_AVAILABLE')
      ) {
        throw new AppError(
          'SLOT_NOT_AVAILABLE',
          'Capacity no longer available after hold expiry.',
          {
            clinic_id: input.clinicId,
            slot_id: input.slotId,
          },
        );
      }
      throw error;
    }
  }

  async createAppointmentFromHold(input: {
    clinicId: string;
    slotId: string;
    holdId: string;
    patientName: string;
    patientPhone?: string;
    reasonForVisit: string;
    sessionId?: string;
    patientId?: string | null;
    routingSource?: string | null;
  }) {
    const saved = this.dbService.withSlotForUpdate(
      input.clinicId,
      input.slotId,
      async (slot, tx) => {
        if (slot.status !== 'open') {
          throw new AppError('SLOT_NOT_AVAILABLE', 'Slot is no longer open for booking.', {
            clinic_id: input.clinicId,
            slot_id: input.slotId,
          });
        }

        const [holiday] = await this.repos.slots.isDoctorHolidayForWindow(
          input.clinicId,
          slot.doctorId,
          slot.startTime,
          slot.endTime,
          tx,
        );
        if (holiday) {
          throw new AppError('SLOT_NOT_AVAILABLE', 'Selected slot falls on doctor holiday.', {
            clinic_id: input.clinicId,
            slot_id: input.slotId,
          });
        }

        const [hold] = await this.repos.slots.findHoldById(input.clinicId, input.holdId, tx);
        if (!hold) {
          throw new AppError('SLOT_HOLD_EXPIRED', 'Slot hold not found.', {
            clinic_id: input.clinicId,
            hold_id: input.holdId,
          });
        }
        if (hold.status !== ACTIVE_HOLD_STATUS || hold.holdExpiresAt <= new Date()) {
          throw new AppError('SLOT_HOLD_EXPIRED', 'Slot hold is no longer active.', {
            clinic_id: input.clinicId,
            hold_id: input.holdId,
          });
        }
        if (hold.slotId !== input.slotId) {
          throw new AppError('SLOT_HOLD_EXPIRED', 'Slot hold does not match the selected slot.', {
            clinic_id: input.clinicId,
            hold_id: input.holdId,
            slot_id: input.slotId,
          });
        }
        if (input.sessionId && hold.sessionId && hold.sessionId !== input.sessionId) {
          throw new AppError(
            'SLOT_HOLD_EXPIRED',
            'Slot hold does not match the conversation session.',
            {
              clinic_id: input.clinicId,
              hold_id: input.holdId,
              session_id: input.sessionId,
            },
          );
        }

        const load = await this.repos.slots.countSlotLoad(
          input.clinicId,
          input.slotId,
          { excludeHoldId: input.holdId },
          tx,
        );
        const activeAppointments = load.activeAppointments;
        const otherActiveHolds = load.activeHolds;

        if (
          !hasCapacityToConvertHold({
            capacityTotal: slot.capacityTotal,
            activeAppointments,
            otherActiveHolds,
          })
        ) {
          throw new AppError('SLOT_FULL', 'Slot capacity is full.', {
            clinic_id: input.clinicId,
            slot_id: input.slotId,
          });
        }

        const [appointment] = await this.repos.slots.insertAppointment(
          {
            clinicId: input.clinicId,
            slotId: input.slotId,
            slotHoldId: input.holdId,
            patientId: input.patientId ?? null,
            patientName: input.patientName,
            patientPhone: input.patientPhone ?? null,
            doctorId: slot.doctorId,
            clinicServiceId: slot.clinicServiceId,
            reasonForVisit: input.reasonForVisit,
            normalizedReason: input.reasonForVisit.toLowerCase(),
            appointmentStart: slot.startTime,
            appointmentEnd: slot.endTime,
            status: 'pending_confirmation',
            routingSource: input.routingSource ?? 'service_router',
            sourceSessionId: input.sessionId ?? null,
          },
          tx,
        );

        await this.repos.slots.updateHoldStatus(input.clinicId, input.holdId, 'converted', tx);

        if (!appointment) {
          throw new AppError('INTERNAL_ERROR', 'Failed to create appointment.');
        }

        await this.whatsapp.created(input.clinicId, appointment.id, tx);
        return appointment;
      },
    );
    const result = await saved;
    this.whatsapp.kick();
    return result;
  }

  async cancelAppointment(clinicId: string, appointmentId: string) {
    const result = await this.dbService.withTransaction(async (tx) => {
      const [appointment] = await this.repos.appointmentLifecycle.findAppointmentByIdForUpdate(
        clinicId,
        appointmentId,
        tx,
      );
      if (!appointment) throw new AppError('APPOINTMENT_NOT_FOUND', 'Appointment not found.');
      if (appointment.status === 'cancelled') return { appointment, changed: false };
      const updated = await this.cancelLockedAppointment(tx, appointment);
      return { appointment: updated, changed: true };
    });
    if (result.changed) this.whatsapp.kick();
    return result.appointment;
  }

  async submitVerifiedCancellation(input: {
    clinicId: string;
    appointmentId: string;
    sessionId: string;
    phoneVariants: string[];
  }) {
    const result = await this.dbService.withTransaction(async (tx) => {
      const repositories = createRepositories(tx);
      const [appointment] = await repositories.appointmentLifecycle.findAppointmentByIdForUpdate(
        input.clinicId,
        input.appointmentId,
      );
      if (
        !appointment ||
        !input.phoneVariants.includes(appointment.patientPhone?.replace(/\D/g, '') ?? '')
      ) {
        return { error: 'appointment_not_found' } as const;
      }
      if (!ACTIVE_APPOINTMENT_STATUSES.some((status) => status === appointment.status)) {
        return { error: 'appointment_not_active' } as const;
      }
      const [settings] = await repositories.clinics.findClinicSettings(input.clinicId);
      const cancelled = settings?.allowPatientAutoCancel === true;
      if (cancelled) {
        await this.cancelLockedAppointment(tx, appointment);
        await repositories.appointmentLifecycle.rejectPendingActionRequestsForAppointment(
          input.clinicId,
          input.appointmentId,
        );
      } else {
        const [pending] = await repositories.appointmentLifecycle.findPendingActionRequest({
          clinicId: input.clinicId,
          appointmentId: input.appointmentId,
          requestType: 'cancel',
        });
        if (pending) return { cancelled, actionRequestId: pending.id } as const;
      }
      const [request] = await repositories.appointmentLifecycle.insertActionRequest({
        clinicId: input.clinicId,
        appointmentId: input.appointmentId,
        requestType: 'cancel',
        requestedBy: 'patient_call',
        status: cancelled ? 'completed' : 'pending',
        reason: 'Patient confirmed the cancellation request during the call.',
        sourceSessionId: input.sessionId,
      });
      if (!request)
        throw new AppError('INTERNAL_ERROR', 'Could not save the cancellation request.');
      return { cancelled, actionRequestId: request.id } as const;
    });
    if ('cancelled' in result && result.cancelled) this.whatsapp.kick();
    return result;
  }

  async submitVerifiedReschedule(input: {
    clinicId: string;
    appointmentId: string;
    sessionId: string;
    phoneVariants: string[];
    slotId: string;
    expectedDate?: string;
    timePreference?: string | null;
  }) {
    const { clinicId, appointmentId, sessionId, slotId } = input;
    return this.dbService
      .withSlotForUpdate(
        clinicId,
        slotId,
        async (slot, tx) => {
          // Serialize submissions for this call and use the same slot-to-appointment
          // lock order as staff approval. Both records commit in one transaction.
          await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`call-reschedule:${sessionId}`}))`);
          const repos = createRepositories(tx);
          const [appointment] = await repos.appointmentLifecycle.findAppointmentByIdForUpdate(
            clinicId,
            appointmentId,
          );
          if (
            !appointment?.patientPhone ||
            !input.phoneVariants.includes(appointment.patientPhone.replace(/\D/g, ''))
          ) {
            return { error: 'appointment_not_found' } as const;
          }
          if (!ACTIVE_APPOINTMENT_STATUSES.some((status) => status === appointment.status)) {
            return { error: 'appointment_not_active' } as const;
          }
          if (
            slotId === appointment.slotId ||
            slot.doctorId !== appointment.doctorId ||
            slot.clinicServiceId !== appointment.clinicServiceId ||
            (input.expectedDate && input.expectedDate !== slot.startTime.slice(0, 10))
          ) {
            return { error: 'invalid_slot_time' } as const;
          }

          const [pending] = await repos.appointmentLifecycle.findPendingActionRequest({
            clinicId,
            appointmentId,
            requestType: 'reschedule',
          });
          const [hold] = await repos.slots.findLatestHoldForSession(clinicId, sessionId);
          if (pending) {
            if (pending.sourceSessionId !== sessionId || pending.requestedNewSlotId !== slotId) {
              return { error: 'reschedule_already_pending' } as const;
            }
            return {
              actionRequestId: pending.id,
              holdId: hold?.slotId === slotId ? hold.id : null,
              newDate: slot.startTime.slice(0, 10),
            } as const;
          }
          const [otherRequest] = await repos.appointmentLifecycle.findPendingActionRequest({
            clinicId,
            sessionId,
            requestType: 'reschedule',
          });
          if (otherRequest) return { error: 'reschedule_already_pending' } as const;

          const reservation = await this.holdLockedSlot(
            { clinicId, slotId, sessionId, patientPhone: appointment.patientPhone },
            slot,
            tx,
            hold?.slotId === slotId ? hold.id : undefined,
          );
          const [request] = await repos.appointmentLifecycle.insertActionRequest({
            clinicId,
            appointmentId,
            requestType: 'reschedule',
            requestedBy: 'patient_call',
            status: 'pending',
            requestedNewSlotId: slotId,
            requestedNewDate: slot.startTime.slice(0, 10),
            requestedNewTimePreference: input.timePreference ?? null,
            sourceSessionId: sessionId,
          });
          if (!request)
            throw new AppError('INTERNAL_ERROR', 'Could not save the reschedule request.');
          return {
            actionRequestId: request.id,
            holdId: reservation.id,
            newDate: slot.startTime.slice(0, 10),
          } as const;
        },
        { futureOnly: true },
      )
      .catch((error: unknown) => {
        if (
          error instanceof AppError &&
          (error.code === 'SLOT_FULL' || error.code === 'SLOT_NOT_AVAILABLE')
        ) {
          return { error: 'invalid_slot_time' } as const;
        }
        throw error;
      });
  }

  private async cancelLockedAppointment(
    tx: Database,
    appointment: typeof appointmentRequests.$inferSelect,
  ) {
    const { clinicId, id } = appointment;
    const [updated] = await this.repos.slots.updateAppointmentStatus(clinicId, id, 'cancelled', tx);
    if (!updated) throw new AppError('APPOINTMENT_NOT_FOUND', 'Appointment not found.');
    await this.repos.appointmentLifecycle.insertAppointmentEvent(
      {
        clinicId,
        appointmentRequestId: id,
        eventType: 'appointment.cancelled',
        actorType: 'patient_call',
        oldValuesJson: { status: appointment.status },
        newValuesJson: { status: 'cancelled' },
      },
      tx,
    );
    await this.whatsapp.changed(clinicId, id, 'cancel', { tx });
    return updated;
  }

  async releaseHold(clinicId: string, holdId: string) {
    const [hold] = await this.repos.slots.updateHoldStatus(clinicId, holdId, 'released');
    if (!hold) {
      throw new AppError('NOT_FOUND', 'Slot hold not found.');
    }
    return hold;
  }

  async releaseSessionHolds(clinicId: string, sessionId: string) {
    return this.repos.slots.releaseActiveHoldsForSession(clinicId, sessionId);
  }
}
