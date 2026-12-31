import { Inject, Injectable } from '@nestjs/common';

import {
  and,
  appointmentSlots,
  clinicHours,
  clinicServices,
  clinicSettings,
  createRepositories,
  DatabaseService,
  doctorSchedules,
  doctorServiceBookingRules,
  doctorServices,
  doctors,
  eq,
  gt,
  sql,
  type Repositories,
} from '@vaidya/db';
import {
  AppError,
  clinicProfileDetailsSchema,
  type ClinicProfilePatchInput,
  type ClinicSettingsPatchInput,
} from '@vaidya/shared';

import { DATABASE_CONNECTION } from '../database/database.module';
import type { DatabaseConnection } from '@vaidya/db';
import { ClinicAgentDeploymentService } from './clinic-agent-deployment.service';
import { agentMinutesExhausted } from './clinic-subscription.service';

export type AgentReadinessResult = {
  ready: boolean;
  missing: string[];
};

type OnboardingChecklist = Awaited<
  ReturnType<Repositories['clinics']['findOnboardingChecklist']>
>[number];

function completedClinicSetupOnce(checklist: OnboardingChecklist | undefined): boolean {
  return Boolean(
    checklist?.clinicHoursDone &&
    checklist.doctorsDone &&
    checklist.servicesDone &&
    checklist.doctorServiceMappingDone &&
    checklist.doctorSchedulesDone &&
    checklist.bookingRulesDone &&
    checklist.bookingRulesConfirmedAt,
  );
}

