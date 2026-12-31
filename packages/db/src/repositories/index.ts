import {
  eq,
  desc,
  and,
  lte,
  isNull,
  isNotNull,
  inArray,
  or,
  sql,
  getTableColumns,
  type SQLWrapper,
} from 'drizzle-orm';

import type { Database } from '../client';
import {
  clinicKnowledgeBase,
  clinicLanguages,
  clinicOnboardingChecklist,
  clinicServices,
  clinicSettings,
  clinicSubscriptions,
  clinicUsageMonthly,
  clinics,
  doctorServiceBookingRules,
  doctorServices,
  doctors,
  messageTemplates,
  clinicAgentDeployments,
  subscriptionPlans,
  supportedLanguages,
  users,
} from '../schema';
import { AppointmentLifecycleRepository } from './appointment-lifecycle.repository';
import { AuthRepository } from './auth.repository';
import { NotificationRepository } from './notification.repository';
import { WhatsAppNotificationRepository } from './whatsapp-notification.repository';
import { SarvamDeploymentRepository } from './sarvam-deployment.repository';
import { OtpRepository } from './otp.repository';
import { PlatformOpsRepository } from './platform-ops.repository';
import { KnowledgeRepository } from './knowledge.repository';
import { NluReviewRepository } from './nlu-review.repository';
import { ReviewedExamplesRepository } from './reviewed-examples.repository';
import { VoiceRepository } from './voice.repository';
import {
  ConversationMessageRepository,
  ConversationSessionRepository,
  MessageIdempotencyRepository,
} from './conversation.repository';
import { DoctorsRepository } from './doctors.repository';
import { PatientsRepository } from './patients.repository';
import { ClinicalSetupRepository } from './clinical-setup.repository';
import { SlotsRepository } from './slots.repository';
import { CallInboxRepository } from './call-inbox.repository';
import { DoctorActivityRepository } from './doctor-activity.repository';
import { PortalActivityRepository } from './portal-activity.repository';

const clinicProfileSelection = {
  name: clinics.name,
  uniqueNumber: clinics.uniqueNumber,
  primaryPhone: clinics.primaryPhone,
  addressLine1: clinics.addressLine1,
  addressLine2: clinics.addressLine2,
  city: clinics.city,
  state: clinics.state,
  postalCode: clinics.postalCode,
  country: clinics.country,
  timezone: clinics.timezone,
};

export type ClinicProfileUpdateValues = Partial<
  Pick<
    typeof clinics.$inferInsert,
    | 'name'
    | 'primaryPhone'
    | 'addressLine1'
    | 'addressLine2'
    | 'city'
    | 'state'
    | 'postalCode'
    | 'country'
  >
>;

