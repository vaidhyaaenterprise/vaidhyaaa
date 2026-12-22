import { Inject, Injectable } from '@nestjs/common';
import {
  auditLogs,
  clinicSettings,
  createRepositories,
  DatabaseService,
  eq,
  type DatabaseConnection,
  type NotificationEventRow,
  type Repositories,
} from '@vaidya/db';
import { AppError, type AgentNumberStatus } from '@vaidya/shared';

import { scheduleBackgroundWork } from '../../common/jobs/background-work';
import { DATABASE_CONNECTION } from '../database/database.module';
import { NotificationOutboxService } from '../notification/notification-outbox.service';

const REQUEST_RECIPIENT = 'vaidhyaaenterprise@gmail.com';
type Settings = typeof clinicSettings.$inferSelect;

@Injectable()
export class ClinicAgentNumberService {
  private readonly repos: Repositories;

  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(NotificationOutboxService) private readonly outbox: NotificationOutboxService,
  ) {
    this.repos = createRepositories(connection.db);
  }

  async status(settings: Settings): Promise<AgentNumberStatus> {
    const linked =
      !settings.agentPhoneNumber &&
      (await this.repos.sarvamDeployments.find(settings.clinicId))?.deploymentId;
    return {
      agent_phone_number: settings.agentPhoneNumber,
      agent_number_requested_at: settings.agentNumberRequestedAt?.toISOString() ?? null,
      agent_number_required: !settings.agentPhoneNumber && !linked,
    };
  }

  async request(clinicId: string, actorUserId: string): Promise<Settings> {
    const clinic = await this.db.findClinicById(clinicId);
    const { settings, event } = await this.db.withTransaction(async (tx) => {
      const current = await this.db.lockClinicSettings(clinicId, tx);
      const repos = createRepositories(tx);
      if (
        current.agentPhoneNumber ||
        current.agentNumberRequestedAt ||
        (await repos.sarvamDeployments.find(clinicId))?.deploymentId
      ) {
        return { settings: current, event: null };
      }

      const [requester] = await repos.auth.findUserById(actorUserId);
      const event = await this.outbox.enqueue(
        {
          clinicId,
          eventType: 'clinic.agent_number_requested',
          recipientType: 'platform_admin',
          recipientEmail: REQUEST_RECIPIENT,
          channel: 'email',
          templateKey: 'clinic.agent_number_requested',
          payload: {
            clinic_name: clinic.name,
            clinic_number: String(clinic.uniqueNumber),
            clinic_id: clinic.id,
            requester_email: requester?.email,
          },
          deduplicationKey: 'clinic.agent_number_requested',
        },
        { db: tx, deferQueue: true },
      );
      if (!event)
        throw new AppError('INTERNAL_ERROR', 'Could not submit the agent number request.');

      const now = new Date();
      const [settings] = await tx
        .update(clinicSettings)
        .set({ agentNumberRequestedAt: now, updatedByUserId: actorUserId, updatedAt: now })
        .where(eq(clinicSettings.clinicId, clinicId))
        .returning();
      if (!settings) throw new AppError('INTERNAL_ERROR', 'Could not save the number request.');
      return { settings, event };
    });
    if (event) this.dispatch([event]);
    return settings;
  }

  async assign(clinicId: string, phone: string, actorUserId: string): Promise<AgentNumberStatus> {
    const clinic = await this.db.findClinicById(clinicId);
    const { settings, events } = await this.db
      .withTransaction(async (tx) => {
        const current = await this.db.lockClinicSettings(clinicId, tx);
        if (current.agentPhoneNumber === phone) return { settings: current, events: [] };
        const repos = createRepositories(tx);
        const deployment = await repos.sarvamDeployments.find(clinicId);
        if (
          deployment?.operationToken ||
          deployment?.state === 'uncertain' ||
          (deployment?.deploymentId && current.agentPhoneNumber)
        ) {
          throw new AppError(
            'CONFLICT',
            'The number is linked to a deployment. Contact support to change it.',
          );
        }

        const now = new Date();
        const [settings] = await tx
          .update(clinicSettings)
          .set({ agentPhoneNumber: phone, updatedByUserId: actorUserId, updatedAt: now })
          .where(eq(clinicSettings.clinicId, clinicId))
          .returning();
        if (!settings) throw new AppError('INTERNAL_ERROR', 'Could not save the agent number.');
        await tx.insert(auditLogs).values({
          clinicId,
          actorUserId,
          actorType: 'platform_admin',
          eventType: 'platform.agent_number_assigned',
          entityType: 'clinic_settings',
          entityId: clinicId,
          oldValuesJson: { agent_phone_number: current.agentPhoneNumber },
          newValuesJson: { agent_phone_number: phone },
        });

        const admins = (await repos.auth.listClinicUsers(clinicId)).filter(
          ({ membership, user }) =>
            membership.role === 'clinic_admin' &&
            membership.active &&
            user.active &&
            user.email?.trim(),
        );
        const events: NotificationEventRow[] = [];
        for (const { user } of admins) {
          const event = await this.outbox.enqueue(
            {
              clinicId,
              eventType: 'clinic.agent_number_assigned',
              recipientType: 'clinic_admin',
              recipientEmail: user.email!.trim(),
              channel: 'email',
              templateKey: 'clinic.agent_number_assigned',
              payload: { clinic_name: clinic.name, agent_phone_number: phone },
              deduplicationKey: `clinic.agent_number_assigned:${now.toISOString()}:${user.id}`,
            },
            { db: tx, deferQueue: true },
          );
          if (event) events.push(event);
        }
        return { settings, events };
      })
      .catch((error: unknown) => {
        const conflict = error as { code?: string; constraint_name?: string } | null;
        if (
          conflict?.code === '23505' &&
          conflict.constraint_name === 'clinic_settings_agent_phone_number_key'
        ) {
          throw new AppError(
            'CONFLICT',
            'This agent number is already assigned to another clinic.',
          );
        }
        throw error;
      });
    this.dispatch(events);
    return this.status(settings);
  }

  private dispatch(events: readonly NotificationEventRow[]) {
    if (events.length) scheduleBackgroundWork(() => this.outbox.dispatchCommitted(events));
  }
}