@Injectable()
export class ClinicSettingsService {
  private readonly repos: Repositories;

  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(DatabaseService) private readonly dbService: DatabaseService,
    @Inject(ClinicAgentDeploymentService)
    private readonly agentDeployment: ClinicAgentDeploymentService,
  ) {
    this.repos = createRepositories(connection.db);
  }

  async getSettings(clinicId: string) {
    const [settings] = await this.repos.clinics.findClinicSettings(clinicId);
    if (!settings) {
      await this.dbService.findClinicById(clinicId);
      throw new AppError('NOT_FOUND', 'Clinic settings not found.', { clinic_id: clinicId });
    }
    return settings;
  }

  async getAgentLimitReached(clinicId: string) {
    const [quota] = await this.repos.platform.findAgentQuota(clinicId);
    return Boolean(quota && agentMinutesExhausted(quota, quota.timezone, quota.deploymentId));
  }

  async getClinicProfile(clinicId: string) {
    const [profile] = await this.repos.clinics.getClinicLocation(clinicId);
    if (!profile) {
      await this.dbService.findClinicById(clinicId);
      throw new AppError('NOT_FOUND', 'Clinic not found.', { clinic_id: clinicId });
    }
    return profile;
  }

  async getSetupGuide(clinicId: string) {
    const [checklist] = await this.repos.clinics.findOnboardingChecklist(clinicId);
    if (!checklist) await this.dbService.findClinicById(clinicId);
    return {
      completedOnce: completedClinicSetupOnce(checklist),
      bookingRulesConfirmed: Boolean(checklist?.bookingRulesConfirmedAt),
    };
  }

  async completeSetupGuide(clinicId: string, actorUserId: string) {
    const guide = await this.getSetupGuide(clinicId);
    if (guide.completedOnce) return guide;
    const readiness = await this.assessAgentReadiness(clinicId);
    if (!readiness.ready) {
      throw new AppError('CLINIC_SETUP_INCOMPLETE', 'Complete each clinic setup step.', {
        missing: readiness.missing,
      });
    }
    const result = await this.repos.clinics.completeClinicSetupGuide(clinicId);
    if (!result.checklist || !completedClinicSetupOnce(result.checklist)) {
      throw new AppError('INTERNAL_ERROR', 'Failed to save clinic setup completion.');
    }
    if (result.completedNow) {
      await this.dbService.insertAuditLog({
        clinicId,
        actorUserId,
        actorType: 'clinic_admin',
        eventType: 'clinic.setup_guide.completed',
        entityType: 'clinic_onboarding_checklist',
        entityId: clinicId,
        oldValues: { completed_once: false },
        newValues: { completed_once: true },
        source: 'clinic_setup',
      });
    }
    return { completedOnce: true, bookingRulesConfirmed: true };
  }

  async patchClinicProfile(clinicId: string, patch: ClinicProfilePatchInput, actorUserId: string) {
    const current = await this.dbService.findClinicById(clinicId);
    const validated = clinicProfileDetailsSchema.safeParse({
      name: current.name,
      primary_phone: current.primaryPhone,
      address_line1: current.addressLine1,
      address_line2: current.addressLine2,
      city: current.city,
      state: current.state,
      postal_code: current.postalCode,
      country: current.country,
      ...patch,
    });
    if (!validated.success) {
      throw new AppError('VALIDATION_ERROR', validated.error.issues[0]!.message, {
        fields: validated.error.issues,
      });
    }
    const [updated] = await this.repos.clinics.updateClinicProfile(clinicId, {
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.primary_phone !== undefined ? { primaryPhone: patch.primary_phone } : {}),
      ...(patch.address_line1 !== undefined ? { addressLine1: patch.address_line1 } : {}),
      ...(patch.address_line2 !== undefined ? { addressLine2: patch.address_line2 } : {}),
      ...(patch.city !== undefined ? { city: patch.city } : {}),
      ...(patch.state !== undefined ? { state: patch.state } : {}),
      ...(patch.postal_code !== undefined ? { postalCode: patch.postal_code } : {}),
      ...(patch.country !== undefined ? { country: patch.country } : {}),
    });

    if (!updated) {
      throw new AppError('INTERNAL_ERROR', 'Failed to update clinic profile.');
    }

    await this.dbService.insertAuditLog({
      clinicId,
      actorUserId,
      actorType: 'clinic_admin',
      eventType: 'clinic.profile.updated',
      entityType: 'clinic',
      entityId: clinicId,
      oldValues: {
        ...(patch.name !== undefined ? { name: current.name } : {}),
        ...(patch.primary_phone !== undefined ? { primary_phone: current.primaryPhone } : {}),
        ...(patch.address_line1 !== undefined ? { address_line1: current.addressLine1 } : {}),
        ...(patch.address_line2 !== undefined ? { address_line2: current.addressLine2 } : {}),
        ...(patch.city !== undefined ? { city: current.city } : {}),
        ...(patch.state !== undefined ? { state: current.state } : {}),
        ...(patch.postal_code !== undefined ? { postal_code: current.postalCode } : {}),
        ...(patch.country !== undefined ? { country: current.country } : {}),
      },
      newValues: {
        ...(patch.name !== undefined ? { name: updated.name } : {}),
        ...(patch.primary_phone !== undefined ? { primary_phone: updated.primaryPhone } : {}),
        ...(patch.address_line1 !== undefined ? { address_line1: updated.addressLine1 } : {}),
        ...(patch.address_line2 !== undefined ? { address_line2: updated.addressLine2 } : {}),
        ...(patch.city !== undefined ? { city: updated.city } : {}),
        ...(patch.state !== undefined ? { state: updated.state } : {}),
        ...(patch.postal_code !== undefined ? { postal_code: updated.postalCode } : {}),
        ...(patch.country !== undefined ? { country: updated.country } : {}),
      },
      source: 'clinic_profile',
    });

    return updated;
  }

  async assessAgentReadiness(clinicId: string): Promise<AgentReadinessResult> {
    const missing: string[] = [];
    const db = this.dbService.database;
    const activeDoctors = await db
      .select({ id: doctors.id })
      .from(doctors)
      .where(and(eq(doctors.clinicId, clinicId), eq(doctors.active, true)))
      .limit(1);
    if (activeDoctors.length === 0) {
      missing.push('active_doctor');
    }

    const activeServices = await db
      .select({ id: clinicServices.id })
      .from(clinicServices)
      .where(and(eq(clinicServices.clinicId, clinicId), eq(clinicServices.active, true)))
      .limit(1);
    if (activeServices.length === 0) {
      missing.push('active_clinic_service');
    }

    const activeMappings = await db
      .select({ id: doctorServices.id })
      .from(doctorServices)
      .where(and(eq(doctorServices.clinicId, clinicId), eq(doctorServices.active, true)))
      .limit(1);
    if (activeMappings.length === 0) {
      missing.push('doctor_service_mapping');
    }

    const activeRules = await db
      .select({ id: doctorServiceBookingRules.id })
      .from(doctorServiceBookingRules)
      .where(
        and(
          eq(doctorServiceBookingRules.clinicId, clinicId),
          eq(doctorServiceBookingRules.active, true),
        ),
      )
      .limit(1);
    if (activeRules.length === 0) {
      missing.push('booking_rule');
    }
    const [checklist] = await this.repos.clinics.findOnboardingChecklist(clinicId);
    if (!checklist?.bookingRulesConfirmedAt) {
      missing.push('booking_rules_confirmation');
    }

    const [hours] = await db
      .select({ id: clinicHours.id })
      .from(clinicHours)
      .where(and(eq(clinicHours.clinicId, clinicId), eq(clinicHours.active, true)))
      .limit(1);

    const [schedule] = await db
      .select({ id: doctorSchedules.id })
      .from(doctorSchedules)
      .where(and(eq(doctorSchedules.clinicId, clinicId), eq(doctorSchedules.active, true)))
      .limit(1);

    if (!hours || !schedule) {
      const deployment = await this.repos.sarvamDeployments.find(clinicId);
      if (!deployment?.deploymentId) {
        if (!hours) missing.push('clinic_hours');
        if (!schedule) missing.push('doctor_schedules');
      } else if (!hours && !schedule) {
        missing.push('clinic_hours_or_doctor_schedules');
      }
    }

    const [futureSlot] = await db
      .select({ id: appointmentSlots.id })
      .from(appointmentSlots)
      .where(
        and(eq(appointmentSlots.clinicId, clinicId), gt(appointmentSlots.startTime, sql`now()`)),
      )
      .limit(1);

    const canGenerateSlots = Boolean(schedule && activeRules.length > 0);
    if (!futureSlot && !canGenerateSlots) {
      missing.push('future_slots_or_slot_generation_ready');
    }

    return { ready: missing.length === 0, missing };
  }

  async patchSettings(clinicId: string, patch: ClinicSettingsPatchInput, actorUserId: string) {
    if (patch.agent_enabled === true) {
      const readiness = await this.assessAgentReadiness(clinicId);
      if (!readiness.ready) {
        await this.dbService.insertAuditLog({
          clinicId,
          actorUserId,
          actorType: 'clinic_admin',
          eventType: 'clinic.agent.enable_failed',
          entityType: 'clinic_settings',
          entityId: clinicId,
          newValues: { missing: readiness.missing },
          source: 'clinic_settings',
        });
        throw new AppError(
          'CLINIC_SETUP_INCOMPLETE',
          'Clinic setup is incomplete for agent enable.',
          {
            clinic_id: clinicId,
            missing: readiness.missing,
          },
        );
      }
    }

    const [current] = await this.repos.clinics.findClinicSettings(clinicId);
    if (!current) {
      throw new AppError('NOT_FOUND', 'Clinic settings not found.', { clinic_id: clinicId });
    }

    const updates = {
      ...(patch.agent_enabled !== undefined ? { agentEnabled: patch.agent_enabled } : {}),
      ...(patch.answering_mode !== undefined ? { answeringMode: patch.answering_mode } : {}),
      ...(patch.fallback_phone !== undefined ? { fallbackPhone: patch.fallback_phone } : {}),
      ...(patch.overflow_after_rings !== undefined
        ? { overflowAfterRings: patch.overflow_after_rings }
        : {}),
      ...(patch.booking_mode !== undefined ? { bookingMode: patch.booking_mode } : {}),
      ...(patch.max_concurrent_calls !== undefined
        ? { maxConcurrentCalls: patch.max_concurrent_calls }
        : {}),
      ...(patch.recording_retention_days !== undefined
        ? { recordingRetentionDays: patch.recording_retention_days }
        : {}),
      ...(patch.transcript_retention_days !== undefined
        ? { transcriptRetentionDays: patch.transcript_retention_days }
        : {}),
      ...(patch.notify_staff_on_pending_appointment !== undefined
        ? { notifyStaffOnPendingAppointment: patch.notify_staff_on_pending_appointment }
        : {}),
      ...(patch.pending_appointment_notification_channel !== undefined
        ? {
            pendingAppointmentNotificationChannel: patch.pending_appointment_notification_channel,
          }
        : {}),
      ...(patch.allow_doctor_service_edit !== undefined
        ? { allowDoctorServiceEdit: patch.allow_doctor_service_edit }
        : {}),
      ...(patch.allow_patient_auto_cancel !== undefined
        ? { allowPatientAutoCancel: patch.allow_patient_auto_cancel }
        : {}),
      updatedByUserId: actorUserId,
    } satisfies Partial<typeof clinicSettings.$inferInsert>;

    if (patch.agent_enabled !== undefined) {
      return this.agentDeployment.apply(clinicId, patch.agent_enabled, updates, actorUserId);
    }

    const [updated] = await this.repos.clinics.updateClinicSettings(clinicId, updates);

    if (!updated) {
      throw new AppError('INTERNAL_ERROR', 'Failed to update clinic settings.');
    }

    return updated;
  }
}