export { AuthRepository } from './auth.repository';
export { OtpRepository, type OtpPurpose } from './otp.repository';
export {
  ConversationMessageRepository,
  ConversationSessionRepository,
  MessageIdempotencyRepository,
  type ConversationMessageRow,
  type ConversationSessionRow,
  type MessageIdempotencyRow,
} from './conversation.repository';
export { DoctorsRepository } from './doctors.repository';
export { PatientsRepository } from './patients.repository';
export { ClinicalSetupRepository } from './clinical-setup.repository';
export { SlotsRepository } from './slots.repository';
export { AppointmentLifecycleRepository } from './appointment-lifecycle.repository';
export { NotificationRepository, type NotificationEventRow } from './notification.repository';
export {
  SarvamDeploymentRepository,
  type SarvamDeploymentRow,
  type SarvamDeploymentOperation,
  type SarvamDeploymentClaim,
} from './sarvam-deployment.repository';
export {
  APPOINTMENT_NOTIFICATION_EVENT_KEYS,
  APPOINTMENT_NOTIFICATION_RECIPIENT_ROLES,
  DEFAULT_APPOINTMENT_NOTIFICATION_MATRIX,
  WhatsAppNotificationRepository,
  type AppointmentNotificationEventKey,
  type AppointmentNotificationMatrix,
  type AppointmentNotificationPatch,
  type AppointmentNotificationRecipientRole,
  type WhatsAppAppointment,
  type WhatsAppDailyDigest,
  type WhatsAppAdminContact,
  type WhatsAppAnnouncement,
  type WhatsAppAnnouncementCategory,
} from './whatsapp-notification.repository';
export { PlatformOpsRepository } from './platform-ops.repository';
export {
  KnowledgeRepository,
  computeEmbeddingSourceHash,
  normalizeQuestionSignature,
  type KnowledgeEntryRow,
  type KnowledgeEmbeddingStatusSummary,
  type KnowledgeSectionRow,
  type ManualTemplateEntryRow,
  type KnowledgeVectorSearchRow,
} from './knowledge.repository';
export {
  NluReviewRepository,
  type CreateNluReviewItemInput,
  type NluReviewItemRow,
  type ReviewNluReviewItemInput,
} from './nlu-review.repository';
export {
  ReviewedExamplesRepository,
  type CreateReviewedExampleInput,
  type ReviewedExampleRow,
} from './reviewed-examples.repository';
export { VoiceRepository, type CallRow } from './voice.repository';
export { CallInboxRepository } from './call-inbox.repository';
export {
  DoctorActivityRepository,
  type DoctorActivityScope,
  type DoctorActivityRow,
  type DoctorActivityInsert,
  type DoctorActivityListOptions,
} from './doctor-activity.repository';
export {
  PortalActivityRepository,
  type PortalActivityInsert,
  type PortalActivityListOptions,
  type PortalAuthActivityInsert,
} from './portal-activity.repository';
export class ClinicsRepository {
  constructor(private readonly db: Database) {}

  findClinicById(clinicId: string) {
    return this.db.select().from(clinics).where(eq(clinics.id, clinicId)).limit(1);
  }

  findClinicUniqueNumber(clinicId: string) {
    return this.db
      .select({ uniqueNumber: clinics.uniqueNumber })
      .from(clinics)
      .where(eq(clinics.id, clinicId))
      .limit(1);
  }

  getClinicLocation(clinicId: string) {
    return this.db
      .select(clinicProfileSelection)
      .from(clinics)
      .where(eq(clinics.id, clinicId))
      .limit(1);
  }

