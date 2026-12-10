import { createHash, randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { createRepositories, type DatabaseConnection, type Repositories } from '@vaidya/db';
import { z } from 'zod';
import { DATABASE_CONNECTION } from '../database/database.module';
import { EmailService } from '../email/email.service';
import { NotificationOutboxService } from './notification-outbox.service';

export type UserManagementEmailAction = 'login_created' | 'login_updated' | 'doctor_access_paused';
export type UserManagementEmailInput = {
  clinicId: string;
  actorUserId: string;
  membershipId: string;
  action: UserManagementEmailAction;
  changedFields?: string[];
  operationId?: string;
};
const SUMMARIES: Record<UserManagementEmailAction, string> = {
  login_created: 'A portal login was created.',
  login_updated: 'Portal login details were updated.',
  doctor_access_paused: 'Doctor login access was paused.',
};
const FIELD_LABELS: Record<string, string> = {
  login_name: 'Username',
  username: 'Username',
  password: 'Password',
  phone: 'Notification phone',
  notification_phone: 'Notification phone',
  notificationPhone: 'Notification phone',
  name: 'Display name',
};
const emailSchema = z.string().email().max(254);
function displayText(value: string | null | undefined, fallback: string): string {
  return (
    value
      ?.replace(/\p{Cc}/gu, ' ')
      .trim()
      .slice(0, 200) || fallback
  );
}

/** Explicit post-commit alerts; never serializes credential mutation inputs. */
@Injectable()
export class UserManagementEmailService {
  private readonly repos: Repositories;
  private readonly logger = new Logger(UserManagementEmailService.name);
  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(EmailService) private readonly email: EmailService,
    @Inject(NotificationOutboxService) private readonly outbox: NotificationOutboxService,
  ) {
    this.repos = createRepositories(connection.db);
  }

  async notify(input: UserManagementEmailInput): Promise<void> {
    if (!this.email.providerConfigured || !Object.hasOwn(SUMMARIES, input.action)) return;
    try {
      await this.prepare(input);
    } catch {
      this.logger.warn('User-management email notifications could not be prepared.');
    }
  }

  private async prepare(input: UserManagementEmailInput): Promise<void> {
    const [[clinic], rows] = await Promise.all([
      this.repos.clinics.findClinicById(input.clinicId),
      this.repos.auth.listClinicUsers(input.clinicId),
    ]);
    if (!clinic || clinic.id !== input.clinicId) return;
    const scoped = rows.filter(
      ({ membership, user }) =>
        membership.clinicId === input.clinicId &&
        membership.userId === user.id &&
        membership.deletedAt === null,
    );
    const admins = scoped.filter(
      ({ membership, user }) =>
        membership.role === 'clinic_admin' && membership.active && user.active,
    );
    const actor = admins.find(({ user }) => user.id === input.actorUserId);
    const target = scoped.find(({ membership }) => membership.id === input.membershipId);
    if (!actor || !target || !['clinic_admin', 'doctor'].includes(target.membership.role)) return;
    if (
      input.action === 'doctor_access_paused' &&
      (target.membership.role !== 'doctor' || target.membership.active)
    )
      return;
    const recipients = new Set<string>();
    for (const { user } of admins) {
      const email = user.email?.trim().toLowerCase();
      if (email && emailSchema.safeParse(email).success) recipients.add(email);
    }
    const changedFields = [
      ...new Set(
        (input.changedFields ?? []).flatMap((field) =>
          Object.hasOwn(FIELD_LABELS, field) ? [FIELD_LABELS[field]!] : [],
        ),
      ),
    ];
    const payload = {
      clinicName: displayText(clinic.name, 'Clinic'),
      actorName: displayText(actor.user.name, 'Clinic admin'),
      actorRole: 'clinic_admin',
      summary: SUMMARIES[input.action],
      occurredAt: new Date().toISOString(),
      targetName: displayText(
        target.user.name,
        target.membership.role === 'doctor' ? 'Doctor' : 'Clinic admin',
      ),
      targetUsername: displayText(target.user.username, 'Not set'),
      targetRole: target.membership.role,
      changedFields,
    };
    const operationId = input.operationId?.trim() || randomUUID();
    for (const recipientEmail of recipients) {
      const digest = createHash('sha256')
        .update(
          JSON.stringify([
            input.clinicId,
            operationId,
            input.membershipId,
            input.action,
            recipientEmail,
          ]),
        )
        .digest('hex');
      try {
        await this.outbox.enqueue({
          clinicId: input.clinicId,
          eventType: 'clinic.user_management_updated',
          recipientType: 'clinic_admin',
          recipientEmail,
          channel: 'email',
          templateKey: 'clinic.user_management_updated',
          payload,
          deduplicationKey: `clinic.user_management_updated:${digest}`,
        });
      } catch {
        this.logger.warn('A user-management email notification could not be queued.');
      }
    }
  }
}
