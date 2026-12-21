import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';

import {
  createRepositories,
  type Database,
  type NotificationEventRow,
  type Repositories,
} from '@vaidya/db';
import {
  ADAPTER_TOKENS,
  JOB_QUEUE_MAP,
  JOB_TYPES,
  type NotificationChannel,
  type NotificationEventType,
  type NotificationRecipientType,
  type QueueService,
} from '@vaidya/shared';

import type { DatabaseConnection } from '@vaidya/db';

import { DATABASE_CONNECTION } from '../database/database.module';
import { scheduleBackgroundWork } from '../../common/jobs/background-work';
import {
  WHATSAPP_TEMPLATE_KEYS,
  type WhatsAppTemplateKey,
} from '../../common/adapters/whatsapp-message-templates';

export type OutboxNotificationInput = {
  clinicId: string;
  eventType: NotificationEventType | string;
  recipientType: NotificationRecipientType;
  recipientPhone?: string | null;
  recipientEmail?: string | null;
  channel: NotificationChannel;
  templateKey: string;
  payload: Record<string, unknown>;
  deduplicationKey?: string | null;
  languageCode?: string | null;
  scheduledAt?: Date;
  maxAttempts?: number;
};

@Injectable()
export class NotificationOutboxService implements OnModuleDestroy {
  private readonly repos: Repositories;
  private readonly logger = new Logger(NotificationOutboxService.name);
  private recoveryTimer: ReturnType<typeof setInterval> | undefined;
  private recovering = false;

  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(ADAPTER_TOKENS.QueueService) private readonly queueService: QueueService,
  ) {
    this.repos = createRepositories(connection.db);
  }

  async enqueue(
    input: OutboxNotificationInput,
    options: { db?: Database; deferQueue?: boolean } = {},
  ) {
    if (
      input.channel === 'whatsapp' &&
      (!WHATSAPP_TEMPLATE_KEYS.includes(input.templateKey as WhatsAppTemplateKey) ||
        input.templateKey === 'whatsapp.otp')
    )
      return null;
    const [event] = await this.repos.notification.insertWithDedup(
      {
        clinicId: input.clinicId,
        eventType: input.eventType,
        recipientType: input.recipientType,
        recipientPhone: input.recipientPhone ?? null,
        recipientEmail: input.recipientEmail ?? null,
        channel: input.channel,
        templateKey: input.templateKey,
        payloadJson: input.payload,
        deduplicationKey: input.deduplicationKey ?? null,
        status: 'pending',
        attemptCount: 0,
        maxAttempts: input.maxAttempts ?? 3,
        scheduledAt: input.scheduledAt ?? new Date(),
        ...(input.languageCode ? { languageCode: input.languageCode } : {}),
      },
      options.db,
    );

    if (!event) {
      return null;
    }

    if (!options.deferQueue) {
      // Recover durable events left by earlier requests without delaying this save.
      scheduleBackgroundWork(async () => {
        try {
          await this.queueEvent(event, input.templateKey);
          await this.recoverPending();
        } catch {
          this.logger.warn(
            'Notification recovery failed; persisted events remain available for retry.',
          );
        }
      });
    }
    return event;
  }

  private async queueEvent(event: NotificationEventRow, fallbackTemplate = 'notification.generic') {
    if (
      event.status === 'sent' ||
      event.status === 'cancelled' ||
      event.status === 'uncertain' ||
      event.status === 'processing'
    ) {
      return;
    }
    if (
      event.channel === 'whatsapp' &&
      (!WHATSAPP_TEMPLATE_KEYS.includes(event.templateKey as WhatsAppTemplateKey) ||
        event.templateKey === 'whatsapp.otp')
    ) {
      await this.repos.notification.markCancelled(
        event.clinicId,
        event.id,
        'outside_whatsapp_notification_matrix',
      );
      return;
    }

    const recipient =
      (event.channel === 'email' ? event.recipientEmail : event.recipientPhone) ??
      (event.recipientType === 'clinic_admin' ? 'clinic_admin' : 'unknown');

    await this.queueService.enqueue({
      queue: JOB_QUEUE_MAP[JOB_TYPES.SEND_NOTIFICATION],
      jobType: JOB_TYPES.SEND_NOTIFICATION,
      // BullMQ rejects colons. The revision also permits a failed event to be
      // retried while a previous completed queue job is retained for inspection.
      jobId: `notification-${event.id}-${event.attemptCount}-${event.updatedAt.getTime()}`,
      clinicId: event.clinicId,
      payload: {
        clinic_id: event.clinicId,
        notification_event_id: event.id,
        channel: event.channel,
        recipient,
        template_key: event.templateKey ?? fallbackTemplate,
        payload: (event.payloadJson ?? {}) as Record<string, unknown>,
      },
    });
  }

  async dispatchCommitted(events: readonly NotificationEventRow[]) {
    const results = await Promise.allSettled(events.map((event) => this.queueEvent(event)));
    const failed = results.filter((result) => result.status === 'rejected').length;
    return { queued: results.length - failed, failed };
  }

  async recoverPending(limit = 25): Promise<{ queued: number; failed: number }> {
    if (this.recovering) return { queued: 0, failed: 0 };
    this.recovering = true;
    const startedAt = performance.now();
    try {
      await this.repos.notification.releaseStaleProcessing(new Date(Date.now() - 120_000));
      await this.repos.notification.releaseStaleWhatsAppProcessing(new Date(Date.now() - 120_000));
      const events = await this.repos.notification.listPendingDue(
        Math.min(100, Math.max(1, limit)),
      );
      const counts = await this.dispatchCommitted(events);
      if (counts.queued || counts.failed) {
        const message = JSON.stringify({
          event: 'notification_outbox_recovered',
          queued: counts.queued,
          failed: counts.failed,
          execution_time: Math.max(0, performance.now() - startedAt),
        });
        if (counts.failed) this.logger.warn(message);
        else this.logger.log(message);
      }
      return counts;
    } finally {
      this.recovering = false;
    }
  }

  startWorker(): void {
    if (this.recoveryTimer) return;
    const recover = () => {
      void this.recoverPending().catch(() => {
        this.logger.warn('Pending notification recovery failed; the worker will retry.');
      });
    };
    recover();
    this.recoveryTimer = setInterval(recover, 5_000);
    this.recoveryTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.recoveryTimer) clearInterval(this.recoveryTimer);
    this.recoveryTimer = undefined;
  }

  async notifyPatientAppointmentConfirmed(input: {
    clinicId: string;
    appointmentId: string;
    patientPhone: string;
    payload?: Record<string, unknown>;
  }) {
    return this.enqueue({
      clinicId: input.clinicId,
      eventType: 'appointment.confirmed',
      recipientType: 'patient',
      recipientPhone: input.patientPhone,
      channel: 'whatsapp',
      templateKey: 'booking.created_confirmed',
      payload: {
        appointment_id: input.appointmentId,
        ...input.payload,
      },
      deduplicationKey: `appointment.confirmed:${input.appointmentId}`,
    });
  }

  async notifyPatientAppointmentCancelled(input: {
    clinicId: string;
    appointmentId: string;
    patientPhone: string;
    payload?: Record<string, unknown>;
  }) {
    return this.enqueue({
      clinicId: input.clinicId,
      eventType: 'appointment.cancelled',
      recipientType: 'patient',
      recipientPhone: input.patientPhone,
      channel: 'whatsapp',
      templateKey: 'appointment.cancelled_patient',
      payload: {
        appointment_id: input.appointmentId,
        ...input.payload,
      },
      deduplicationKey: `appointment.cancelled.patient:${input.appointmentId}`,
    });
  }

  async notifyPatientAppointmentRescheduled(input: {
    clinicId: string;
    appointmentId: string;
    patientPhone: string;
    payload?: Record<string, unknown>;
  }) {
    return this.enqueue({
      clinicId: input.clinicId,
      eventType: 'appointment.rescheduled',
      recipientType: 'patient',
      recipientPhone: input.patientPhone,
      channel: 'whatsapp',
      templateKey: 'appointment.time_changed_patient',
      payload: {
        appointment_id: input.appointmentId,
        ...input.payload,
      },
      deduplicationKey: `appointment.rescheduled:${input.appointmentId}:${String(input.payload?.appointment_start ?? '')}`,
    });
  }

  async notifyStaffPendingAppointment(input: {
    clinicId: string;
    appointmentId: string;
    fallbackPhone: string | null;
    channel: NotificationChannel;
    payload?: Record<string, unknown>;
  }) {
    if (!input.fallbackPhone) {
      return null;
    }

    return this.enqueue({
      clinicId: input.clinicId,
      eventType: 'staff.pending_appointment',
      recipientType: 'clinic_admin',
      recipientPhone: input.fallbackPhone,
      channel: input.channel,
      templateKey: 'staff.pending_appointment',
      payload: {
        appointment_id: input.appointmentId,
        ...input.payload,
      },
      deduplicationKey: `staff.pending_appointment:${input.appointmentId}`,
    });
  }

  async notifyStaffActionRequest(input: {
    clinicId: string;
    eventType:
      | 'staff.action_request'
      | 'staff.callback_request'
      | 'staff.emergency_alert'
      | 'appointment.cancelled';
    templateKey: string;
    deduplicationKey: string;
    fallbackPhone: string | null;
    channel: NotificationChannel;
    payload: Record<string, unknown>;
  }) {
    if (!input.fallbackPhone && input.channel !== 'dashboard') {
      return null;
    }

    return this.enqueue({
      clinicId: input.clinicId,
      eventType: input.eventType,
      recipientType: 'clinic_admin',
      recipientPhone: input.fallbackPhone,
      channel: input.channel,
      templateKey: input.templateKey,
      payload: input.payload,
      deduplicationKey: input.deduplicationKey,
    });
  }
}
