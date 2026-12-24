import { Inject, Injectable } from '@nestjs/common';

import {
  ACTIVE_APPOINTMENT_STATUSES,
  createRepositories,
  DatabaseService,
  formatClinicLocalTimestamp,
  type Database,
  type Repositories,
} from '@vaidya/db';
import {
  AppError,
  type ManualAppointmentCreateInput,
  type ResolveAppointmentActionRequestInput,
  type UpdateAppointmentStatusInput,
} from '@vaidya/shared';

import { DATABASE_CONNECTION } from '../database/database.module';
import type { DatabaseConnection } from '@vaidya/db';

import { AppointmentLifecycleService } from './appointment-lifecycle.service';
import { appointmentActivitySummary } from '../audit/doctor-activity-capture';
import { AppointmentWhatsAppService } from '../notification/appointment-whatsapp.service';

function normalizePhone(phone: string): string {
  return phone.replace(/\D/g, '');
}

function normalizeName(name: string): string {
  return name.toLowerCase().trim().replace(/\s+/g, ' ');
}

function sameDateValue(left: string | null, right: string | null): boolean {
  return left === right;
}

@Injectable()
export class AppointmentAdminService {
  private readonly repos: Repositories;

  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(DatabaseService) private readonly dbService: DatabaseService,
    @Inject(AppointmentLifecycleService)
    private readonly lifecycleService: AppointmentLifecycleService,
    @Inject(AppointmentWhatsAppService) private readonly whatsapp: AppointmentWhatsAppService,
  ) {
    this.repos = createRepositories(connection.db);
  }

  async createManualAppointment(
    clinicId: string,
    input: ManualAppointmentCreateInput,
    actorUserId: string,
  ) {
    if (!/^[0-9]{10}$/.test(input.patient_phone)) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Enter a 10-digit patient phone number without a country code.',
      );
    }
    let slotId: string | null = input.slot_id ?? null;
    let appointmentStart = input.appointment_start;
    let appointmentEnd = input.appointment_end;

    if (slotId) {
      const [slot] = await this.repos.slots.findOpenSlot(clinicId, slotId);

      if (!slot || slot.status !== 'open') {
        throw new AppError('VALIDATION_ERROR', 'Selected slot is not open. Choose another slot.');
      }

      if (slot.doctorId !== input.doctor_id || slot.clinicServiceId !== input.clinic_service_id) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Selected slot does not belong to the chosen doctor/service.',
        );
      }

      const activeAppointments = await this.repos.slots.countActiveAppointments(clinicId, slot.id);

      const activeHolds = await this.repos.slots.countActiveHolds(clinicId, slot.id);

      if (activeAppointments + activeHolds >= slot.capacityTotal) {
        throw new AppError('VALIDATION_ERROR', 'Selected slot is full. Choose another slot.');
      }

      appointmentStart = slot.startTime;
      appointmentEnd = slot.endTime;
    } else {
      const slotWindow = await this.repos.slots.findSlotWindow(
        clinicId,
        input.doctor_id,
        input.clinic_service_id,
        input.appointment_start,
        input.appointment_end,
      );

      if (slotWindow[0]) {
        const activeAppointments = await this.repos.slots.countActiveAppointments(
          clinicId,
          slotWindow[0].id,
        );
        const activeHolds = await this.repos.slots.countActiveHolds(clinicId, slotWindow[0].id);
        if (activeAppointments + activeHolds < slotWindow[0].capacityTotal) {
          slotId = slotWindow[0].id;
          appointmentStart = slotWindow[0].startTime;
          appointmentEnd = slotWindow[0].endTime;
        }
      }
    }

    const [clinic] = await this.repos.slots.findClinicTimezone(clinicId);
    if (!clinic) {
      throw new AppError('CLINIC_NOT_FOUND', 'Clinic not found.');
    }
    const appointmentDate = appointmentStart.trim().slice(0, 10);
    const clinicToday = formatClinicLocalTimestamp(new Date(), clinic.timezone).slice(0, 10);
    if (appointmentDate < clinicToday) {
      throw new AppError('VALIDATION_ERROR', 'Appointment date cannot be in the past.', {
        appointment_date: appointmentDate,
        clinic_today: clinicToday,
        timezone: clinic.timezone,
      });
    }

    const [holiday] = await this.repos.slots.isDoctorHolidayForWindow(
      clinicId,
      input.doctor_id,
      appointmentStart,
      appointmentEnd,
    );
    if (holiday) {
      throw new AppError(
        'SLOT_NOT_AVAILABLE',
        'Selected doctor is unavailable due to holiday on this date.',
      );
    }

    if (!slotId && !input.override_reason) {
      throw new AppError(
        'VALIDATION_ERROR',
        'No open slot available. Provide override_reason for manual booking.',
      );
    }

    if (input.patient_date_of_birth) {
      const dob = new Date(input.patient_date_of_birth);
      if (Number.isNaN(dob.getTime())) {
        throw new AppError('VALIDATION_ERROR', 'Invalid patient_date_of_birth.');
      }
      if (dob > new Date()) {
        throw new AppError('VALIDATION_ERROR', 'patient_date_of_birth cannot be in the future.');
      }
    }

    let patientId: string | null = null;
    const normalizedName = normalizeName(input.patient_name);
    const normalizedPhone = input.patient_phone ? normalizePhone(input.patient_phone) : '';
    const requestedDob = input.patient_date_of_birth ?? null;

    if (input.patient_age < 0 || input.patient_age > 130) {
      throw new AppError('VALIDATION_ERROR', 'patient_age must be between 0 and 130.');
    }

    const candidates = await this.repos.patients.findByPhone(clinicId, normalizedPhone);

    const byName = candidates.filter((candidate) => {
      const candidateNormalizedName = candidate.normalizedName ?? normalizeName(candidate.name);
      return candidateNormalizedName === normalizedName;
    });

    const exactMatch = byName.find(
      (candidate) =>
        candidate.ageYears === input.patient_age &&
        sameDateValue(candidate.dateOfBirth ?? null, requestedDob),
    );

    const sameAgeMissingDob = requestedDob
      ? byName.find(
          (candidate) =>
            candidate.ageYears === input.patient_age && (candidate.dateOfBirth ?? null) === null,
        )
      : undefined;

    const sameAgeAnyDob = requestedDob
      ? undefined
      : byName.find((candidate) => candidate.ageYears === input.patient_age);

    const sameDobUnknownAge = requestedDob
      ? byName.find(
          (candidate) =>
            (candidate.ageYears === null || candidate.ageYears === undefined) &&
            sameDateValue(candidate.dateOfBirth ?? null, requestedDob),
        )
      : undefined;

    const selectedPrecise = exactMatch ?? sameAgeMissingDob ?? sameAgeAnyDob ?? sameDobUnknownAge;

    if (!selectedPrecise && input.is_followup && byName.length > 1) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Multiple patient records match this phone and name. Add DOB to identify follow-up patient.',
      );
    }

    const selected = selectedPrecise ?? byName[0];

    if (selected) {
      const [updated] = await this.repos.patients.updatePatient(clinicId, selected.id, {
        name: input.patient_name,
        normalizedName,
        phone: input.patient_phone ?? null,
        normalizedPhone,
        ageYears: input.patient_age,
        ...(requestedDob !== null ? { dateOfBirth: requestedDob } : {}),
      });
      patientId = updated?.id ?? selected.id;

      if (selectedPrecise) {
        const duplicates = byName.filter((candidate) => candidate.id !== selectedPrecise.id);
        const shouldMergeDuplicates = input.is_followup ?? false;
        if (shouldMergeDuplicates) {
          for (const duplicate of duplicates) {
            if (duplicate.ageYears !== input.patient_age) {
              continue;
            }

            const duplicateDob = duplicate.dateOfBirth ?? null;
            if (
              requestedDob !== null &&
              duplicateDob !== null &&
              !sameDateValue(duplicateDob, requestedDob)
            ) {
              continue;
            }

            await this.repos.patients.reassignPatientReferences(
              clinicId,
              duplicate.id,
              selectedPrecise.id,
            );
            await this.repos.patients.deletePatient(clinicId, duplicate.id);
          }
        }
      }
    } else {
      const [created] = await this.repos.patients.insertPatient({
        clinicId,
        name: input.patient_name,
        normalizedName,
        phone: input.patient_phone ?? null,
        normalizedPhone,
        ageYears: input.patient_age,
        ...(requestedDob !== null ? { dateOfBirth: requestedDob } : {}),
      });
      patientId = created?.id ?? null;
    }

    let followupOfVisitId = input.followup_of_visit_id ?? null;
    if ((input.is_followup ?? false) && !followupOfVisitId && patientId) {
      const recentVisits = await this.repos.patients.listRecentVisits(clinicId, patientId, 1);
      followupOfVisitId = recentVisits[0]?.id ?? null;
    }

    const { appointment, notifications } = await this.dbService.withTransaction(async (tx) => {
      const [appointment] = await this.repos.slots.insertAppointment(
        {
          clinicId,
          slotId,
          slotHoldId: input.slot_hold_id ?? null,
          patientId,
          patientName: input.patient_name,
          patientPhone: input.patient_phone ?? null,
          doctorId: input.doctor_id,
          clinicServiceId: input.clinic_service_id,
          reasonForVisit: input.reason_for_visit,
          normalizedReason: input.reason_for_visit.toLowerCase(),
          appointmentStart,
          appointmentEnd,
          status: input.status ?? 'confirmed',
          isFollowup: input.is_followup ?? false,
          followupOfVisitId,
          routingSource: input.override_reason ? 'admin_action' : 'manual',
          sourceSessionId: input.source_session_id ?? null,
          createdByUserId: actorUserId,
        },
        tx,
      );

      if (!appointment) {
        throw new AppError('INTERNAL_ERROR', 'Failed to create appointment.');
      }

      await this.repos.appointmentLifecycle.insertAppointmentEvent(
        {
          clinicId,
          appointmentRequestId: appointment.id,
          eventType: 'appointment.created_manual',
          actorType: 'clinic_admin',
          actorUserId,
          newValuesJson: {
            status: appointment.status,
            patient_age: input.patient_age,
            ...(input.patient_date_of_birth
              ? { patient_date_of_birth: input.patient_date_of_birth }
              : {}),
            ...(input.override_reason ? { override_reason: input.override_reason } : {}),
          },
        },
        tx,
      );

      const notifications = await this.whatsapp.created(clinicId, appointment.id, tx);
      return { appointment, notifications };
    });
    this.whatsapp.kick(notifications);
    return appointment;
  }

  async updatePatientName(input: {
    clinicId: string;
    appointmentId: string;
    patientName: string;
    actorUserId: string;
  }) {
    const patientName = input.patientName.trim();
    const normalizedName = normalizeName(patientName);

    return this.dbService.withTransaction(async (tx) => {
      const [appointment] = await this.repos.appointmentLifecycle.findAppointmentByIdForUpdate(
        input.clinicId,
        input.appointmentId,
        tx,
      );
      if (!appointment) {
        throw new AppError('APPOINTMENT_NOT_FOUND', 'Appointment not found.');
      }

      if (appointment.patientName === patientName) {
        return { appointment, updated_appointment_count: 0 };
      }

      if (appointment.patientId) {
        const [patient] = await this.repos.patients.updatePatient(
          input.clinicId,
          appointment.patientId,
          { name: patientName, normalizedName },
          tx,
        );
        if (!patient) {
          throw new AppError('INTERNAL_ERROR', 'Failed to update the patient record.');
        }
      }

      const updatedAppointments =
        await this.repos.appointmentLifecycle.updatePatientNameForAppointments(
          input.clinicId,
          appointment.id,
          appointment.patientId,
          patientName,
          tx,
        );
      const updatedAppointment = updatedAppointments.find((row) => row.id === appointment.id);
      if (!updatedAppointment) {
        throw new AppError('INTERNAL_ERROR', 'Failed to update the appointment patient name.');
      }

      await this.repos.appointmentLifecycle.insertAppointmentEvent(
        {
          clinicId: input.clinicId,
          appointmentRequestId: appointment.id,
          eventType: 'appointment.patient_name_updated',
          actorType: 'clinic_admin',
          actorUserId: input.actorUserId,
          oldValuesJson: { patient_name: appointment.patientName },
          newValuesJson: { patient_name: patientName },
        },
        tx,
      );

      return {
        appointment: updatedAppointment,
        updated_appointment_count: updatedAppointments.length,
      };
    });
  }

  async correctStatus(input: {
    clinicId: string;
    appointmentId: string;
    status: UpdateAppointmentStatusInput['status'];
    actorUserId: string;
    actorClinicRole?: 'clinic_admin' | 'doctor';
    actorDoctorId?: string;
  }) {
    const [snapshot] = await this.repos.appointmentLifecycle.findAppointmentById(
      input.clinicId,
      input.appointmentId,
    );
    if (!snapshot) throw new AppError('APPOINTMENT_NOT_FOUND', 'Appointment not found.');
    if (
      input.actorClinicRole === 'doctor' &&
      (!input.actorDoctorId || snapshot.doctorId !== input.actorDoctorId)
    ) {
      throw new AppError('DOCTOR_NOT_OWNER', 'Doctor can only update their own appointments.');
    }
    const [clinic] = await this.repos.slots.findClinicTimezone(input.clinicId);
    if (!clinic) throw new AppError('CLINIC_NOT_FOUND', 'Clinic not found.');
    const restoresCapacity =
      input.status === 'confirmed' &&
      !ACTIVE_APPOINTMENT_STATUSES.includes(
        snapshot.status as 'confirmed' | 'pending_confirmation',
      ) &&
      snapshot.appointmentEnd.replace('T', ' ') >
        formatClinicLocalTimestamp(new Date(), clinic.timezone);

    const applyCorrection = async (
      tx: Database,
      slot?: {
        id: string;
        doctorId: string;
        clinicServiceId: string;
        startTime: string;
        endTime: string;
        status: string;
        capacityTotal: number;
      },
    ) => {
      const [appointment] = await this.repos.appointmentLifecycle.findAppointmentByIdForUpdate(
        input.clinicId,
        input.appointmentId,
        tx,
      );
      if (!appointment) throw new AppError('APPOINTMENT_NOT_FOUND', 'Appointment not found.');
      if (
        input.actorClinicRole === 'doctor' &&
        (!input.actorDoctorId || appointment.doctorId !== input.actorDoctorId)
      ) {
        throw new AppError('DOCTOR_NOT_OWNER', 'Doctor can only update their own appointments.');
      }
      if (
        appointment.status !== snapshot.status ||
        appointment.slotId !== snapshot.slotId ||
        appointment.appointmentStart !== snapshot.appointmentStart ||
        appointment.appointmentEnd !== snapshot.appointmentEnd ||
        appointment.doctorId !== snapshot.doctorId ||
        appointment.clinicServiceId !== snapshot.clinicServiceId
      ) {
        throw new AppError(
          'CONFLICT',
          'This appointment changed. Refresh its history and try again.',
        );
      }
      if (appointment.status === input.status) return { appointment };
      if (restoresCapacity) {
        if (
          !slot ||
          slot.status !== 'open' ||
          slot.id !== appointment.slotId ||
          slot.doctorId !== appointment.doctorId ||
          slot.clinicServiceId !== appointment.clinicServiceId ||
          slot.startTime !== appointment.appointmentStart ||
          slot.endTime !== appointment.appointmentEnd
        ) {
          throw new AppError(
            'SLOT_NOT_AVAILABLE',
            'The original appointment slot is no longer available. Rebook from Appointments.',
          );
        }
        const [holiday] = await this.repos.slots.isDoctorHolidayForWindow(
          input.clinicId,
          slot.doctorId,
          slot.startTime,
          slot.endTime,
          tx,
        );
        if (holiday)
          throw new AppError(
            'SLOT_NOT_AVAILABLE',
            'The doctor is unavailable for this appointment. Rebook from Appointments.',
          );
        const load = await this.repos.slots.countSlotLoad(input.clinicId, slot.id, {}, tx);
        if (load.activeAppointments + load.activeHolds >= slot.capacityTotal) {
          throw new AppError(
            'SLOT_FULL',
            'This appointment slot is full. Choose another time from Appointments.',
          );
        }
      }
      // A status correction is not a new clinical encounter.
      // Retain patient_visits and their notes unchanged; never invent or delete them.
      const [updated] = await this.repos.appointmentLifecycle.setCorrectedStatus(
        input.clinicId,
        appointment.id,
        input.status,
        tx,
      );
      if (!updated) throw new AppError('INTERNAL_ERROR', 'Failed to update appointment status.');
      if (input.status !== 'confirmed') {
        await this.repos.appointmentLifecycle.rejectPendingActionRequestsForAppointment(
          input.clinicId,
          appointment.id,
          tx,
        );
      }
      await this.repos.appointmentLifecycle.insertAppointmentEvent(
        {
          clinicId: input.clinicId,
          appointmentRequestId: appointment.id,
          // Cancellation has one canonical event for reporting and the portal
          // activity feed; other corrections retain their correction event.
          eventType:
            input.status === 'cancelled' ? 'appointment.cancelled' : 'appointment.status_corrected',
          actorType: input.actorClinicRole === 'doctor' ? 'doctor' : 'clinic_admin',
          actorUserId: input.actorUserId,
          oldValuesJson: { status: appointment.status },
          newValuesJson: { status: input.status, appointment_start: appointment.appointmentStart },
        },
        tx,
      );
      if (input.actorClinicRole === 'doctor') {
        await this.repos.doctorActivity.insert(
          {
            clinicId: input.clinicId,
            doctorId: appointment.doctorId,
            actorUserId: input.actorUserId,
            action: 'appointment_status_updated',
            source: 'automatic',
            targetType: 'appointment',
            targetId: appointment.id,
            summary: appointmentActivitySummary(
              `Changed appointment status from ${appointment.status.replaceAll('_', ' ')} to ${input.status.replaceAll('_', ' ')}`,
              appointment,
            ),
          },
          tx,
        );
      }
      let notificationPrepared = false;
      if (input.status === 'cancelled') {
        await this.whatsapp.changed(input.clinicId, appointment.id, 'cancel', { tx });
        notificationPrepared = true;
      } else if (input.status === 'confirmed') {
        await this.whatsapp.confirmed(input.clinicId, appointment.id, tx);
        notificationPrepared = true;
      } else if (input.status === 'visited') {
        await this.whatsapp.visited(input.clinicId, appointment.id, tx);
        notificationPrepared = true;
      }
      return { appointment: updated, changed: true, notificationPrepared };
    };
    if (restoresCapacity) {
      if (!snapshot.slotId)
        throw new AppError(
          'SLOT_NOT_AVAILABLE',
          'This appointment has no active slot. Rebook it from Appointments.',
        );
      // Lock the slot before the appointment, matching normal booking/rescheduling.
      const result = await this.dbService.withSlotForUpdate(
        input.clinicId,
        snapshot.slotId,
        (slot, tx) => applyCorrection(tx, slot),
      );
      if ('notificationPrepared' in result && result.notificationPrepared) this.whatsapp.kick();
      return { appointment: result.appointment };
    }
    const result = await this.dbService.withTransaction((tx) => applyCorrection(tx));
    if ('notificationPrepared' in result && result.notificationPrepared) this.whatsapp.kick();
    return { appointment: result.appointment };
  }

  async markVisited(input: {
    clinicId: string;
    appointmentId: string;
    visitReason: string;
    examinationNotes?: string;
    diagnosis?: string;
    advice?: string;
    actorUserId: string;
    actorClinicRole?: 'clinic_admin' | 'doctor';
    actorDoctorId?: string;
  }) {
    const result = await this.dbService.withTransaction(async (tx) => {
      const [appointment] = await this.repos.appointmentLifecycle.findAppointmentByIdForUpdate(
        input.clinicId,
        input.appointmentId,
        tx,
      );
      if (!appointment) {
        throw new AppError('APPOINTMENT_NOT_FOUND', 'Appointment not found.');
      }
      if (
        input.actorClinicRole === 'doctor' &&
        (!input.actorDoctorId || appointment.doctorId !== input.actorDoctorId)
      ) {
        throw new AppError('DOCTOR_NOT_OWNER', 'Doctor can only update their own appointments.');
      }
      if (appointment.status !== 'confirmed') {
        throw new AppError(
          'VALIDATION_ERROR',
          'Only confirmed appointments can be marked visited.',
        );
      }

      const [clinic] = await this.repos.slots.findClinicTimezone(input.clinicId, tx);
      if (!clinic) {
        throw new AppError('CLINIC_NOT_FOUND', 'Clinic not found.');
      }
      const appointmentDate = appointment.appointmentStart.trim().slice(0, 10);
      const clinicToday = formatClinicLocalTimestamp(new Date(), clinic.timezone).slice(0, 10);
      if (appointmentDate !== clinicToday) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Appointments can be marked visited only on their scheduled date.',
          {
            appointment_date: appointmentDate,
            clinic_today: clinicToday,
            timezone: clinic.timezone,
          },
        );
      }

      // A status correction can re-confirm an appointment with an existing clinical
      // visit. Reuse that record under the appointment lock and preserve its notes.
      const [retainedVisit] = await this.repos.patients.findVisitByAppointmentId(
        input.clinicId,
        appointment.id,
        tx,
      );
      let visit = retainedVisit;
      if (!visit) {
        let patientId = appointment.patientId;
        if (!patientId && appointment.patientPhone) {
          const normalizedPhone = normalizePhone(appointment.patientPhone);
          const [patient] = await this.repos.patients.upsertByPhone(
            {
              clinicId: input.clinicId,
              name: appointment.patientName,
              phone: appointment.patientPhone,
              normalizedPhone,
            },
            tx,
          );
          patientId = patient?.id ?? null;
        }
        if (!patientId) {
          throw new AppError('VALIDATION_ERROR', 'Patient record is required to mark a visit.');
        }

        const visitedAt = new Date();
        [visit] = await this.repos.patients.insertVisit(
          {
            clinicId: input.clinicId,
            patientId,
            appointmentRequestId: appointment.id,
            doctorId: appointment.doctorId,
            clinicServiceId: appointment.clinicServiceId,
            reasonForVisit: input.visitReason,
            examinationNotes: input.examinationNotes?.trim() || null,
            diagnosis: input.diagnosis?.trim() || null,
            advice: input.advice?.trim() || null,
            normalizedReason: input.visitReason.toLowerCase(),
            visitedAt,
          },
          tx,
        );
      }
      if (!visit) {
        throw new AppError('INTERNAL_ERROR', 'Failed to create patient visit.');
      }

      const [updated] = await this.repos.slots.updateAppointmentStatus(
        input.clinicId,
        appointment.id,
        'visited',
        tx,
      );
      if (!updated) {
        throw new AppError('INTERNAL_ERROR', 'Failed to mark appointment as visited.');
      }

      const visitReason = retainedVisit ? retainedVisit.reasonForVisit : input.visitReason;
      const examinationNotes = retainedVisit
        ? retainedVisit.examinationNotes
        : input.examinationNotes?.trim();
      const diagnosis = retainedVisit ? retainedVisit.diagnosis : input.diagnosis?.trim();
      const advice = retainedVisit ? retainedVisit.advice : input.advice?.trim();

      await this.repos.appointmentLifecycle.insertAppointmentEvent(
        {
          clinicId: input.clinicId,
          appointmentRequestId: appointment.id,
          eventType: 'appointment.visited',
          actorType: input.actorClinicRole === 'doctor' ? 'doctor' : 'clinic_admin',
          actorUserId: input.actorUserId,
          newValuesJson: {
            status: 'visited',
            visit_reason: visitReason,
            ...(examinationNotes ? { examination_notes: examinationNotes } : {}),
            ...(diagnosis ? { diagnosis } : {}),
            ...(advice ? { advice } : {}),
          },
          oldValuesJson: { status: appointment.status },
        },
        tx,
      );

      if (input.actorClinicRole === 'doctor') {
        await this.repos.doctorActivity.insert(
          {
            clinicId: input.clinicId,
            doctorId: appointment.doctorId,
            actorUserId: input.actorUserId,
            action: 'appointment_visited',
            source: 'automatic',
            targetType: 'appointment',
            targetId: appointment.id,
            summary: appointmentActivitySummary('Marked an appointment as visited', appointment),
          },
          tx,
        );
      }

      await this.whatsapp.visited(input.clinicId, appointment.id, tx);

      return { appointment: updated, patient_visit: visit };
    });
    this.whatsapp.kick();
    return result;
  }

  async resolveActionRequest(input: {
    clinicId: string;
    actionRequestId: string;
    body: ResolveAppointmentActionRequestInput;
    actorUserId: string;
  }) {
    const [actionRequest] = await this.repos.appointmentLifecycle.findActionRequestById(
      input.clinicId,
      input.actionRequestId,
    );
    if (!actionRequest) {
      throw new AppError('NOT_FOUND', 'Action request not found.');
    }
    if (actionRequest.status !== 'pending') {
      throw new AppError('VALIDATION_ERROR', 'Action request is not pending.');
    }

    if (input.body.status === 'rejected') {
      const updated = await this.dbService.withTransaction(async (tx) => {
        const [rejected] = await this.repos.appointmentLifecycle.updateActionRequest(
          input.clinicId,
          actionRequest.id,
          { status: 'rejected' },
          { db: tx, pendingOnly: true },
        );
        if (!rejected) {
          throw new AppError('VALIDATION_ERROR', 'Action request is not pending.');
        }
        if (rejected.requestType === 'reschedule') {
          await this.whatsapp.rescheduleRejected(
            input.clinicId,
            rejected.appointmentId,
            rejected.id,
            tx,
          );
        }
        return rejected;
      });
      if (updated.requestType === 'reschedule') this.whatsapp.kick();
      return { action_request: updated };
    }

    if (actionRequest.requestType === 'cancel') {
      await this.lifecycleService.cancelAppointment({
        clinicId: input.clinicId,
        appointmentId: actionRequest.appointmentId,
        actorUserId: input.actorUserId,
        ...(actionRequest.reason ? { reason: actionRequest.reason } : {}),
      });
      const [updated] = await this.repos.appointmentLifecycle.updateActionRequest(
        input.clinicId,
        actionRequest.id,
        { status: 'approved' },
      );
      return { action_request: updated };
    }

    const slotId = input.body.new_slot_id ?? actionRequest.requestedNewSlotId;
    if (!slotId) {
      throw new AppError('VALIDATION_ERROR', 'new_slot_id is required to approve reschedule.');
    }

    return this.lifecycleService.approveRescheduleRequest({
      clinicId: input.clinicId,
      appointmentId: actionRequest.appointmentId,
      newSlotId: slotId,
      rescheduleRequestId: actionRequest.id,
      actorUserId: input.actorUserId,
      ...(actionRequest.reason ? { reason: actionRequest.reason } : {}),
      ...(actionRequest.sourceSessionId
        ? { reservationSessionId: actionRequest.sourceSessionId }
        : {}),
    });
  }
}