  updateClinicProfile(clinicId: string, values: ClinicProfileUpdateValues) {
    return this.db
      .update(clinics)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(clinics.id, clinicId))
      .returning(clinicProfileSelection);
  }

  findClinicByPhone(phone: string) {
    const digits = phone.replace(/\D/g, '');
    const nationalDigits =
      digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
    const variants = new Set([digits, phone, `+${digits}`]);
    // Clinic editing uses ten digits; telephony integrations may still send E.164.
    if (nationalDigits.length === 10) {
      variants.add(nationalDigits);
      variants.add(`91${nationalDigits}`);
      variants.add(`+91${nationalDigits}`);
    }
    return this.db
      .select()
      .from(clinics)
      .where(and(inArray(clinics.primaryPhone, [...variants]), eq(clinics.active, true)))
      .limit(1);
  }

  findClinicByAgentNumber(phone: string) {
    const international = /^(\+|00)/.test(phone.trim());
    const digits = phone.replace(/\D/g, '').replace(/^00/, '');
    const assignedNumber = !international && digits.length === 10 ? `+91${digits}` : `+${digits}`;
    return this.db
      .select(getTableColumns(clinics))
      .from(clinics)
      .innerJoin(clinicSettings, eq(clinicSettings.clinicId, clinics.id))
      .where(eq(clinicSettings.agentPhoneNumber, assignedNumber))
      .limit(1);
  }

  findClinicSettings(clinicId: string) {
    return this.db
      .select()
      .from(clinicSettings)
      .where(eq(clinicSettings.clinicId, clinicId))
      .limit(1);
  }

  findOnboardingChecklist(clinicId: string) {
    return this.db
      .select()
      .from(clinicOnboardingChecklist)
      .where(eq(clinicOnboardingChecklist.clinicId, clinicId))
      .limit(1);
  }

  confirmBookingRules(clinicId: string) {
    const now = new Date();
    return this.db
      .insert(clinicOnboardingChecklist)
      .values({ clinicId, bookingRulesConfirmedAt: now })
      .onConflictDoUpdate({
        target: clinicOnboardingChecklist.clinicId,
        set: { bookingRulesConfirmedAt: now, updatedAt: now },
        setWhere: isNull(clinicOnboardingChecklist.bookingRulesConfirmedAt),
      });
  }

  async completeClinicSetupGuide(clinicId: string) {
    const completion = {
      clinicHoursDone: true,
      doctorsDone: true,
      servicesDone: true,
      doctorServiceMappingDone: true,
      doctorSchedulesDone: true,
      bookingRulesDone: true,
      updatedAt: new Date(),
    } as const;
    const incomplete = or(
      eq(clinicOnboardingChecklist.clinicHoursDone, false),
      eq(clinicOnboardingChecklist.doctorsDone, false),
      eq(clinicOnboardingChecklist.servicesDone, false),
      eq(clinicOnboardingChecklist.doctorServiceMappingDone, false),
      eq(clinicOnboardingChecklist.doctorSchedulesDone, false),
      eq(clinicOnboardingChecklist.bookingRulesDone, false),
    );
    const [updated] = await this.db
      .update(clinicOnboardingChecklist)
      .set(completion)
      .where(
        and(
          eq(clinicOnboardingChecklist.clinicId, clinicId),
          isNotNull(clinicOnboardingChecklist.bookingRulesConfirmedAt),
          incomplete,
        ),
      )
      .returning();
    if (updated) return { checklist: updated, completedNow: true };

    const [checklist] = await this.findOnboardingChecklist(clinicId);
    return { checklist, completedNow: false };
  }

  updateClinicSettings(clinicId: string, values: Partial<typeof clinicSettings.$inferInsert>) {
    return this.db
      .update(clinicSettings)
      .set(values)
      .where(eq(clinicSettings.clinicId, clinicId))
      .returning();
  }
}

export class ClinicalRepository {
  constructor(private readonly db: Database) {}

  listDoctors(clinicId: string) {
    return this.db.select().from(doctors).where(eq(doctors.clinicId, clinicId));
  }

  listServices(clinicId: string) {
    return this.db.select().from(clinicServices).where(eq(clinicServices.clinicId, clinicId));
  }

  listBookingRules(clinicId: string) {
    return this.db
      .select()
      .from(doctorServiceBookingRules)
      .where(eq(doctorServiceBookingRules.clinicId, clinicId));
  }

  listKnowledge(clinicId: string) {
    return this.db
      .select()
      .from(clinicKnowledgeBase)
      .where(
        and(eq(clinicKnowledgeBase.clinicId, clinicId), isNull(clinicKnowledgeBase.removedAt)),
      );
  }

  getDoctorFeeInfo(clinicId: string, doctorId: string) {
    return this.db
      .select({
        doctorServiceId: doctorServices.id,
        consultationFeeAmount: doctorServices.consultationFeeAmount,
        followupFeeAmount: doctorServices.followupFeeAmount,
      })
      .from(doctorServices)
      .where(
        and(
          eq(doctorServices.clinicId, clinicId),
          eq(doctorServices.doctorId, doctorId),
          eq(doctorServices.active, true),
        ),
      )
      .limit(1);
  }

  async searchApprovedKnowledge(clinicId: string, queryText: string) {
    const normalized = queryText.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!normalized) {
      return null;
    }

    const rows = await this.db
      .select()
      .from(clinicKnowledgeBase)
      .where(
        and(
          eq(clinicKnowledgeBase.clinicId, clinicId),
          eq(clinicKnowledgeBase.status, 'approved'),
          isNull(clinicKnowledgeBase.removedAt),
        ),
      );

    let best: (typeof rows)[number] | null = null;
    let bestScore = 0;

