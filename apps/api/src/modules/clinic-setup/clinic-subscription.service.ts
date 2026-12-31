import { Inject, Injectable } from '@nestjs/common';

import { createRepositories, type clinicSubscriptions, type Repositories } from '@vaidya/db';
import {
  AppError,
  CLINIC_SUBSCRIPTION_PLANS,
  CLINIC_SUBSCRIPTION_UPGRADE_EVENT,
  DEFAULT_CLINIC_TIMEZONE,
  PLATFORM_OPERATIONS_EMAIL,
  clinicPlanLimitsSchema,
  clinicSubscriptionPlanSchema,
  type ClinicDailyVoiceUsageResponse,
  type ClinicSubscriptionUpgradeRequest,
  type PlatformSubscriptionChangeInput,
  type ReplaceClinicLanguagesInput,
} from '@vaidya/shared';

import { SarvamDeploymentProvider } from '../../common/adapters/sarvam-deployment.provider';
import { getApiLogger } from '../../common/logger/logger.service';
import {
  activityDateInTimezone,
  activityDateStart,
  nextActivityDate,
} from '../audit/doctor-activity.time';
import { DATABASE_CONNECTION } from '../database/database.module';
import { NotificationOutboxService } from '../notification/notification-outbox.service';
import type { DatabaseConnection } from '@vaidya/db';

const USAGE_PLAN_STATUSES = new Set(['active', 'trialing', 'manual_free']);
const AGENT_USAGE_REFRESH_MS = 60_000;
type ClinicSubscription = typeof clinicSubscriptions.$inferSelect;
type AgentUsage = Pick<
  ClinicSubscription,
  'agentUsageOn' | 'agentUsageDeploymentId' | 'currentAgentMinutes'
>;

function currentAgentMinutes(subscription: AgentUsage, date: string, deploymentId: string | null) {
  return subscription.agentUsageOn === date && subscription.agentUsageDeploymentId === deploymentId
    ? subscription.currentAgentMinutes
    : 0;
}

export function agentMinutesExhausted(
  subscription: (AgentUsage & Pick<ClinicSubscription, 'dailyAgentMinutesLimit'>) | undefined,
  timezone: string,
  deploymentId: string | null,
): boolean {
  if (subscription?.dailyAgentMinutesLimit == null) return false;
  const date = activityDateInTimezone(new Date(), timezone);
  return (
    currentAgentMinutes(subscription, date, deploymentId) >= subscription.dailyAgentMinutesLimit
  );
}

