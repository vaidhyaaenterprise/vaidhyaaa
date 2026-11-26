import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';

import { createRepositories, type Repositories } from '@vaidya/db';
import {
  ADAPTER_TOKENS,
  AppError,
  type MessagingProvider,
  type NotificationChannel,
} from '@vaidya/shared';

import type { DatabaseConnection } from '@vaidya/db';

import { DATABASE_CONNECTION } from '../database/database.module';
import { EmailService } from '../email/email.service';

const recipientEmailSchema = z.string().trim().email();
const EMAIL_COPY: Record<string, readonly [string, string]> = {
  'booking.created_pending': [
    'Appointment request received',
    'Your appointment request is awaiting clinic confirmation.',
  ],
  'booking.created_confirmed': ['Appointment confirmed', 'Your appointment has been confirmed.'],
  'appointment.cancelled_patient': [
    'Appointment cancelled',
    'Your appointment has been cancelled.',
  ],
  'appointment.time_changed_patient': [
    'Appointment time updated',
    'Your appointment time has been updated.',
  ],
  'appointment.reminder': ['Appointment reminder', 'This is a reminder about your appointment.'],
  'staff.pending_appointment': [
    'Appointment needs confirmation',
    'An appointment request is awaiting clinic confirmation.',
  ],
  'reschedule.request_submitted': [
    'Reschedule request received',
    'An appointment reschedule request is awaiting clinic review.',
  ],
  'cancel.completed': ['Appointment cancelled', 'An appointment has been cancelled.'],
  'handoff.created': ['Callback requested', 'A caller has requested a callback from the clinic.'],
  'llm.callback_fallback': [
    'Callback requested',
    'A caller requires assistance from clinic staff.',
  ],
  'safety.emergency': [
    'Urgent clinic alert',
    'An urgent staff alert requires review in the clinic portal.',
  ],
  'portal.major_update': [
    'Clinic portal update',
    'An important change was saved in your clinic portal.',
  ],
};

function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[character]!,
  );
}

function renderNotificationEmail(templateKey: string, payload: Record<string, unknown>) {
  const [subject, introduction] = Object.hasOwn(EMAIL_COPY, templateKey)
    ? EMAIL_COPY[templateKey]!
    : ['Clinic notification', 'A new update is available in the clinic portal.'];
  // Allow only operational details. Never serialize the event payload, patient
  // concerns, diagnoses, examination notes or arbitrary HTML into email.
  const fields: Array<readonly [string, string]> =
    templateKey === 'portal.major_update'
      ? [
          ['clinicName', 'Clinic'],
          ['actorName', 'Updated by'],
          ['summary', 'Update'],
          ['occurredAt', 'Time'],
        ]
      : [
          ['clinic_name', 'Clinic'],
          ['doctor_name', 'Doctor'],
          ['appointment_date', 'Date'],
          ['appointment_time', 'Time'],
          ['appointment_start', 'Appointment'],
        ];
  const details = fields.flatMap(([key, label]) => {
    const value = payload[key];
    return typeof value === 'string' && value.trim() ? [[label, value.trim()] as const] : [];
  });
  if (templateKey === 'portal.major_update') {
    if (payload.actorRole === 'doctor') details.push(['Role', 'Doctor']);
    if (payload.actorRole === 'clinic_admin') details.push(['Role', 'Clinic admin']);
  }
  const closing = 'Open the clinic portal to review the full details.';
  return {
    subject,
    text: [
      subject,
      introduction,
      ...details.map(([label, value]) => `${label}: ${value}`),
      closing,
    ].join('\n\n'),
    html: `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8" /></head><body><h1>${escapeHtml(subject)}</h1><p>${escapeHtml(introduction)}</p>${details.map(([label, value]) => `<p><strong>${escapeHtml(label)}:</strong> ${escapeHtml(value)}</p>`).join('')}<p>${closing}</p></body></html>`,
  };
}

@Injectable()
export class NotificationDeliveryService {
  private readonly repos: Repositories;

  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(ADAPTER_TOKENS.MessagingProvider)
    private readonly messagingProvider: MessagingProvider,
    @Inject(EmailService) private readonly emailService: EmailService,
  ) {
    this.repos = createRepositories(connection.db);
  }

  async deliverNotificationEvent(clinicId: string, notificationEventId: string) {
    const [existing] = await this.repos.notification.findById(clinicId, notificationEventId);
    if (!existing) {
      throw new AppError('NOT_FOUND', 'Notification event not found.', {
        notification_event_id: notificationEventId,
      });
    }

    if (existing.status === 'sent') {
      return existing;
    }

    if (existing.deduplicationKey) {
      const [alreadySent] = await this.repos.notification.findSentByDeduplicationKey(
        clinicId,
        existing.deduplicationKey,
      );
      if (alreadySent && alreadySent.id !== existing.id) {
        return this.repos.notification.markCancelled(
          clinicId,
          notificationEventId,
          'deduplication_key_already_sent',
        );
      }
    }

    const claimed = await this.repos.notification.claimForProcessing(clinicId, notificationEventId);
    if (!claimed) {
      const [latest] = await this.repos.notification.findById(clinicId, notificationEventId);
      return latest ?? existing;
    }

    const templateKey = claimed.templateKey ?? 'notification.generic';
    const payload = (claimed.payloadJson ?? {}) as Record<string, unknown>;

    try {
      if (claimed.channel === 'dashboard') {
        return this.repos.notification.markSent(clinicId, notificationEventId, {
          provider_message_id: `dashboard_${notificationEventId}`,
          channel: claimed.channel,
        });
      }

      let recipient = claimed.recipientPhone ?? claimed.recipientEmail ?? claimed.recipientType;
      if (claimed.channel === 'email') {
        const emailRecipient = recipientEmailSchema.safeParse(claimed.recipientEmail);
        if (!emailRecipient.success) {
          throw new AppError('VALIDATION_ERROR', 'A valid recipient email address is required.');
        }
        recipient = emailRecipient.data;
      }

      const providerResult = await this.sendViaChannel(
        claimed.channel as NotificationChannel,
        recipient,
        templateKey,
        payload,
        `notification:${clinicId}:${notificationEventId}`,
      );

      return this.repos.notification.markSent(clinicId, notificationEventId, {
        provider_message_id: providerResult.providerMessageId,
        channel: claimed.channel,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return this.repos.notification.markFailed({
        clinicId,
        notificationEventId,
        error: message,
      });
    }
  }

  private async sendViaChannel(
    channel: NotificationChannel,
    recipient: string,
    templateKey: string,
    payload: Record<string, unknown>,
    idempotencyKey: string,
  ) {
    const input = { recipient, templateKey, payload };

    if (channel === 'sms') {
      return this.messagingProvider.sendSms(input);
    }

    if (channel === 'whatsapp') {
      return this.messagingProvider.sendWhatsApp(input);
    }

    if (channel === 'email') {
      const result = await this.emailService.sendNotificationEmail({
        to: recipient,
        ...renderNotificationEmail(templateKey, payload),
        idempotencyKey,
      });
      if (!result.messageId?.trim()) {
        throw new AppError('PROVIDER_FAILURE', 'The email provider did not confirm delivery.');
      }
      return { providerMessageId: result.messageId };
    }

    throw new AppError('VALIDATION_ERROR', 'Unsupported notification channel.');
  }
}
