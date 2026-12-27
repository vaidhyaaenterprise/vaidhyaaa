import { Inject, Injectable } from '@nestjs/common';

import type { ApiEnv } from '@vaidya/config';
import { createRepositories, formatDateInTimezone, type Repositories } from '@vaidya/db';
import type { DatabaseConnection } from '@vaidya/db';
import {
  AppError,
  BOOKING_HORIZON_DAYS,
  MIN_SLOT_DURATION_MINUTES,
  updateBookingRuleSchema,
  findPredefinedClinicService,
  replaceDoctorSchedulesSchema,
  type CreateDoctorServiceMappingInput,
  type CreateClinicHolidayInput,
  type PatchClinicHolidayInput,
  type ReplaceClinicHoursInput,
  type ReplaceDoctorSchedulesInput,
  type UpdateBookingRuleInput,
  type UpdateDoctorServiceMappingInput,
} from '@vaidya/shared';

import { canExposeCallRecording, type CallRecordingRetention } from '../../common/call-recording-retention';
import { API_ENV } from '../../config/api-config.module';
import { DATABASE_CONNECTION } from '../database/database.module';
import { platformNotificationView } from '../platform/platform-notification-view';
import { ScheduleChangeImpactService } from '../slots/schedule-change-impact.service';
import { SlotReconciliationService } from '../slots/slot-reconciliation.service';
import { recordDoctorRuleActivity, recordPortalMutationActivity, type DoctorActivityActor } from '../audit/doctor-activity-capture';

function formatTime(value: string): string {
  return value.slice(0, 5);
}

