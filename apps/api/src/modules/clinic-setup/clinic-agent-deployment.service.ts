import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  auditLogs,
  clinicSettings,
  createRepositories,
  DatabaseService,
  eq,
  type Database,
  type DatabaseConnection,
  type NotificationEventRow,
  type Repositories,
  type SarvamDeploymentOperation,
} from '@vaidya/db';
import { AppError, CLINIC_ACCOUNT_DELETED_EVENT, PLATFORM_OPERATIONS_EMAIL } from '@vaidya/shared';
import {
  SarvamDeploymentError,
  SarvamDeploymentProvider,
} from '../../common/adapters/sarvam-deployment.provider';
import { scheduleBackgroundWork } from '../../common/jobs/background-work';
import { getApiLogger } from '../../common/logger/logger.service';
import { DATABASE_CONNECTION } from '../database/database.module';
import { NotificationOutboxService } from '../notification/notification-outbox.service';
import { agentMinutesExhausted, ClinicSubscriptionService } from './clinic-subscription.service';

type Settings = typeof clinicSettings.$inferSelect;
type SettingsPatch = Partial<typeof clinicSettings.$inferInsert>;
type FinalizeSettings = (tx: Database) => Promise<void>;
type OperationPlan = {
  kind: 'operation';
  operation: SarvamDeploymentOperation;
  token: string;
  deploymentId: string | null;
  agentPhoneNumber: string | null;
  previousState: 'not_created' | 'active' | 'paused';
  previousCertain: boolean;
};
type Plan = OperationPlan | { kind: 'saved'; settings: Settings } | { kind: 'uncertain' };
const LEASE_MS = 60_000;
function busy(): AppError {
  return new AppError(
    'CONFLICT',
    'Another voice agent change is being processed. Please wait and try again.',
  );
}
function uncertain(
  reason: 'outcome_uncertain' | 'persistence_failed',
  retryable = false,
): AppError {
  return new AppError(
    'PROVIDER_FAILURE',
    'The voice agent deployment change could not be confirmed.',
    { provider: 'sarvam_deployment', reason, outcomeUncertain: true, retryable },
  );
}