@Injectable()
export class ClinicSubscriptionService {
  private readonly repos: Repositories;

  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(SarvamDeploymentProvider) private readonly sarvam: SarvamDeploymentProvider,
    @Inject(NotificationOutboxService) private readonly outbox: NotificationOutboxService,
  ) {
    this.repos = createRepositories(connection.db);
  }

  private async readPlan(clinicId: string) {
    const [subscription] = await this.repos.platform.findClinicSubscriptionWithPlan(clinicId);
    if (!subscription) {
      throw new AppError('NOT_FOUND', 'Clinic subscription not found.');
    }

    const snapshot =
      subscription.planSnapshotJson && typeof subscription.planSnapshotJson === 'object'
        ? (subscription.planSnapshotJson as Record<string, unknown>)
        : {};
    const includedMinutes = Number(
      snapshot.included_voice_minutes ?? subscription.includedVoiceMinutes ?? 0,
    );

    return {
      subscription,
      snapshot,
      details: {
        plan_key:
          subscription.subscriptionPlan ??
          String(snapshot.plan_key ?? subscription.planKey ?? 'unknown'),
        plan_name: subscription.subscriptionPlan
          ? CLINIC_SUBSCRIPTION_PLANS[subscription.subscriptionPlan].name
          : String(snapshot.name ?? subscription.planName ?? 'Plan'),
        subscription_plan: subscription.subscriptionPlan ?? null,
        limits: subscription.subscriptionPlan
          ? clinicPlanLimitsSchema.parse({
              doctor_login_limit: subscription.doctorLoginLimit,
              daily_agent_minutes_limit: subscription.dailyAgentMinutesLimit,
              activity_log_visible_days: subscription.activityLogVisibleDays,
            })
          : null,
        status: subscription.status,
        included_voice_minutes:
          Number.isSafeInteger(includedMinutes) && includedMinutes > 0 ? includedMinutes : 0,
      },
    };
  }

  async getSubscription(clinicId: string) {
    const [{ snapshot, details }, [settings]] = await Promise.all([
      this.readPlan(clinicId),
      this.repos.clinics.findClinicSettings(clinicId),
    ]);

    return {
      ...details,
      max_concurrent_calls: settings?.maxConcurrentCalls ?? 1,
      recording_retention_days: settings?.recordingRetentionDays ?? 10,
      transcript_retention_days: settings?.transcriptRetentionDays ?? 30,
      trial_end: typeof snapshot.trial_end === 'string' ? snapshot.trial_end : null,
      notes: typeof snapshot.notes === 'string' ? snapshot.notes : null,
    };
  }

  async requestUpgrade(
    clinicId: string,
    requesterId: string,
    input: ClinicSubscriptionUpgradeRequest,
  ) {
    const [[clinic], { details }, [requester]] = await Promise.all([
      this.repos.clinics.findClinicById(clinicId),
      this.readPlan(clinicId),
      this.repos.auth.findUserById(requesterId),
    ]);
    if (!clinic) throw new AppError('CLINIC_NOT_FOUND', 'Clinic not found.');

    const event = await this.outbox.enqueue({
      clinicId,
      eventType: CLINIC_SUBSCRIPTION_UPGRADE_EVENT,
      recipientType: 'platform_admin',
      recipientEmail: PLATFORM_OPERATIONS_EMAIL,
      channel: 'email',
      templateKey: CLINIC_SUBSCRIPTION_UPGRADE_EVENT,
      deduplicationKey: `${CLINIC_SUBSCRIPTION_UPGRADE_EVENT}:${input.request_id}`,
      payload: {
        clinic_name: clinic.name,
        clinic_number: String(clinic.uniqueNumber),
        current_plan: details.plan_name,
        ...(details.limits
          ? { daily_agent_minutes_limit: String(details.limits.daily_agent_minutes_limit) }
          : {}),
        requested_plan: input.requested_plan,
        requester_name: requester?.name,
        requester_email: requester?.email,
      },
    });
    if (!event) {
      throw new AppError('INTERNAL_ERROR', 'Could not submit the upgrade request.');
    }
    return { submitted: true };
  }

  async getCurrentMonthUsage(clinicId: string) {
    const now = new Date();
    const month = now.toISOString().slice(0, 7);
    const monthStart = new Date(`${month}-01T00:00:00.000Z`);
    const [{ details }, [usage], recordedSeconds] = await Promise.all([
      this.readPlan(clinicId),
      this.repos.platform.findUsageForMonth(clinicId, `${month}-01`),
      this.repos.voice.sumCallDurationSeconds(clinicId, monthStart, now),
    ]);

    // Both sources represent cumulative usage for the same month.
    const monthlySeconds = Math.round(Number(usage?.voiceMinutesUsed ?? 0) * 60);
    const usedSeconds = Math.max(
      recordedSeconds,
      Number.isFinite(monthlySeconds) ? monthlySeconds : 0,
    );
    return {
      month,
      plan_name: details.plan_name,
      subscription_status: details.status,
      used_voice_minutes: Math.floor(usedSeconds / 60),
      included_voice_minutes: details.included_voice_minutes,
      remaining_voice_seconds: Math.max(0, details.included_voice_minutes * 60 - usedSeconds),
      voice_call_count: usage?.voiceCallCount ?? 0,
    };
  }

  private async readDailyVoiceUsage(clinicId: string) {
    const plan = await this.readPlan(clinicId);
    const { subscription } = plan;
    const timezone = subscription.timezone ?? DEFAULT_CLINIC_TIMEZONE;
    const checkedAt = new Date();
    const date = activityDateInTimezone(checkedAt, timezone);
    const deployment =
      subscription.clinicActive && !subscription.clinicDeletedAt ? subscription.deployment : null;
    return { ...plan, timezone, checkedAt, date, deployment };
  }

  private presentDailyVoiceUsage(
    context: Awaited<ReturnType<ClinicSubscriptionService['readDailyVoiceUsage']>>,
    saved: ClinicSubscription = context.subscription,
  ): ClinicDailyVoiceUsageResponse | null {
    const { details, date, timezone, deployment } = context;
    const limit = saved.dailyAgentMinutesLimit ?? details.included_voice_minutes;
    const deploymentId = deployment?.id ?? null;
    if (
      (saved.dailyAgentMinutesLimit == null &&
        (!USAGE_PLAN_STATUSES.has(details.status) || limit <= 0)) ||
      (!deploymentId && limit > 0)
    ) {
      return null;
    }

    const usedMinutes = currentAgentMinutes(saved, date, deploymentId);
    const current = saved.agentUsageOn === date && saved.agentUsageDeploymentId === deploymentId;
    return {
      date,
      reset_at: activityDateStart(nextActivityDate(date), timezone).toISOString(),
      plan_name: saved.subscriptionPlan
        ? CLINIC_SUBSCRIPTION_PLANS[saved.subscriptionPlan].name
        : details.plan_name,
      included_voice_minutes: limit,
      used_voice_seconds: usedMinutes * 60,
      call_count: current ? saved.currentAgentCallCount ?? null : null,
      synced_at: current ? saved.agentUsageCheckedAt?.toISOString() ?? null : null,
      agent_limit_reached: saved.dailyAgentMinutesLimit != null && usedMinutes >= limit,
    };
  }

  async getStoredVoiceUsage(clinicId: string) {
    const context = await this.readDailyVoiceUsage(clinicId);
    const { subscription, deployment, checkedAt } = context;
    return {
      usage: this.presentDailyVoiceUsage(context),
      refreshDue: Boolean(
        deployment?.id &&
        (!subscription.agentUsageSyncAfter || subscription.agentUsageSyncAfter <= checkedAt),
      ),
    };
  }

  async refreshVoiceUsage(clinicId: string, verifyBeforeEnable = false) {
    const context = await this.readDailyVoiceUsage(clinicId);
    const { subscription, deployment, checkedAt, date, timezone } = context;
    if (!deployment?.id) return this.presentDailyVoiceUsage(context);
    const deploymentId = deployment.id;
    if (!verifyBeforeEnable) {
      if (subscription.agentUsageSyncAfter && subscription.agentUsageSyncAfter > checkedAt) {
        return this.presentDailyVoiceUsage(context);
      }
      const [claimed] = await this.repos.platform.claimDailyAgentUsageRefresh({
        clinicId,
        subscriptionId: subscription.id,
        deploymentId,
        now: checkedAt,
        syncAfter: new Date(checkedAt.getTime() + AGENT_USAGE_REFRESH_MS),
      });
      if (!claimed) return this.presentDailyVoiceUsage(context);
    }

    const start = activityDateStart(date, timezone);
    const resetAt = activityDateStart(nextActivityDate(date), timezone);
    const totals = await this.sarvam.getInteractionUsage({
      orgId: deployment.orgId,
      workspaceId: deployment.workspaceId,
      deploymentId,
      appId:
        subscription.agentUsageDeploymentId === deploymentId ? subscription.agentUsageAppId : null,
      start,
      end: new Date(
        verifyBeforeEnable
          ? Math.max(start.getTime() + 1, checkedAt.getTime())
          : resetAt.getTime() - 1,
      ),
    });
    const [saved] = await this.repos.platform.saveDailyAgentUsage({
      clinicId,
      subscriptionId: subscription.id,
      deploymentId,
      appId: totals.appId,
      date,
      minutes: totals.durationSeconds / 60,
      callCount: totals.callCount,
      checkedAt,
    });
    if (!saved) return (await this.getStoredVoiceUsage(clinicId)).usage;
    getApiLogger().info('Clinic voice usage saved', {
      event: 'clinic_voice_usage_synced',
      clinic_id: clinicId,
      usage_date: date,
      call_count: totals.callCount,
    });
    return this.presentDailyVoiceUsage(context, saved);
  }

  async listSupportedLanguages() {
    const rows = await this.repos.platform.listSupportedLanguages();
    return rows.map((row) => ({
      language_code: row.languageCode,
      display_name: row.displayName,
      enabled_platform_wide: row.enabledPlatformWide,
    }));
  }

  async getClinicLanguages(clinicId: string) {
    const rows = await this.repos.platform.listClinicLanguages(clinicId);
    const defaultRow = rows.find((row) => row.isDefault) ?? rows[0];
    return {
      default_language_code: defaultRow?.languageCode ?? 'ta_tanglish',
      languages: rows.map((row) => ({
        language_code: row.languageCode,
        enabled: row.enabled,
        is_default: row.isDefault,
      })),
    };
  }

  async replaceClinicLanguages(clinicId: string, input: ReplaceClinicLanguagesInput) {
    const supportedLanguages = await this.repos.platform.listSupportedLanguages();
    const enabledLanguageCodes = new Set(
      supportedLanguages
        .filter((language) => language.enabledPlatformWide)
        .map((language) => language.languageCode),
    );

    for (const language of input.languages) {
      if (!enabledLanguageCodes.has(language.language_code)) {
        throw new AppError('VALIDATION_ERROR', `Unsupported language: ${language.language_code}`);
      }
    }

    const rows = await this.repos.platform.replaceClinicLanguages(
      clinicId,
      input.default_language_code,
      input.languages.map((row) => ({
        languageCode: row.language_code,
        enabled: row.enabled,
      })),
    );

    return {
      default_language_code: input.default_language_code,
      languages: rows.map((row) => ({
        language_code: row.languageCode,
        enabled: row.enabled,
        is_default: row.isDefault,
      })),
    };
  }

  async listSubscriptionPlans() {
    const rows = await this.repos.platform.listSubscriptionPlans();
    const managedPlans = Object.entries(CLINIC_SUBSCRIPTION_PLANS).map(([key, plan]) => ({
      plan_key: key,
      name: plan.name,
      included_voice_minutes:
        'daily_agent_minutes_limit' in plan ? plan.daily_agent_minutes_limit : 0,
      active: true,
    }));
    return [
      ...managedPlans,
      ...rows
        .filter((row) => !clinicSubscriptionPlanSchema.safeParse(row.planKey).success)
        .map((row) => ({
          plan_key: row.planKey,
          name: row.name,
          included_voice_minutes: row.includedVoiceMinutes,
          active: row.active,
        })),
    ];
  }

  async changeClinicSubscription(clinicId: string, input: PlatformSubscriptionChangeInput) {
    const managed = clinicSubscriptionPlanSchema.safeParse(input.plan_key);
    const status = input.status === 'canceled' ? 'cancelled' : input.status;
    if (managed.success) {
      const key = managed.data;
      const limits = key === 'custom' ? input.limits : CLINIC_SUBSCRIPTION_PLANS[key];
      if (!limits) throw new AppError('VALIDATION_ERROR', 'Enter the limits for the custom plan.');
      const { snapshot } = await this.readPlan(clinicId);
      const [updated] = await this.repos.platform.updateClinicSubscription(clinicId, {
        subscriptionPlan: key,
        status,
        doctorLoginLimit: limits.doctor_login_limit,
        dailyAgentMinutesLimit: limits.daily_agent_minutes_limit,
        activityLogVisibleDays: limits.activity_log_visible_days,
        planSnapshotJson: {
          ...snapshot,
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          ...(input.trial_end !== undefined ? { trial_end: input.trial_end } : {}),
        },
      });
      if (!updated) throw new AppError('NOT_FOUND', 'Clinic subscription not found.');
      return {
        subscription: {
          plan_key: key,
          plan_name: CLINIC_SUBSCRIPTION_PLANS[key].name,
          status: updated.status,
        },
      };
    }

    const [plan] = await this.repos.platform.findSubscriptionPlanByKey(input.plan_key);
    if (!plan) {
      throw new AppError('VALIDATION_ERROR', 'Subscription plan not found.');
    }

    const [updated] = await this.repos.platform.updateClinicSubscription(clinicId, {
      subscriptionPlanId: plan.id,
      status,
      subscriptionPlan: null,
      doctorLoginLimit: null,
      dailyAgentMinutesLimit: null,
      activityLogVisibleDays: null,
      planSnapshotJson: {
        plan_key: plan.planKey,
        name: plan.name,
        included_voice_minutes: plan.includedVoiceMinutes,
        ...(input.notes ? { notes: input.notes } : {}),
        ...(input.trial_end ? { trial_end: input.trial_end } : {}),
      },
    });

    if (!updated) {
      throw new AppError('NOT_FOUND', 'Clinic subscription not found.');
    }

    return {
      subscription: {
        plan_key: plan.planKey,
        plan_name: plan.name,
        status: updated.status,
      },
    };
  }
}