function mapCallbackRequestRow(row: {
  id: string;
  clinicId: string;
  patientName: string | null;
  patientPhone: string | null;
  reason: string | null;
  status: string;
  sourceSessionId: string | null;
  sourceCallId: string | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: row.id,
    clinic_id: row.clinicId,
    patient_name: row.patientName,
    patient_phone: row.patientPhone,
    reason: row.reason,
    status: row.status,
    source_session_id: row.sourceSessionId,
    source_call_id: row.sourceCallId,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

function mapClinicHoursRow(row: {
  id: string;
  clinicId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: row.id,
    clinic_id: row.clinicId,
    day_of_week: row.dayOfWeek,
    start_time: formatTime(row.startTime),
    end_time: formatTime(row.endTime),
    active: row.active,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

function mapHolidayRow(
  row: {
    id: string;
    clinicId: string;
    holidayDate: string;
    isFullDay: boolean;
    startTime: string | null;
    endTime: string | null;
    reason: string | null;
    active: boolean;
    createdByUserId: string | null;
    createdAt: Date;
    updatedAt: Date;
  },
  doctorIds: string[] = [],
) {
  const normalizedDoctorIds = [...doctorIds].sort();

  return {
    id: row.id,
    clinic_id: row.clinicId,
    holiday_date: row.holidayDate,
    is_full_day: row.isFullDay,
    start_time: row.startTime ? formatTime(row.startTime) : null,
    end_time: row.endTime ? formatTime(row.endTime) : null,
    reason: row.reason,
    active: row.active,
    created_by_user_id: row.createdByUserId,
    applies_to_clinic: normalizedDoctorIds.length === 0,
    doctor_ids: normalizedDoctorIds,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

function normalizeDoctorIds(doctorIds?: string[]): string[] {
  if (!doctorIds || doctorIds.length === 0) {
    return [];
  }

  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const doctorId of doctorIds) {
    const trimmed = doctorId.trim();
    if (!trimmed || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    normalized.push(trimmed);
  }

  return normalized;
}

function mapScheduleRow(row: {
  id: string;
  clinicId: string;
  doctorId: string;
  doctorServiceId: string | null;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  active: boolean;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: row.id,
    clinic_id: row.clinicId,
    doctor_id: row.doctorId,
    doctor_service_id: row.doctorServiceId,
    day_of_week: row.dayOfWeek,
    start_time: formatTime(row.startTime),
    end_time: formatTime(row.endTime),
    effective_from: row.effectiveFrom,
    effective_to: row.effectiveTo,
    active: row.active,
    created_at: row.createdAt.toISOString(),
    updated_at: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class ClinicClinicalService {
  private readonly repos: Repositories;

  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(ScheduleChangeImpactService)
    private readonly scheduleChangeImpact: ScheduleChangeImpactService,
    @Inject(SlotReconciliationService)
    private readonly slotReconciliation: SlotReconciliationService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {
    this.repos = createRepositories(connection.db);
  }

  async listDoctors(clinicId: string, includePreviouslyBookedDoctors = false) {
    const [activeDoctors, previouslyBooked] = await Promise.all([
      this.repos.clinicalSetup.listActiveDoctors(clinicId),
      includePreviouslyBookedDoctors
        ? this.repos.clinicalSetup.listPreviouslyBookedInactiveDoctors(clinicId)
        : [],
    ]);
    return [...activeDoctors, ...previouslyBooked].map((row) => ({
      id: row.id,
      clinic_id: row.clinicId,
      name: row.name,
      qualification: row.qualification,
      user_id: row.userId,
      active: row.active,
      created_at: row.createdAt.toISOString(),
      updated_at: row.updatedAt.toISOString(),
    }));
  }

  async listServices(clinicId: string) {
    const rows = await this.repos.clinicalSetup.listServices(clinicId);
    return rows.map((row) => ({
      id: row.id,
      clinic_id: row.clinicId,
      service_key: row.serviceKey,
      service_name: row.serviceName,
      description: row.description,
      active: row.active,
      created_at: row.createdAt.toISOString(),
      updated_at: row.updatedAt.toISOString(),
    }));
  }

  private buildServiceKey(name: string): string {
    const normalized = name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');

    return normalized.length > 0 ? normalized : 'service';
  }

  async createClinicService(
    clinicId: string,
    input: { service_name: string; service_key?: string; active?: boolean },
  ) {
    const trimmedName = input.service_name.trim();
    if (!trimmedName) {
      throw new AppError('VALIDATION_ERROR', 'Service name is required.');
    }

    const baseKey = this.buildServiceKey(input.service_key?.trim() || trimmedName);
    const predefinedService = findPredefinedClinicService(baseKey);

    if (predefinedService) {
      const [row] = await this.repos.clinicalSetup.upsertClinicService({
        clinicId,
        serviceName: predefinedService.service_name,
        serviceKey: predefinedService.service_key,
        description: null,
        handlesJson: [],
        doesNotHandleJson: [],
        redFlagsJson: [],
        routingExamplesJson: [],
        active: input.active ?? true,
      });

      if (!row) {
        throw new AppError('INTERNAL_ERROR', 'Failed to save the predefined clinic service.');
      }

      return {
        id: row.id,
        clinic_id: row.clinicId,
        service_key: row.serviceKey,
        service_name: row.serviceName,
        description: row.description,
        active: row.active,
        created_at: row.createdAt.toISOString(),
        updated_at: row.updatedAt.toISOString(),
      };
    }

    const existingServices = await this.repos.clinicalSetup.listServices(clinicId);
    const usedKeys = new Set(existingServices.map((row) => row.serviceKey));

    let nextKey = baseKey;
    let suffix = 2;
    while (usedKeys.has(nextKey)) {
      nextKey = `${baseKey}_${suffix}`;
      suffix += 1;
    }

    const [row] = await this.repos.clinicalSetup.createClinicService({
      clinicId,
      serviceName: trimmedName,
      serviceKey: nextKey,
      description: null,
      handlesJson: [],
      doesNotHandleJson: [],
      redFlagsJson: [],
      routingExamplesJson: [],
      active: input.active ?? true,
    });

    if (!row) {
      throw new AppError('INTERNAL_ERROR', 'Failed to create clinic service.');
    }

    return {
      id: row.id,
      clinic_id: row.clinicId,
      service_key: row.serviceKey,
      service_name: row.serviceName,
      description: row.description,
      active: row.active,
      created_at: row.createdAt.toISOString(),
      updated_at: row.updatedAt.toISOString(),
    };
  }

  async listDoctorServiceMappings(clinicId: string) {
    const rows = await this.repos.clinicalSetup.listDoctorServiceMappings(clinicId);
    return rows.map((row) => ({
      id: row.id,
      clinic_id: row.clinicId,
      doctor_id: row.doctorId,
      clinic_service_id: row.clinicServiceId,
      consultation_fee_amount: row.consultationFeeAmount,
      followup_fee_amount: row.followupFeeAmount,
      followup_valid_days: row.followupValidDays,
      active: row.active,
      created_at: row.createdAt.toISOString(),
      updated_at: row.updatedAt.toISOString(),
    }));
  }

  async createDoctorServiceMapping(clinicId: string, input: CreateDoctorServiceMappingInput) {
    await this.repos.clinicalSetup.listDoctors(clinicId).then((rows) => {
      if (!rows.some((row) => row.id === input.doctor_id)) {
        throw new AppError('VALIDATION_ERROR', 'Doctor not found in this clinic.');
      }
    });

    await this.repos.clinicalSetup.listServices(clinicId).then((rows) => {
      if (!rows.some((row) => row.id === input.clinic_service_id)) {
        throw new AppError('VALIDATION_ERROR', 'Service not found in this clinic.');
      }
    });

    const [existing] = await this.repos.clinicalSetup.findDoctorServiceMappingByDoctorAndService(
      clinicId,
      input.doctor_id,
      input.clinic_service_id,
    );

    if (existing) {
      const [updated] = await this.repos.clinicalSetup.patchDoctorServiceMapping(
        clinicId,
        existing.id,
        {
          ...(input.consultation_fee_amount !== undefined
            ? { consultationFeeAmount: String(input.consultation_fee_amount) }
            : {}),
          ...(input.followup_fee_amount !== undefined
            ? { followupFeeAmount: String(input.followup_fee_amount) }
            : {}),
          ...(input.followup_valid_days !== undefined
            ? { followupValidDays: input.followup_valid_days }
            : {}),
          active: input.active ?? true,
        },
      );

      if (!updated) {
        throw new AppError('INTERNAL_ERROR', 'Failed to update doctor-service mapping.');
      }

      if (updated.active) {
        await this.ensureBookingRuleForDoctorService(
          clinicId,
          updated.doctorId,
          updated.clinicServiceId,
        );
        await this.regenerateSlotsForDoctorService(
          clinicId,
          updated.doctorId,
          updated.clinicServiceId,
        );
      }

      return {
        id: updated.id,
        clinic_id: updated.clinicId,
        doctor_id: updated.doctorId,
        clinic_service_id: updated.clinicServiceId,
        consultation_fee_amount: updated.consultationFeeAmount,
        followup_fee_amount: updated.followupFeeAmount,
        followup_valid_days: updated.followupValidDays,
        active: updated.active,
        created_at: updated.createdAt.toISOString(),
        updated_at: updated.updatedAt.toISOString(),
      };
    }

    const [row] = await this.repos.clinicalSetup.createDoctorServiceMapping({
      clinicId,
      doctorId: input.doctor_id,
      clinicServiceId: input.clinic_service_id,
      consultationFeeAmount:
        input.consultation_fee_amount !== undefined
          ? String(input.consultation_fee_amount)
          : undefined,
      followupFeeAmount:
        input.followup_fee_amount !== undefined ? String(input.followup_fee_amount) : undefined,
      followupValidDays: input.followup_valid_days,
      active: input.active ?? true,
    });

    if (!row) {
      throw new AppError('INTERNAL_ERROR', 'Failed to create doctor-service mapping.');
    }

    if (row.active) {
      await this.ensureBookingRuleForDoctorService(clinicId, row.doctorId, row.clinicServiceId);
      await this.regenerateSlotsForDoctorService(clinicId, row.doctorId, row.clinicServiceId);
    }

    return {
      id: row.id,
      clinic_id: row.clinicId,
      doctor_id: row.doctorId,
      clinic_service_id: row.clinicServiceId,
      consultation_fee_amount: row.consultationFeeAmount,
      followup_fee_amount: row.followupFeeAmount,
      followup_valid_days: row.followupValidDays,
      active: row.active,
      created_at: row.createdAt.toISOString(),
      updated_at: row.updatedAt.toISOString(),
    };
  }

  private async ensureBookingRulesForActiveMappings(clinicId: string, doctorId?: string) {
    const [mappings, existingRules] = await Promise.all([
      this.repos.clinicalSetup.listDoctorServiceMappings(clinicId),
      this.repos.clinicalSetup.listBookingRules(clinicId),
    ]);
    const activeMappings = mappings.filter(
      (mapping) => mapping.active && (!doctorId || mapping.doctorId === doctorId),
    );
    const activeRuleKeys = new Set(
      existingRules
        .filter((rule) => rule.active)
        .map((rule) => `${rule.doctorId}:${rule.clinicServiceId}`),
    );
    const missingMappings = activeMappings.filter(
      (mapping) => !activeRuleKeys.has(`${mapping.doctorId}:${mapping.clinicServiceId}`),
    );

    if (missingMappings.length === 0) {
      return { mappings, rules: existingRules };
    }

    const [timezoneRow] = await this.repos.slots.findClinicTimezone(clinicId);
    const timezone = timezoneRow?.timezone ?? 'Asia/Kolkata';
    const today = formatDateInTimezone(new Date(), timezone);

    await Promise.all(
      missingMappings.map((mapping) => {
        const latestRule = existingRules
          .filter(
            (rule) =>
              rule.doctorId === mapping.doctorId &&
              rule.clinicServiceId === mapping.clinicServiceId,
          )
          .sort((left, right) => right.version - left.version)[0];

        return this.repos.clinicalSetup.createBookingRule({
          clinicId,
          doctorId: mapping.doctorId,
          clinicServiceId: mapping.clinicServiceId,
          slotDurationMinutes: Math.max(
            MIN_SLOT_DURATION_MINUTES,
            latestRule?.slotDurationMinutes ?? MIN_SLOT_DURATION_MINUTES,
          ),
          capacityPerSlot: latestRule?.capacityPerSlot ?? 3,
          bookingHorizonDays: BOOKING_HORIZON_DAYS,
          minBookingNoticeMinutes: latestRule?.minBookingNoticeMinutes ?? 0,
          maxAdvanceBookingDays: latestRule?.maxAdvanceBookingDays ?? null,
          effectiveFrom: today,
          effectiveTo: null,
          active: true,
          version: (latestRule?.version ?? 0) + 1,
        });
      }),
    );

    return {
      mappings,
      rules: await this.repos.clinicalSetup.listBookingRules(clinicId),
    };
  }

  private async ensureBookingRuleForDoctorService(
    clinicId: string,
    doctorId: string,
    clinicServiceId: string,
  ) {
    const existingRules = await this.repos.clinicalSetup.listBookingRulesForDoctorService(
      clinicId,
      doctorId,
      clinicServiceId,
    );

    if (existingRules.some((rule) => rule.active)) {
      return;
    }

    const [timezoneRow] = await this.repos.slots.findClinicTimezone(clinicId);
    const timezone = timezoneRow?.timezone ?? 'Asia/Kolkata';
    const today = formatDateInTimezone(new Date(), timezone);

    const latestRule = existingRules[0];
    const nextVersion = (latestRule?.version ?? 0) + 1;

    await this.repos.clinicalSetup.createBookingRule({
      clinicId,
      doctorId,
      clinicServiceId,
      slotDurationMinutes: Math.max(
        MIN_SLOT_DURATION_MINUTES,
        latestRule?.slotDurationMinutes ?? MIN_SLOT_DURATION_MINUTES,
      ),
      capacityPerSlot: latestRule?.capacityPerSlot ?? 3,
      bookingHorizonDays: BOOKING_HORIZON_DAYS,
      minBookingNoticeMinutes: latestRule?.minBookingNoticeMinutes ?? 0,
      maxAdvanceBookingDays: latestRule?.maxAdvanceBookingDays ?? null,
      effectiveFrom: today,
      effectiveTo: null,
      active: true,
      version: nextVersion,
    });
  }

  private async regenerateSlotsForDoctorService(
    clinicId: string,
    doctorId: string,
    clinicServiceId?: string,
  ) {
    const generationInput: { clinicId: string; doctorId: string; clinicServiceId?: string } = {
      clinicId,
      doctorId,
    };
    if (clinicServiceId) {
      generationInput.clinicServiceId = clinicServiceId;
    }
    await this.slotReconciliation.enqueue(clinicId, generationInput);
  }

  async patchDoctorServiceMapping(
    clinicId: string,
    mappingId: string,
    input: UpdateDoctorServiceMappingInput,
  ) {
    const [row] = await this.repos.clinicalSetup.patchDoctorServiceMapping(clinicId, mappingId, {
      ...(input.consultation_fee_amount !== undefined
        ? { consultationFeeAmount: String(input.consultation_fee_amount) }
        : {}),
      ...(input.followup_fee_amount !== undefined
        ? { followupFeeAmount: String(input.followup_fee_amount) }
        : {}),
      ...(input.followup_valid_days !== undefined
        ? { followupValidDays: input.followup_valid_days }
        : {}),
      ...(input.active !== undefined ? { active: input.active } : {}),
    });
    if (!row) {
      throw new AppError('NOT_FOUND', 'Doctor-service mapping not found.');
    }

    if (row.active && input.active === true) {
      await this.ensureBookingRuleForDoctorService(clinicId, row.doctorId, row.clinicServiceId);
      await this.regenerateSlotsForDoctorService(clinicId, row.doctorId, row.clinicServiceId);
    }

    return {
      id: row.id,
      clinic_id: row.clinicId,
      doctor_id: row.doctorId,
      clinic_service_id: row.clinicServiceId,
      consultation_fee_amount: row.consultationFeeAmount,
      followup_fee_amount: row.followupFeeAmount,
      followup_valid_days: row.followupValidDays,
      active: row.active,
      created_at: row.createdAt.toISOString(),
      updated_at: row.updatedAt.toISOString(),
    };
  }

  async patchClinicService(
    clinicId: string,
    serviceId: string,
    input: { service_name?: string; active?: boolean },
  ) {
    const [row] = await this.repos.clinicalSetup.patchClinicService(clinicId, serviceId, {
      ...(input.service_name !== undefined ? { serviceName: input.service_name } : {}),
      ...(input.active !== undefined ? { active: input.active } : {}),
    });
    if (!row) {
      throw new AppError('NOT_FOUND', 'Clinic service not found.');
    }
    return {
      id: row.id,
      clinic_id: row.clinicId,
      service_key: row.serviceKey,
      service_name: row.serviceName,
      active: row.active,
    };
  }

  async deleteDoctor(clinicId: string, doctorId: string) {
    const archived = await this.repos.clinicalSetup.archiveDoctor(clinicId, doctorId);
    if (!archived) {
      throw new AppError('NOT_FOUND', 'Doctor not found.');
    }
    return { deleted: true, archived: true };
  }

  async deleteClinicService(clinicId: string, serviceId: string) {
    // Cascade: delete booking rules, then mappings, then the service
    await this.repos.clinicalSetup.deleteBookingRulesForService(clinicId, serviceId);
    await this.repos.clinicalSetup.deleteDoctorServiceMappingsForService(clinicId, serviceId);
    const [deleted] = await this.repos.clinicalSetup.deleteClinicService(clinicId, serviceId);
    if (!deleted) {
      throw new AppError('NOT_FOUND', 'Service not found.');
    }
    return { deleted: true };
  }

  async deleteDoctorServiceMapping(clinicId: string, mappingId: string) {
    // Cascade: delete booking rules for this mapping first
    const [mapping] = await this.repos.clinicalSetup.findDoctorServiceMapping(clinicId, mappingId);
    if (mapping) {
      await this.repos.clinicalSetup.deleteBookingRulesForDoctorService(
        clinicId,
        mapping.doctorId,
        mapping.clinicServiceId,
      );
    }
    const [deleted] = await this.repos.clinicalSetup.deleteDoctorServiceMapping(
      clinicId,
      mappingId,
    );
    if (!deleted) {
      throw new AppError('NOT_FOUND', 'Doctor-service mapping not found.');
    }
    return { deleted: true };
  }

  async listBookingRules(clinicId: string, doctorId?: string) {
    const { rules: rows, mappings } = await this.ensureBookingRulesForActiveMappings(
      clinicId,
      doctorId,
    );

    const activeMappingKeys = new Set(
      mappings
        .filter((mapping) => mapping.active)
        .map((mapping) => `${mapping.doctorId}:${mapping.clinicServiceId}`),
    );

    return rows
      .filter((row) => !doctorId || row.doctorId === doctorId)
      .filter((row) => activeMappingKeys.has(`${row.doctorId}:${row.clinicServiceId}`))
      .map((row) => ({
        id: row.id,
        clinic_id: row.clinicId,
        doctor_id: row.doctorId,
        clinic_service_id: row.clinicServiceId,
        slot_duration_minutes: row.slotDurationMinutes,
        capacity_per_slot: row.capacityPerSlot,
        booking_horizon_days: BOOKING_HORIZON_DAYS,
        min_booking_notice_minutes: row.minBookingNoticeMinutes,
        max_advance_booking_days: row.maxAdvanceBookingDays,
        effective_from: row.effectiveFrom,
        effective_to: row.effectiveTo,
        active: row.active,
        version: row.version,
        created_at: row.createdAt.toISOString(),
        updated_at: row.updatedAt.toISOString(),
      }));
  }

  async previewBookingRuleChange(
    clinicId: string,
    ruleId: string,
    input: { capacity_per_slot?: number; slot_duration_minutes?: number },
    doctorId?: string,
  ) {
    await this.assertBookingRuleOwner(clinicId, ruleId, doctorId);
    return this.scheduleChangeImpact.previewBookingRuleChange(clinicId, ruleId, input);
  }

  private async assertBookingRuleOwner(clinicId: string, ruleId: string, doctorId?: string) {
    if (!doctorId) return;
    const [rule] = await this.repos.slots.findBookingRule(clinicId, ruleId);
    if (!rule) throw new AppError('NOT_FOUND', 'Booking rule not found.');
    if (rule.doctorId !== doctorId) {
      throw new AppError('FORBIDDEN', 'Doctors may only edit their own booking rules.');
    }
  }

  previewClinicHoursReplace(clinicId: string, input: ReplaceClinicHoursInput) {
    return this.scheduleChangeImpact.previewClinicHoursReplace(clinicId, input);
  }

  async previewHolidayDate(
    clinicId: string,
    holidayDate: string,
    doctorIds?: string[],
    scopedDoctorId?: string,
  ) {
    const normalizedDoctorIds = this.holidayDoctorScope(doctorIds, scopedDoctorId);
    await this.assertHolidayDoctorsBelongToClinic(clinicId, normalizedDoctorIds);
    return this.scheduleChangeImpact.previewHolidayDate(clinicId, holidayDate, normalizedDoctorIds);
  }

  private holidayDoctorScope(doctorIds?: string[], scopedDoctorId?: string): string[] {
    const normalized = normalizeDoctorIds(doctorIds);
    if (!scopedDoctorId) return normalized;
    if (doctorIds === undefined) return [scopedDoctorId];
    if (normalized.length !== 1 || normalized[0] !== scopedDoctorId) {
      throw new AppError('FORBIDDEN', 'Doctors may only manage their own holidays.');
    }
    return normalized;
  }

  private async assertHolidayOwner(
    clinicId: string,
    holidayId: string,
    doctorId: string,
    repos: Repositories = this.repos,
  ) {
    const rows = await repos.clinicalSetup.listHolidayDoctors(clinicId, holidayId);
    const doctorIds = normalizeDoctorIds(rows.map((row) => row.doctorId));
    if (doctorIds.length !== 1 || doctorIds[0] !== doctorId) {
      throw new AppError(
        'FORBIDDEN',
        'Clinic-wide and shared holidays can only be changed by the clinic administrator.',
      );
    }
  }

  private async assertHolidayDoctorsBelongToClinic(clinicId: string, doctorIds: string[]) {
    if (doctorIds.length === 0) {
      return;
    }

    const doctors = await this.repos.clinicalSetup.listDoctors(clinicId);
    const doctorIdSet = new Set(doctors.map((doctor) => doctor.id));
    const invalidDoctorIds = doctorIds.filter((doctorId) => !doctorIdSet.has(doctorId));

    if (invalidDoctorIds.length > 0) {
      throw new AppError('VALIDATION_ERROR', 'Some selected doctors do not belong to this clinic.');
    }
  }

  async patchBookingRule(
    clinicId: string,
    ruleId: string,
    input: UpdateBookingRuleInput,
    doctorId?: string,
    activityActor?: DoctorActivityActor,
  ) {
    const parsed = updateBookingRuleSchema.safeParse(input);
    if (!parsed.success) throw new AppError('VALIDATION_ERROR', parsed.error.issues[0]!.message);
    const bookingRuleInput = parsed.data;
    await this.assertBookingRuleOwner(clinicId, ruleId, doctorId);

    const hasCapacityOrDurationChange =
      bookingRuleInput.capacity_per_slot !== undefined ||
      bookingRuleInput.slot_duration_minutes !== undefined;

    if (hasCapacityOrDurationChange) {
      const preview = await this.scheduleChangeImpact.previewBookingRuleChange(clinicId, ruleId, {
        ...(bookingRuleInput.capacity_per_slot !== undefined
          ? { capacity_per_slot: bookingRuleInput.capacity_per_slot }
          : {}),
        ...(bookingRuleInput.slot_duration_minutes !== undefined
          ? { slot_duration_minutes: bookingRuleInput.slot_duration_minutes }
          : {}),
      });

      if (preview.blocked && !bookingRuleInput.implement_from) {
        throw new AppError(
          'CONFLICTING_APPOINTMENTS',
          'Booking rule change conflicts with active appointments.',
          {
            conflicts: preview.conflicts,
            next_safe_implement_from: preview.next_safe_implement_from,
          },
        );
      }

      const row = await this.scheduleChangeImpact.applyBookingRuleUpdate(
        clinicId,
        ruleId,
        bookingRuleInput,
        ...(activityActor ? [activityActor] : []),
      );
      return {
        id: row.id,
        clinic_id: row.clinicId,
        doctor_id: row.doctorId,
        clinic_service_id: row.clinicServiceId,
        slot_duration_minutes: row.slotDurationMinutes,
        capacity_per_slot: row.capacityPerSlot,
        booking_horizon_days: BOOKING_HORIZON_DAYS,
        effective_from: row.effectiveFrom,
        active: row.active,
        version: row.version,
      };
    }

    const [existingRule] = await this.repos.slots.findBookingRule(clinicId, ruleId);
    if (!existingRule) throw new AppError('NOT_FOUND', 'Booking rule not found.');
    const [row] = await this.slotReconciliation.save(
      clinicId,
      { doctorId: existingRule.doctorId, clinicServiceId: existingRule.clinicServiceId },
      async (repos) => {
        const rows = await repos.clinicalSetup.patchBookingRule(clinicId, ruleId, {
          ...(bookingRuleInput.slot_duration_minutes !== undefined
            ? { slotDurationMinutes: bookingRuleInput.slot_duration_minutes }
            : {}),
          ...(bookingRuleInput.capacity_per_slot !== undefined
            ? { capacityPerSlot: bookingRuleInput.capacity_per_slot }
            : {}),
          bookingHorizonDays: BOOKING_HORIZON_DAYS,
          ...(bookingRuleInput.min_booking_notice_minutes !== undefined
            ? { minBookingNoticeMinutes: bookingRuleInput.min_booking_notice_minutes }
            : {}),
          ...(bookingRuleInput.max_advance_booking_days !== undefined
            ? { maxAdvanceBookingDays: bookingRuleInput.max_advance_booking_days }
            : {}),
          ...(bookingRuleInput.effective_from !== undefined
            ? { effectiveFrom: bookingRuleInput.effective_from }
            : {}),
          ...(bookingRuleInput.effective_to !== undefined
            ? { effectiveTo: bookingRuleInput.effective_to }
            : {}),
          ...(bookingRuleInput.active !== undefined ? { active: bookingRuleInput.active } : {}),
        });
        const updated = rows[0];
        if (!updated) throw new AppError('NOT_FOUND', 'Booking rule not found.');
        await recordDoctorRuleActivity(repos, clinicId, updated, activityActor);
        return rows;
      },
    );
    if (!row) {
      throw new AppError('NOT_FOUND', 'Booking rule not found.');
    }
    return {
      id: row.id,
      clinic_id: row.clinicId,
      doctor_id: row.doctorId,
      clinic_service_id: row.clinicServiceId,
      slot_duration_minutes: row.slotDurationMinutes,
      capacity_per_slot: row.capacityPerSlot,
      booking_horizon_days: BOOKING_HORIZON_DAYS,
      effective_from: row.effectiveFrom,
      active: row.active,
      version: row.version,
    };
  }

  async confirmBookingRule(
    clinicId: string,
    ruleId: string,
    input: { slot_duration_minutes: number; capacity_per_slot: number },
  ) {
    return this.slotReconciliation.withClinicScheduleLock(clinicId, async (repos) => {
      const [rule] = await repos.slots.findBookingRule(clinicId, ruleId);
      if (!rule?.active) throw new AppError('NOT_FOUND', 'Active booking rule not found.');
      if (
        rule.slotDurationMinutes !== input.slot_duration_minutes ||
        rule.capacityPerSlot !== input.capacity_per_slot
      ) {
        throw new AppError('CONFLICT', 'Booking rules changed. Reload and review the saved values.');
      }
      if (rule.effectiveTo) {
        const [clinic] = await repos.slots.findClinicTimezone(clinicId);
        const today = formatDateInTimezone(new Date(), clinic?.timezone ?? 'Asia/Kolkata');
        if (rule.effectiveTo < today) {
          throw new AppError('VALIDATION_ERROR', 'Review a current or upcoming booking rule.');
        }
      }
      await repos.clinics.confirmBookingRules(clinicId);
      return { booking_rules_confirmed: true };
    });
  }

  async listClinicHours(clinicId: string) {
    const rows = await this.repos.clinicalSetup.listClinicHours(clinicId);
    return rows.map(mapClinicHoursRow);
  }

  async replaceClinicHours(clinicId: string, input: ReplaceClinicHoursInput) {
    const preview = await this.scheduleChangeImpact.previewClinicHoursReplace(clinicId, input);
    if (preview.blocked) {
      throw new AppError(
        'CONFLICTING_APPOINTMENTS',
        'Clinic hours must include existing doctor schedules and booked appointments.',
        {
          conflicts: preview.conflicts,
        },
      );
    }

    const rows = await this.slotReconciliation.save(clinicId, {}, async (repos) => {
      const current = await this.scheduleChangeImpact.previewClinicHoursReplace(
        clinicId,
        input,
        repos,
      );
      if (current.blocked)
        throw new AppError(
          'CONFLICTING_APPOINTMENTS',
          'Clinic hours conflict with current schedules or appointments.',
          { conflicts: current.conflicts },
        );
      return repos.clinicalSetup.replaceClinicHours(
        clinicId,
        input.windows.map((window) => ({
          dayOfWeek: window.day_of_week,
          startTime: window.start_time,
          endTime: window.end_time,
          active: window.active ?? true,
        })),
      );
    });
    return rows.map(mapClinicHoursRow);
  }

  async listHolidays(clinicId: string, doctorId?: string) {
    const [rows, mappings] = await Promise.all([
      this.repos.clinicalSetup.listHolidays(clinicId),
      this.repos.clinicalSetup.listHolidayDoctorMappings(clinicId),
    ]);

    const doctorIdsByHoliday = new Map<string, string[]>();
    for (const mapping of mappings) {
      const current = doctorIdsByHoliday.get(mapping.holidayId) ?? [];
      current.push(mapping.doctorId);
      doctorIdsByHoliday.set(mapping.holidayId, current);
    }

    return rows
      .map((row) => mapHolidayRow(row, doctorIdsByHoliday.get(row.id) ?? []))
      .filter((row) => !doctorId || row.applies_to_clinic || row.doctor_ids.includes(doctorId));
  }

  async createHoliday(
    clinicId: string,
    input: CreateClinicHolidayInput,
    actorUserId: string,
    scopedDoctorId?: string,
    activityActor?: DoctorActivityActor,
  ) {
    if (activityActor && activityActor.role !== 'clinic_admin' && activityActor.doctorId !== scopedDoctorId) {
      throw new AppError('FORBIDDEN', 'Doctors may only change their own holidays.');
    }
    const doctorIds = this.holidayDoctorScope(input.doctor_ids, scopedDoctorId);
    await this.assertHolidayDoctorsBelongToClinic(clinicId, doctorIds);

    if (input.active ?? true) {
      const preview = await this.scheduleChangeImpact.previewHolidayDate(
        clinicId,
        input.holiday_date,
        doctorIds,
      );
      if (preview.blocked) {
        throw new AppError(
          'CONFLICTING_APPOINTMENTS',
          'Holiday conflicts with active appointments.',
          {
            conflicts: preview.conflicts,
          },
        );
      }
    }

    return this.slotReconciliation.save(
      clinicId,
      scopedDoctorId ? { doctorId: scopedDoctorId } : {},
      async (repos) => {
        if (input.active ?? true) {
          const current = await this.scheduleChangeImpact.previewHolidayDate(
            clinicId,
            input.holiday_date,
            doctorIds,
            repos,
          );
          if (current.blocked)
            throw new AppError(
              'CONFLICTING_APPOINTMENTS',
              'Holiday conflicts with active appointments.',
              { conflicts: current.conflicts },
            );
        }
        const [row] = await repos.clinicalSetup.insertHoliday({
          clinicId,
          holidayDate: input.holiday_date,
          isFullDay: input.is_full_day ?? true,
          startTime: input.start_time ?? null,
          endTime: input.end_time ?? null,
          reason: input.reason ?? null,
          active: input.active ?? true,
          createdByUserId: actorUserId,
        });
        if (!row) {
          throw new AppError('INTERNAL_ERROR', 'Failed to create holiday.');
        }

        await repos.clinicalSetup.replaceHolidayDoctors(clinicId, row.id, doctorIds);
        if (activityActor) {
          await recordPortalMutationActivity(repos, clinicId, activityActor, {
            action: 'holiday_created', targetType: 'holiday', targetId: row.id,
            summary: `Added a holiday on ${row.holidayDate}${row.isFullDay ? ' (all day)' : ` (${row.startTime?.slice(0, 5)}–${row.endTime?.slice(0, 5)})`}${row.active ? '' : '; inactive'}.`,
          });
        }
        return mapHolidayRow(row, doctorIds);
      },
    );
  }

  async patchHoliday(
    clinicId: string,
    holidayId: string,
    input: PatchClinicHolidayInput,
    scopedDoctorId?: string,
    activityActor?: DoctorActivityActor,
  ) {
    if (activityActor && activityActor.role !== 'clinic_admin' && activityActor.doctorId !== scopedDoctorId) {
      throw new AppError('FORBIDDEN', 'Doctors may only change their own holidays.');
    }
    const [existing] = await this.repos.clinicalSetup.findHoliday(clinicId, holidayId);
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Holiday not found.');
    }

    const existingDoctorRows = await this.repos.clinicalSetup.listHolidayDoctors(
      clinicId,
      holidayId,
    );
    const existingDoctorIds = existingDoctorRows.map((row) => row.doctorId);

    if (scopedDoctorId) {
      await this.assertHolidayOwner(clinicId, holidayId, scopedDoctorId);
      this.holidayDoctorScope(input.doctor_ids, scopedDoctorId);
    }

    const nextDoctorIds =
      input.doctor_ids !== undefined ? normalizeDoctorIds(input.doctor_ids) : existingDoctorIds;

    await this.assertHolidayDoctorsBelongToClinic(clinicId, nextDoctorIds);

    const nextHolidayDate = input.holiday_date ?? existing.holidayDate;
    const nextActive = input.active ?? existing.active;
    const shouldPreview =
      nextActive &&
      (input.holiday_date !== undefined ||
        input.doctor_ids !== undefined ||
        (existing.active === false && input.active === true));

    if (shouldPreview) {
      const preview = await this.scheduleChangeImpact.previewHolidayDate(
        clinicId,
        nextHolidayDate,
        nextDoctorIds,
      );
      if (preview.blocked) {
        throw new AppError(
          'CONFLICTING_APPOINTMENTS',
          'Holiday conflicts with active appointments.',
          {
            conflicts: preview.conflicts,
          },
        );
      }
    }

    return this.slotReconciliation.save(
      clinicId,
      scopedDoctorId ? { doctorId: scopedDoctorId } : {},
      async (repos) => {
        // An administrator can reassign a holiday while a doctor is editing it.
        // Recheck its scope under the same clinic lock used by all schedule saves.
        if (scopedDoctorId) {
          await this.assertHolidayOwner(clinicId, holidayId, scopedDoctorId, repos);
        }
        if (shouldPreview) {
          const current = await this.scheduleChangeImpact.previewHolidayDate(
            clinicId,
            nextHolidayDate,
            nextDoctorIds,
            repos,
          );
          if (current.blocked)
            throw new AppError(
              'CONFLICTING_APPOINTMENTS',
              'Holiday conflicts with active appointments.',
              { conflicts: current.conflicts },
            );
        }
        const [row] = await repos.clinicalSetup.patchHoliday(clinicId, holidayId, {
          ...(input.holiday_date !== undefined ? { holidayDate: input.holiday_date } : {}),
          ...(input.is_full_day !== undefined ? { isFullDay: input.is_full_day } : {}),
          ...(input.start_time !== undefined ? { startTime: input.start_time } : {}),
          ...(input.end_time !== undefined ? { endTime: input.end_time } : {}),
          ...(input.reason !== undefined ? { reason: input.reason } : {}),
          ...(input.active !== undefined ? { active: input.active } : {}),
        });
        if (!row) {
          throw new AppError('NOT_FOUND', 'Holiday not found.');
        }

        if (input.doctor_ids !== undefined) {
          await repos.clinicalSetup.replaceHolidayDoctors(clinicId, holidayId, nextDoctorIds);
        }

        if (activityActor) {
          await recordPortalMutationActivity(repos, clinicId, activityActor, {
            action: row.active ? 'holiday_updated' : 'holiday_removed', targetType: 'holiday', targetId: row.id,
            summary: `${row.active ? 'Updated' : 'Removed'} a holiday on ${row.holidayDate}${row.active ? row.isFullDay ? ' (all day)' : ` (${row.startTime?.slice(0, 5)}–${row.endTime?.slice(0, 5)})` : ''}.`,
          });
        }

        return mapHolidayRow(row, nextDoctorIds);
      },
    );
  }

  async listDoctorSchedules(clinicId: string, doctorId?: string) {
    const rows = await this.repos.clinicalSetup.listDoctorSchedules(clinicId, doctorId);
    return rows.map(mapScheduleRow);
  }

  async replaceDoctorSchedules(
    clinicId: string,
    doctorId: string,
    input: ReplaceDoctorSchedulesInput,
    activityActor?: DoctorActivityActor,
  ) {
    if (activityActor && activityActor.role !== 'clinic_admin' && activityActor.doctorId !== doctorId) {
      throw new AppError('FORBIDDEN', 'Doctors may only change their own schedule.');
    }
    const parsed = replaceDoctorSchedulesSchema.safeParse(input);
    if (!parsed.success) throw new AppError('VALIDATION_ERROR', parsed.error.issues[0]!.message);
    const mappingIds = input.windows.flatMap((window) =>
      window.doctor_service_id ? [window.doctor_service_id] : [],
    );
    if (mappingIds.length > 0) {
      const mappings = await this.repos.clinicalSetup.listDoctorServiceMappings(clinicId);
      const ownMappingIds = new Set(
        mappings.filter((mapping) => mapping.doctorId === doctorId).map((mapping) => mapping.id),
      );
      if (mappingIds.some((mappingId) => !ownMappingIds.has(mappingId))) {
        throw new AppError('FORBIDDEN', 'Schedule services must belong to the selected doctor.');
      }
    }
    const preview = await this.scheduleChangeImpact.previewDoctorSchedulesReplace(
      clinicId,
      doctorId,
      input,
    );
    if (preview.blocked) {
      throw new AppError(
        'CONFLICTING_APPOINTMENTS',
        'Doctor working hours must fit within clinic hours and include booked appointments.',
        {
          conflicts: preview.conflicts,
        },
      );
    }

    const rows = await this.slotReconciliation.save(clinicId, { doctorId }, async (repos) => {
      const current = await this.scheduleChangeImpact.previewDoctorSchedulesReplace(
        clinicId,
        doctorId,
        input,
        repos,
      );
      if (current.blocked)
        throw new AppError(
          'CONFLICTING_APPOINTMENTS',
          'Doctor working hours conflict with current clinic hours or appointments.',
          { conflicts: current.conflicts },
        );
      const updated = await repos.clinicalSetup.replaceDoctorSchedules(
        clinicId,
        doctorId,
        input.windows.map((window) => ({
          doctorServiceId: window.doctor_service_id ?? null,
          dayOfWeek: window.day_of_week,
          startTime: window.start_time,
          endTime: window.end_time,
          effectiveFrom: window.effective_from ?? null,
          effectiveTo: window.effective_to ?? null,
          active: window.active ?? true,
        })),
      );
      if (activityActor) {
        const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        const windows = updated.filter((row) => row.active).map((row) =>
          `${days[row.dayOfWeek]} ${row.startTime.slice(0, 5)}–${row.endTime.slice(0, 5)}${row.effectiveFrom ? ` from ${row.effectiveFrom}` : ''}${row.effectiveTo ? ` until ${row.effectiveTo}` : ''}`,
        );
        await recordPortalMutationActivity(repos, clinicId, activityActor, {
          action: 'doctor_schedule_updated', targetType: 'doctor_schedule', targetId: doctorId,
          summary: `Updated working hours${windows.length ? `: ${windows.join(', ')}` : '; no active time windows'}.`.slice(0, 1000),
        });
      }
      return updated;
    });
    return rows.map(mapScheduleRow);
  }

  async replaceAllDoctorSchedules(clinicId: string, input: ReplaceDoctorSchedulesInput) {
    const parsed = replaceDoctorSchedulesSchema.safeParse(input);
    if (!parsed.success) throw new AppError('VALIDATION_ERROR', parsed.error.issues[0]!.message);
    if (input.windows.some((window) => window.doctor_service_id)) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Shared working hours cannot target one doctor’s service.',
      );
    }
    const doctors = await this.repos.clinicalSetup.listActiveDoctors(clinicId);
    if (doctors.length === 0)
      throw new AppError('VALIDATION_ERROR', 'Add an active doctor before setting shared hours.');
    // Validate every doctor before any schedule is changed. A conflict leaves all schedules intact.
    const previews = await Promise.all(
      doctors.map((doctor) =>
        this.scheduleChangeImpact.previewDoctorSchedulesReplace(clinicId, doctor.id, input),
      ),
    );
    const conflicts = previews.flatMap((preview) => preview.conflicts);
    if (conflicts.length > 0)
      throw new AppError(
        'CONFLICTING_APPOINTMENTS',
        'Shared working hours must fit within clinic hours and include every doctor’s booked appointments.',
        { conflicts },
      );
    const rows = await this.slotReconciliation.save(clinicId, {}, async (repos) => {
      const currentPreviews = await Promise.all(
        doctors.map((doctor) =>
          this.scheduleChangeImpact.previewDoctorSchedulesReplace(
            clinicId,
            doctor.id,
            input,
            repos,
          ),
        ),
      );
      const currentConflicts = currentPreviews.flatMap((preview) => preview.conflicts);
      if (currentConflicts.length > 0)
        throw new AppError(
          'CONFLICTING_APPOINTMENTS',
          'Shared working hours conflict with current clinic hours or appointments.',
          { conflicts: currentConflicts },
        );
      const saved = [];
      for (const doctor of doctors) {
        saved.push(
          ...(await repos.clinicalSetup.replaceDoctorSchedules(
            clinicId,
            doctor.id,
            input.windows.map((window) => ({
              dayOfWeek: window.day_of_week,
              startTime: window.start_time,
              endTime: window.end_time,
              effectiveFrom: window.effective_from ?? null,
              effectiveTo: window.effective_to ?? null,
              active: window.active ?? true,
            })),
          )),
        );
      }
      return saved;
    });
    return rows.map(mapScheduleRow);
  }

  async listCalls(clinicId: string, from?: string, to?: string) {
    const rows = await this.repos.clinicalSetup.listCalls(clinicId, from, to);
    const now = new Date();
    const days = await this.getRecordingRetentionDays(clinicId, rows);
    return rows.map((row) => ({
      id: row.id,
      clinic_id: row.clinicId,
      session_id: row.sessionId,
      patient_phone: row.patientPhone,
      patient_id: row.patientId,
      provider: row.provider,
      started_at: row.startedAt?.toISOString() ?? null,
      ended_at: row.endedAt?.toISOString() ?? null,
      duration_seconds: row.durationSeconds,
      outcome: row.outcome,
      summary: row.summary,
      recording_url: canExposeCallRecording(row, now, days) ? row.recordingUrl : null,
      recording_expires_at: row.recordingExpiresAt?.toISOString() ?? null,
      transcript_expires_at: row.transcriptExpiresAt?.toISOString() ?? null,
      created_appointment_request_id: row.createdAppointmentRequestId,
      created_callback_request_id: row.createdCallbackRequestId,
      created_at: row.createdAt.toISOString(),
      updated_at: row.updatedAt.toISOString(),
    }));
  }

  async listCallbackRequests(clinicId: string, status?: string) {
    const rows = await this.repos.clinicalSetup.listCallbackRequests(clinicId, status);
    return rows.map(mapCallbackRequestRow);
  }

  async completeCallbackRequest(clinicId: string, callbackRequestId: string) {
    const [completed] = await this.repos.appointmentLifecycle.completePendingCallbackRequest(
      clinicId,
      callbackRequestId,
    );
    if (completed) {
      return mapCallbackRequestRow(completed);
    }

    const [existing] = await this.repos.appointmentLifecycle.findCallbackRequestById(
      clinicId,
      callbackRequestId,
    );
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Callback request not found.');
    }
    if (existing.status !== 'completed') {
      throw new AppError('CONFLICT', 'Only pending callback requests can be completed.');
    }

    return mapCallbackRequestRow(existing);
  }

  async getCall(clinicId: string, callId: string) {
    const [row] = await this.repos.clinicalSetup.findCall(clinicId, callId);
    if (!row) {
      throw new AppError('NOT_FOUND', 'Call not found.');
    }
    const days = await this.getRecordingRetentionDays(clinicId, [row]);
    return {
      id: row.id,
      clinic_id: row.clinicId,
      session_id: row.sessionId,
      patient_phone: row.patientPhone,
      started_at: row.startedAt?.toISOString() ?? null,
      ended_at: row.endedAt?.toISOString() ?? null,
      duration_seconds: row.durationSeconds,
      outcome: row.outcome,
      summary: row.summary,
      recording_url: canExposeCallRecording(row, new Date(), days) ? row.recordingUrl : null,
      recording_expires_at: row.recordingExpiresAt?.toISOString() ?? null,
      transcript_expires_at: row.transcriptExpiresAt?.toISOString() ?? null,
    };
  }

  private async getRecordingRetentionDays(
    clinicId: string,
    calls: Array<CallRecordingRetention & { recordingUrl: string | null }>,
  ) {
    const fallback = this.env.DEFAULT_RECORDING_RETENTION_DAYS;
    if (calls.some((call) => call.recordingUrl && !call.recordingExpiresAt)) {
      const [settings] = await this.repos.clinics.findClinicSettings(clinicId);
      return settings?.recordingRetentionDays ?? fallback;
    }
    return fallback;
  }

  async listClinicNotifications(clinicId: string) {
    const rows = await this.repos.clinicalSetup.listNotificationEvents(clinicId);
    return rows.map((row) => ({
      id: row.id,
      clinic_id: row.clinicId,
      event_type: row.eventType,
      channel: row.channel,
      status: row.status,
      recipient_phone: row.recipientPhone,
      recipient_email: row.recipientEmail,
      scheduled_at: row.scheduledAt?.toISOString() ?? row.createdAt.toISOString(),
      sent_at: row.sentAt?.toISOString() ?? null,
      attempt_count: row.attemptCount,
      max_attempts: row.maxAttempts,
      last_error: row.lastError,
      created_at: row.createdAt.toISOString(),
      updated_at: row.updatedAt.toISOString(),
    }));
  }

  async listPlatformNotifications() {
    const rows = await this.repos.clinicalSetup.listNotificationEvents();
    return rows.map(platformNotificationView);
  }

  async listJobHealth() {
    const rows = await this.repos.clinicalSetup.listBackgroundJobHealth();
    const runs = await this.repos.clinicalSetup.listRecentBackgroundJobs(25);
    return {
      health: rows.map((row) => ({ status: row.status, count: row.count })),
      recent_runs: runs.map((row) => ({
        id: row.id,
        clinic_id: row.clinicId,
        job_type: row.jobType,
        status: row.status,
        attempt_count: row.attemptCount,
        last_error: row.lastError,
        scheduled_at: row.scheduledAt.toISOString(),
        completed_at: row.completedAt?.toISOString() ?? null,
        created_at: row.createdAt.toISOString(),
      })),
    };
  }
}