/** HTTP calls never hold database locks; identity is retained before publishing Active. */
@Injectable()
export class ClinicAgentDeploymentService {
  private readonly repos: Repositories;
  private readonly logger = new Logger(ClinicAgentDeploymentService.name);
  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(DatabaseService) private readonly dbService: DatabaseService,
    @Inject(SarvamDeploymentProvider) private readonly provider: SarvamDeploymentProvider,
    @Inject(NotificationOutboxService) private readonly outbox: NotificationOutboxService,
    @Inject(ClinicSubscriptionService) private readonly subscriptions: ClinicSubscriptionService,
  ) {
    this.repos = createRepositories(connection.db);
  }

  async getVoiceUsageSnapshot(clinicId: string) {
    const { usage, refreshDue } = await this.subscriptions.getStoredVoiceUsage(clinicId);
    if (refreshDue) scheduleBackgroundWork(() => this.syncVoiceUsage(clinicId));
    return usage;
  }

  async syncVoiceUsage(clinicId: string): Promise<void> {
    let usage;
    try {
      usage = await this.subscriptions.refreshVoiceUsage(clinicId);
    } catch (error) {
      getApiLogger().warn('Clinic voice usage refresh failed', {
        event: 'clinic_voice_usage_sync_failed',
        clinic_id: clinicId,
        reason: error instanceof AppError ? (error.details.reason ?? error.code) : 'internal_error',
      });
      return;
    }
    if (usage?.agent_limit_reached) {
      try {
        await this.apply(clinicId, false, {}, null);
      } catch {
        this.logger.warn('Could not pause a voice agent after it used its daily minutes.');
      }
    }
  }

  scheduleDueVoiceUsage(): void {
    scheduleBackgroundWork(async () => {
      try {
        const deadline = Date.now() + 20_000;
        const due = await this.repos.platform.listClinicsDueForAgentUsage(new Date(), 30);
        for (let offset = 0; offset < due.length && Date.now() < deadline; offset += 2) {
          await Promise.all(
            due.slice(offset, offset + 2).map(({ clinicId }) => this.syncVoiceUsage(clinicId)),
          );
        }
      } catch {
        this.logger.warn('Could not check clinics due for a Sarvam usage refresh.');
      }
    });
  }

  async apply(
    clinicId: string,
    enabled: boolean,
    patch: SettingsPatch,
    actorUserId: string | null,
    finalize?: FinalizeSettings,
  ): Promise<Settings> {
    const clinic =
      enabled || actorUserId === null ? await this.dbService.findClinicById(clinicId) : null;
    if (enabled && clinic) {
      const [subscription] = await this.repos.platform.findClinicSubscription(clinicId);
      if (subscription?.dailyAgentMinutesLimit != null) {
        const deployment = await this.repos.sarvamDeployments.find(clinicId);
        if (
          deployment?.deploymentId &&
          !agentMinutesExhausted(subscription, clinic.timezone, deployment.deploymentId)
        ) {
          await this.subscriptions.refreshVoiceUsage(clinicId, true);
        }
      }
    }
    const plan = await this.prepare(
      clinicId,
      enabled,
      patch,
      actorUserId,
      clinic?.timezone,
      finalize,
    );
    if (plan.kind === 'saved') return plan.settings;
    if (plan.kind === 'uncertain') throw uncertain('outcome_uncertain');
    let confirmed = false;
    let createdId: string | null = null;
    try {
      if (plan.operation === 'create') {
        if (!clinic || !plan.agentPhoneNumber) throw new SarvamDeploymentError('invalid_input');
        const result = await this.provider.create({
          clinicName: clinic.name,
          clinicPhone: plan.agentPhoneNumber,
          timezone: clinic.timezone,
        });
        confirmed = true;
        createdId = result.deploymentId;
        const linked = await this.repos.sarvamDeployments.recordCreated({
          clinicId,
          token: plan.token,
          deploymentId: createdId,
        });
        if (!linked) throw busy();
      } else {
        if (!plan.deploymentId) throw new SarvamDeploymentError('invalid_input');
        await this.provider.setStatus(plan.deploymentId, plan.operation);
        confirmed = true;
      }
      return await this.dbService.withTransaction(async (tx) => {
        const current = await this.dbService.lockClinicSettings(clinicId, tx);
        const completed = await createRepositories(tx).sarvamDeployments.complete({
          clinicId,
          token: plan.token,
          state: enabled ? 'active' : 'paused',
        });
        if (!completed) throw busy();
        const settings = await this.saveSettings(
          tx,
          current,
          patch,
          enabled,
          actorUserId,
          plan.operation === 'create',
        );
        await finalize?.(tx);
        return settings;
      });
    } catch (error) {
      // Re-linking a known ID/token is safe; repeating a provider POST is not.
      if (createdId) {
        try {
          await this.repos.sarvamDeployments.recordCreated({
            clinicId,
            token: plan.token,
            deploymentId: createdId,
          });
        } catch {
          this.logger.warn('The created voice deployment identity could not be saved.');
        }
      }
      const known = error instanceof SarvamDeploymentError;
      const outcomeUncertain =
        confirmed || !known || error.outcomeUncertain || !plan.previousCertain;
      try {
        await this.repos.sarvamDeployments.fail({
          clinicId,
          token: plan.token,
          uncertain: outcomeUncertain,
          reason: known ? error.reason : confirmed ? 'persistence_failed' : 'operation_failed',
          previousState: plan.previousState,
        });
      } catch {
        this.logger.warn('Voice deployment recovery state could not be saved.');
      }
      if (known) throw error;
      if (error instanceof AppError && error.code === 'CONFLICT') throw error;
      if (confirmed) throw uncertain('persistence_failed', Boolean(createdId || plan.deploymentId));
      throw uncertain('outcome_uncertain', Boolean(plan.deploymentId));
    }
  }

  async deleteClinicAccount(clinicId: string, actorUserId: string): Promise<void> {
    const events: NotificationEventRow[] = [];
    await this.apply(clinicId, false, { answeringMode: 'off' }, actorUserId, async (tx) => {
      const clinic = await this.dbService.softDeleteClinicAccount(clinicId, actorUserId, tx);
      const event = await this.outbox.enqueue(
        {
          clinicId,
          eventType: CLINIC_ACCOUNT_DELETED_EVENT,
          recipientType: 'platform_admin',
          recipientEmail: PLATFORM_OPERATIONS_EMAIL,
          channel: 'email',
          templateKey: CLINIC_ACCOUNT_DELETED_EVENT,
          payload: {
            clinic_name: clinic.name,
            clinic_number: String(clinic.uniqueNumber),
            clinic_id: clinic.id,
            deleted_at: clinic.deletedAt.toISOString(),
          },
          deduplicationKey: CLINIC_ACCOUNT_DELETED_EVENT,
        },
        { db: tx, deferQueue: true },
      );
      if (!event) throw new AppError('INTERNAL_ERROR', 'Could not record the clinic deletion notice.');
      events.push(event);
    });
    scheduleBackgroundWork(() => this.outbox.dispatchCommitted(events));
  }

  private async prepare(
    clinicId: string,
    enabled: boolean,
    patch: SettingsPatch,
    actorUserId: string | null,
    timezone?: string,
    finalize?: FinalizeSettings,
  ): Promise<Plan> {
    return this.dbService.withTransaction(async (tx): Promise<Plan> => {
      const current = await this.dbService.lockClinicSettings(clinicId, tx);
      const repos = createRepositories(tx);
      const repository = repos.sarvamDeployments;
      const row = await repository.find(clinicId);
      if (timezone) {
        const [subscription] = await repos.platform.findClinicSubscription(clinicId);
        const exhausted = agentMinutesExhausted(subscription, timezone, row?.deploymentId ?? null);
        if (enabled && exhausted) {
          throw new AppError(
            'CONFLICT',
            'Daily call limit reached. Upgrade your plan to answer patient calls again.',
            {
              reason: 'agent_minutes_exhausted',
            },
          );
        }
        if (actorUserId === null && (!exhausted || !current.agentEnabled)) {
          return { kind: 'saved', settings: current };
        }
      }
      const now = Date.now();
      if (
        row?.operationToken &&
        (!row.operationExpiresAt || row.operationExpiresAt.getTime() > now)
      )
        throw busy();
      if (row && !row.deploymentId && (row.state === 'creating' || row.state === 'uncertain')) {
        if (row.operationToken && row.state === 'creating') {
          await repository.fail({
            clinicId,
            token: row.operationToken,
            uncertain: true,
            reason: 'operation_expired',
            previousState: 'not_created',
          });
        }
        return { kind: 'uncertain' };
      }
      const noDeploymentToPause =
        !enabled && (!row || (!row.deploymentId && row.state === 'not_created'));
      const alreadyInDesiredState =
        row?.deploymentId &&
        row.state === (enabled ? 'active' : 'paused') &&
        !row.operationToken;
      if (noDeploymentToPause || alreadyInDesiredState) {
        const settings = await this.saveSettings(tx, current, patch, enabled, actorUserId);
        await finalize?.(tx);
        return { kind: 'saved', settings };
      }
      if (row && !row.deploymentId && row.state !== 'not_created')
        throw uncertain('outcome_uncertain');
      if (enabled && !row?.deploymentId && !current.agentPhoneNumber) {
        throw new AppError('CONFLICT', 'Request an agent number before enabling the voice agent.', {
          reason: 'agent_number_required',
        });
      }
      const scope = this.provider.getScope();
      if (
        row &&
        (row.deploymentId || row.state !== 'not_created') &&
        (row.orgId !== scope.orgId || row.workspaceId !== scope.workspaceId)
      ) {
        throw new AppError(
          'CONFLICT',
          'This clinic is linked to a different Sarvam workspace. Check the deployment configuration before changing its status.',
        );
      }
      const operation: SarvamDeploymentOperation = row?.deploymentId
        ? enabled
          ? 'resume'
          : 'pause'
        : 'create';
      if (operation === 'create') this.provider.getConfiguration();
      const token = randomUUID();
      const claimed = await repository.claim({
        clinicId,
        orgId: scope.orgId,
        workspaceId: scope.workspaceId,
        operation,
        token,
        expiresAt: new Date(now + LEASE_MS),
      });
      if (!claimed) throw busy();
      return {
        kind: 'operation',
        operation,
        token,
        deploymentId: claimed.deploymentId,
        agentPhoneNumber: current.agentPhoneNumber,
        previousState: row?.deploymentId
          ? row.state === 'active' || row.state === 'paused'
            ? row.state
            : current.agentEnabled
              ? 'active'
              : 'paused'
          : 'not_created',
        previousCertain:
          !row ||
          (row.state === 'not_created' && !row.deploymentId) ||
          row.state === 'active' ||
          row.state === 'paused',
      };
    });
  }
  private async saveSettings(
    tx: Database,
    current: Settings,
    patch: SettingsPatch,
    enabled: boolean,
    actorUserId: string | null,
    created = false,
  ): Promise<Settings> {
    const [updated] = await tx
      .update(clinicSettings)
      .set({ ...patch, agentEnabled: enabled, updatedByUserId: actorUserId, updatedAt: new Date() })
      .where(eq(clinicSettings.clinicId, current.clinicId))
      .returning();
    if (!updated) throw new AppError('INTERNAL_ERROR', 'Failed to update clinic settings.');
    if (current.agentEnabled !== enabled || created) {
      await tx.insert(auditLogs).values({
        clinicId: current.clinicId,
        actorUserId,
        actorType: actorUserId ? 'clinic_admin' : 'system',
        eventType: enabled ? 'clinic.agent.enabled' : 'clinic.agent.disabled',
        entityType: 'clinic_settings',
        entityId: current.clinicId,
        oldValuesJson: { agent_enabled: current.agentEnabled },
        newValuesJson: { agent_enabled: enabled },
        source: 'clinic_settings',
      });
    }
    return updated;
  }
}