    for (const row of rows) {
      const haystacks = [
        row.question,
        row.searchText ?? '',
        ...((row.alternativePhrasesJson as string[] | null) ?? []),
      ].map((value) => value.toLowerCase());

      let score = 0;
      for (const haystack of haystacks) {
        if (haystack.includes(normalized)) {
          score = Math.max(score, normalized.length + 10);
        }
        const tokens = normalized.split(' ').filter((token) => token.length > 2);
        const matchedTokens = tokens.filter((token) => haystack.includes(token)).length;
        score = Math.max(score, matchedTokens * 3);
      }

      if (score > bestScore) {
        bestScore = score;
        best = row;
      }
    }

    return bestScore > 0 ? best : null;
  }

  listActiveDoctorServicesForClinicService(clinicId: string, clinicServiceId: string) {
    return this.db
      .select({
        doctorServiceId: doctorServices.id,
        doctorId: doctors.id,
        doctorName: doctors.name,
        doctorActive: doctors.active,
        clinicServiceId: clinicServices.id,
      })
      .from(doctorServices)
      .innerJoin(
        doctors,
        and(eq(doctors.clinicId, doctorServices.clinicId), eq(doctors.id, doctorServices.doctorId)),
      )
      .innerJoin(
        clinicServices,
        and(
          eq(clinicServices.clinicId, doctorServices.clinicId),
          eq(clinicServices.id, doctorServices.clinicServiceId),
        ),
      )
      .where(
        and(
          eq(doctorServices.clinicId, clinicId),
          eq(doctorServices.clinicServiceId, clinicServiceId),
          eq(doctorServices.active, true),
          eq(clinicServices.active, true),
        ),
      );
  }

  /** One clinic-scoped catalogue query for voice routing; inactive doctors cannot receive bookings. */
  listActiveDoctorServices(clinicId: string) {
    return this.db
      .select({
        doctorId: doctors.id,
        doctorName: doctors.name,
        qualification: doctors.qualification,
        clinicServiceId: clinicServices.id,
      })
      .from(doctorServices)
      .innerJoin(
        doctors,
        and(eq(doctors.clinicId, doctorServices.clinicId), eq(doctors.id, doctorServices.doctorId)),
      )
      .innerJoin(
        clinicServices,
        and(
          eq(clinicServices.clinicId, doctorServices.clinicId),
          eq(clinicServices.id, doctorServices.clinicServiceId),
        ),
      )
      .where(
        and(
          eq(doctorServices.clinicId, clinicId),
          eq(doctorServices.active, true),
          eq(doctors.active, true),
          eq(clinicServices.active, true),
        ),
      );
  }

  listActiveDoctorServicesForDoctor(clinicId: string, doctorId: string) {
    return this.db
      .select({
        doctorServiceId: doctorServices.id,
        doctorId: doctors.id,
        doctorName: doctors.name,
        doctorActive: doctors.active,
        clinicServiceId: clinicServices.id,
      })
      .from(doctorServices)
      .innerJoin(
        doctors,
        and(eq(doctors.clinicId, doctorServices.clinicId), eq(doctors.id, doctorServices.doctorId)),
      )
      .innerJoin(
        clinicServices,
        and(
          eq(clinicServices.clinicId, doctorServices.clinicId),
          eq(clinicServices.id, doctorServices.clinicServiceId),
        ),
      )
      .where(
        and(
          eq(doctorServices.clinicId, clinicId),
          eq(doctorServices.doctorId, doctorId),
          eq(doctorServices.active, true),
          eq(clinicServices.active, true),
        ),
      );
  }

  findDoctorByNameFragment(clinicId: string, nameFragment: string) {
    const normalized = nameFragment.toLowerCase().replace(/^(dr\.?\s*|doctor\s+)/, '');
    return this.db
      .select()
      .from(doctors)
      .where(and(eq(doctors.clinicId, clinicId), eq(doctors.active, true)))
      .then((rows) => rows.filter((doctor) => doctor.name.toLowerCase().includes(normalized)));
  }

  isDoctorMappedToService(clinicId: string, doctorId: string, clinicServiceId: string) {
    return this.db
      .select({ id: doctorServices.id })
      .from(doctorServices)
      .where(
        and(
          eq(doctorServices.clinicId, clinicId),
          eq(doctorServices.doctorId, doctorId),
          eq(doctorServices.clinicServiceId, clinicServiceId),
          eq(doctorServices.active, true),
        ),
      )
      .limit(1);
  }

  listTemplates() {
    return this.db.select().from(messageTemplates);
  }

  findMessageTemplate(templateKey: string, languageCode: string) {
    return this.db
      .select()
      .from(messageTemplates)
      .where(
        and(
          eq(messageTemplates.templateKey, templateKey),
          eq(messageTemplates.languageCode, languageCode),
          eq(messageTemplates.active, true),
        ),
      )
      .limit(1);
  }

  findSupportedLanguage(languageCode: string) {
    return this.db
      .select()
      .from(supportedLanguages)
      .where(eq(supportedLanguages.languageCode, languageCode))
      .limit(1);
  }
}

export class UsersRepository {
  constructor(private readonly db: Database) {}

  findUserById(userId: string) {
    return this.db.select().from(users).where(eq(users.id, userId)).limit(1);
  }

  updatePasswordHash(
    userId: string,
    input: { hash: string; salt: string; expectedTemporaryPasswordVersion?: number },
  ) {
    return this.db
      .update(users)
      .set({
        passwordHash: input.hash,
        passwordSalt: input.salt,
        passwordChangeRequired: false,
        sessionVersion: sql`${users.sessionVersion} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(users.id, userId),
          eq(users.active, true),
          input.expectedTemporaryPasswordVersion === undefined
            ? undefined
            : and(
                eq(users.passwordChangeRequired, true),
                eq(users.sessionVersion, input.expectedTemporaryPasswordVersion),
              ),
        ),
      )
      .returning();
  }
}

export class PlatformRepository {
  constructor(private readonly db: Database) {}

  listClinics() {
    return this.db.select().from(clinics).orderBy(desc(clinics.createdAt));
  }

  findSubscriptionPlanByKey(planKey: string) {
    return this.db
      .select()
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.planKey, planKey))
      .limit(1);
  }

  private currentSubscriptionId(clinicId: string | SQLWrapper) {
    return this.db
      .select({ id: clinicSubscriptions.id })
      .from(clinicSubscriptions)
      .where(eq(clinicSubscriptions.clinicId, clinicId))
      .orderBy(desc(clinicSubscriptions.createdAt), desc(clinicSubscriptions.id))
      .limit(1);
  }

  findClinicSubscription(clinicId: string) {
    return this.db
      .select()
      .from(clinicSubscriptions)
      .where(eq(clinicSubscriptions.id, this.currentSubscriptionId(clinicId)));
  }

  findClinicSubscriptionWithPlan(clinicId: string) {
    return this.db
      .select({
        ...getTableColumns(clinicSubscriptions),
        planKey: subscriptionPlans.planKey,
        planName: subscriptionPlans.name,
        includedVoiceMinutes: subscriptionPlans.includedVoiceMinutes,
        timezone: clinics.timezone,
        clinicActive: clinics.active,
        clinicDeletedAt: clinics.deletedAt,
        deployment: {
          id: clinicAgentDeployments.deploymentId,
          orgId: clinicAgentDeployments.orgId,
          workspaceId: clinicAgentDeployments.workspaceId,
        },
      })
      .from(clinicSubscriptions)
      .innerJoin(clinics, eq(clinics.id, clinicSubscriptions.clinicId))
      .leftJoin(clinicAgentDeployments, eq(clinicAgentDeployments.clinicId, clinics.id))
      .leftJoin(subscriptionPlans, eq(subscriptionPlans.id, clinicSubscriptions.subscriptionPlanId))
      .where(eq(clinicSubscriptions.id, this.currentSubscriptionId(clinicId)));
  }

  findAgentQuota(clinicId: string) {
    return this.db
      .select({
        dailyAgentMinutesLimit: clinicSubscriptions.dailyAgentMinutesLimit,
        currentAgentMinutes: clinicSubscriptions.currentAgentMinutes,
        agentUsageOn: clinicSubscriptions.agentUsageOn,
        agentUsageDeploymentId: clinicSubscriptions.agentUsageDeploymentId,
        timezone: clinics.timezone,
        deploymentId: clinicAgentDeployments.deploymentId,
      })
      .from(clinicSubscriptions)
      .innerJoin(clinics, eq(clinics.id, clinicSubscriptions.clinicId))
      .leftJoin(clinicAgentDeployments, eq(clinicAgentDeployments.clinicId, clinics.id))
      .where(eq(clinicSubscriptions.id, this.currentSubscriptionId(clinicId)));
  }

  listClinicsDueForAgentUsage(now: Date, limit: number) {
    return this.db
      .select({ clinicId: clinics.id })
      .from(clinics)
      .innerJoin(clinicAgentDeployments, eq(clinicAgentDeployments.clinicId, clinics.id))
      .innerJoin(
        clinicSubscriptions,
        eq(clinicSubscriptions.id, this.currentSubscriptionId(clinics.id)),
      )
      .where(
        and(
          eq(clinics.active, true),
          isNull(clinics.deletedAt),
          isNotNull(clinicAgentDeployments.deploymentId),
          or(
            isNull(clinicSubscriptions.agentUsageSyncAfter),
            lte(clinicSubscriptions.agentUsageSyncAfter, now),
          ),
        ),
      )
      .orderBy(sql`${clinicSubscriptions.agentUsageSyncAfter} ASC NULLS FIRST`, clinics.id)
      .limit(limit);
  }

  private hasActiveVoiceDeployment(clinicId: string, deploymentId: string) {
    return sql`exists (
      select 1 from ${clinicAgentDeployments}
      join ${clinics} on ${clinics.id} = ${clinicAgentDeployments.clinicId}
      where ${clinicAgentDeployments.clinicId} = ${clinicId}
        and ${clinicAgentDeployments.deploymentId} = ${deploymentId}
        and ${clinics.active} = true and ${clinics.deletedAt} is null
    )`;
  }

  claimDailyAgentUsageRefresh(input: {
    clinicId: string;
    subscriptionId: string;
    deploymentId: string;
    now: Date;
    syncAfter: Date;
  }) {
    return this.db
      .update(clinicSubscriptions)
      .set({ agentUsageSyncAfter: input.syncAfter })
      .where(
        and(
          eq(clinicSubscriptions.id, input.subscriptionId),
          eq(clinicSubscriptions.id, this.currentSubscriptionId(input.clinicId)),
          this.hasActiveVoiceDeployment(input.clinicId, input.deploymentId),
          or(
            isNull(clinicSubscriptions.agentUsageSyncAfter),
            lte(clinicSubscriptions.agentUsageSyncAfter, input.now),
          ),
        ),
      )
      .returning({ id: clinicSubscriptions.id });
  }

  saveDailyAgentUsage(input: {
    clinicId: string;
    subscriptionId: string;
    deploymentId: string;
    appId: string;
    date: string;
    minutes: number;
    callCount: number;
    checkedAt: Date;
  }) {
    return this.db
      .update(clinicSubscriptions)
      .set({
        currentAgentMinutes: sql<number>`case
        when ${clinicSubscriptions.agentUsageOn} = ${input.date}
          and ${clinicSubscriptions.agentUsageDeploymentId} = ${input.deploymentId}
        then greatest(${clinicSubscriptions.currentAgentMinutes}, ${input.minutes})
        else ${input.minutes}
      end`,
        currentAgentCallCount: sql<number>`case
        when ${clinicSubscriptions.agentUsageOn} = ${input.date}
          and ${clinicSubscriptions.agentUsageDeploymentId} = ${input.deploymentId}
        then greatest(${clinicSubscriptions.currentAgentCallCount}, ${input.callCount})
        else ${input.callCount}
      end`,
        agentUsageOn: input.date,
        agentUsageDeploymentId: input.deploymentId,
        agentUsageAppId: input.appId,
        agentUsageCheckedAt: input.checkedAt,
      })
      .where(
        and(
          eq(clinicSubscriptions.id, input.subscriptionId),
          eq(clinicSubscriptions.id, this.currentSubscriptionId(input.clinicId)),
          or(
            isNull(clinicSubscriptions.agentUsageCheckedAt),
            lte(clinicSubscriptions.agentUsageCheckedAt, input.checkedAt),
          ),
          this.hasActiveVoiceDeployment(input.clinicId, input.deploymentId),
        ),
      )
      .returning();
  }

  listClinicLanguages(clinicId: string) {
    return this.db.select().from(clinicLanguages).where(eq(clinicLanguages.clinicId, clinicId));
  }

  listSupportedLanguages() {
    return this.db.select().from(supportedLanguages);
  }

  async replaceClinicLanguages(
    clinicId: string,
    defaultLanguageCode: string,
    languages: Array<{ languageCode: string; enabled: boolean }>,
  ) {
    return this.db.transaction(async (transaction) => {
      await transaction.delete(clinicLanguages).where(eq(clinicLanguages.clinicId, clinicId));
      if (languages.length === 0) {
        return [];
      }
      return transaction
        .insert(clinicLanguages)
        .values(
          languages.map((row) => ({
            clinicId,
            languageCode: row.languageCode,
            enabled: row.enabled,
            isDefault: row.languageCode === defaultLanguageCode,
          })),
        )
        .returning();
    });
  }

  findUsageForMonth(clinicId: string, billingMonth: string) {
    return this.db
      .select()
      .from(clinicUsageMonthly)
      .where(
        and(
          eq(clinicUsageMonthly.clinicId, clinicId),
          eq(clinicUsageMonthly.billingMonth, billingMonth),
        ),
      )
      .limit(1);
  }

  listSubscriptionPlans() {
    return this.db.select().from(subscriptionPlans);
  }

  updateClinicSubscription(
    clinicId: string,
    values: Partial<typeof clinicSubscriptions.$inferInsert>,
  ) {
    return this.db
      .update(clinicSubscriptions)
      .set({ ...values, updatedAt: new Date() })
      .where(eq(clinicSubscriptions.id, this.currentSubscriptionId(clinicId)))
      .returning();
  }

  updateClinic(clinicId: string, values: Partial<typeof clinics.$inferInsert>) {
    return this.db
      .update(clinics)
      .set(values)
      .where(and(eq(clinics.id, clinicId), isNull(clinics.deletedAt)))
      .returning();
  }
}

export function createRepositories(db: Database) {
  return {
    clinics: new ClinicsRepository(db),
    clinical: new ClinicalRepository(db),
    clinicalSetup: new ClinicalSetupRepository(db),
    users: new UsersRepository(db),
    auth: new AuthRepository(db),
    otp: new OtpRepository(db),
    platform: new PlatformRepository(db),
    doctors: new DoctorsRepository(db),
    patients: new PatientsRepository(db),
    slots: new SlotsRepository(db),
    conversationSessions: new ConversationSessionRepository(db),
    conversationMessages: new ConversationMessageRepository(db),
    messageIdempotency: new MessageIdempotencyRepository(db),
    appointmentLifecycle: new AppointmentLifecycleRepository(db),
    notification: new NotificationRepository(db),
    sarvamDeployments: new SarvamDeploymentRepository(db),
    whatsappNotifications: new WhatsAppNotificationRepository(db),
    platformOps: new PlatformOpsRepository(db),
    knowledge: new KnowledgeRepository(db),
    nluReview: new NluReviewRepository(db),
    reviewedExamples: new ReviewedExamplesRepository(db),
    voice: new VoiceRepository(db),
    callInbox: new CallInboxRepository(db),
    doctorActivity: new DoctorActivityRepository(db),
    portalActivity: new PortalActivityRepository(db),
  };
}

export type Repositories = ReturnType<typeof createRepositories>;
