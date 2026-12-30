import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { ApiEnv } from '@vaidya/config';

import {
  createRepositories,
  type AppointmentNotificationEventKey,
  type NotificationEventRow,
  type Repositories,
} from '@vaidya/db';
import {
  ADAPTER_TOKENS,
  AppError,
  CLINIC_ACCOUNT_DELETED_EVENT,
  CLINIC_SUBSCRIPTION_UPGRADE_EVENT,
  formatClinicUpgradeRequestSubject,
  getDueAppointmentReminderHours,
  type MessagingProvider,
  type NotificationChannel,
} from '@vaidya/shared';

import type { DatabaseConnection } from '@vaidya/db';

import { DATABASE_CONNECTION } from '../database/database.module';
import { EmailService } from '../email/email.service';
import { API_ENV } from '../../config/api-config.module';
import { EvolutionDeliveryError } from '../../common/adapters/evolution-messaging.provider';
import {
  normalizeWhatsAppRecipient,
  renderWhatsAppMessage,
} from '../../common/adapters/whatsapp-message-templates';

const recipientEmailSchema = z.string().trim().email();
const actionRequestIdSchema = z.string().uuid();
const EVOLUTION_FAILURE_REASONS = new Set([
  'provider_disabled',
  'configuration_missing',
  'insecure_transport',
  'authentication_failed',
  'instance_unavailable',
  'rate_limited',
  'provider_unavailable',
  'request_rejected',
  'timeout',
  'network_error',
  'invalid_response',
]);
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
  'cancel.request_submitted': [
    'Cancellation requested',
    'A cancellation request is awaiting clinic review.',
  ],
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
  'clinic.user_management_updated': [
    'User management update',
    'A user-management change was saved in your clinic portal.',
  ],
  'clinic.agent_number_requested': [
    'New AI Voice Agent number requested',
    'This clinic has requested a new number for its AI Voice Agent.',
  ],
  'clinic.agent_number_assigned': [
    'Your AI Voice Agent number is ready',
    'Your agent number is ready. Open Agent settings to enable the AI Voice Agent.',
  ],
  [CLINIC_SUBSCRIPTION_UPGRADE_EVENT]: [
    formatClinicUpgradeRequestSubject(),
    'A clinic administrator has requested a plan upgrade for the AI Voice Agent.',
  ],
  [CLINIC_ACCOUNT_DELETED_EVENT]: [
    'Clinic account deleted',
    'A clinic administrator deleted a clinic account.',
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
  const [title, introduction] = Object.hasOwn(EMAIL_COPY, templateKey)
    ? EMAIL_COPY[templateKey]!
    : ['Clinic notification', 'A new update is available in the clinic portal.'];
  const upgradeRequest = templateKey === CLINIC_SUBSCRIPTION_UPGRADE_EVENT;
  const subject =
    upgradeRequest && typeof payload.current_plan === 'string'
      ? formatClinicUpgradeRequestSubject(payload.current_plan)
      : title;
  // Allow only operational details. Never serialize the event payload, patient
  // concerns, diagnoses, examination notes or arbitrary HTML into email.
  const userManagement = templateKey === 'clinic.user_management_updated';
  const clinicDeleted = templateKey === CLINIC_ACCOUNT_DELETED_EVENT;
  const fields: Array<readonly [string, string]> =
    upgradeRequest
      ? [
          ['clinic_name', 'Clinic'],
          ['clinic_number', 'Clinic number'],
          ['current_plan', 'Current plan'],
          ['daily_agent_minutes_limit', 'Daily AI call allowance (minutes)'],
          ['requested_plan', 'Requested plan'],
          ['requester_name', 'Requested by'],
          ['requester_email', 'Contact email'],
        ]
      : templateKey === 'portal.major_update' || userManagement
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
  if (clinicDeleted) {
    fields.push(
      ['clinic_number', 'Clinic number'],
      ['clinic_id', 'Clinic ID'],
      ['deleted_at', 'Deleted at (UTC)'],
    );
  } else if (
    templateKey === 'clinic.agent_number_requested' ||
    templateKey === 'clinic.agent_number_assigned'
  ) {
    fields.push(
      ['clinic_number', 'Clinic number'],
      ['clinic_id', 'Clinic ID'],
      ['requester_email', 'Requested by'],
      ['agent_phone_number', 'Agent number'],
    );
  }
  const details = fields.flatMap(([key, label]) => {
    const value = payload[key];
    return typeof value === 'string' && value.trim() ? [[label, value.trim()] as const] : [];
  });
  if (templateKey === 'portal.major_update' || userManagement) {
    if (payload.actorRole === 'doctor') details.push(['Role', 'Doctor']);
    if (payload.actorRole === 'clinic_admin') details.push(['Role', 'Clinic admin']);
  }
  if (userManagement) {
    for (const [key, label] of [
      ['targetName', 'Login account'],
      ['targetUsername', 'Username'],
    ] as const) {
      const value = payload[key];
      if (typeof value === 'string' && value.trim()) details.push([label, value.trim()]);
    }
    if (payload.targetRole === 'doctor') details.push(['Account role', 'Doctor']);
    if (payload.targetRole === 'clinic_admin') details.push(['Account role', 'Clinic admin']);
    const allowedFields = new Set(['Username', 'Password', 'Notification phone', 'Display name']);
    const changedFields = Array.isArray(payload.changedFields)
      ? [
          ...new Set(
            payload.changedFields.filter(
              (value): value is string => typeof value === 'string' && allowedFields.has(value),
            ),
          ),
        ]
      : [];
    if (changedFields.length > 0) details.push(['Changed fields', changedFields.join(', ')]);
  }
  const closing = clinicDeleted || upgradeRequest
    ? 'Review this clinic in the Vaidhyaa platform admin portal.'
    : 'Open the clinic portal to review the full details.';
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
    @Inject(API_ENV) private readonly env: ApiEnv,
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

    if (['sent', 'cancelled', 'uncertain', 'processing'].includes(existing.status)) {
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

    if (claimed.channel === 'whatsapp') {
      return this.deliverWhatsApp(clinicId, claimed, templateKey, payload);
    }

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
        if (templateKey === 'clinic.user_management_updated') {
          if (
            claimed.eventType !== 'clinic.user_management_updated' ||
            claimed.recipientType !== 'clinic_admin'
          ) {
            return this.repos.notification.markCancelled(
              clinicId,
              notificationEventId,
              'user_management_email_invalid_recipient_type',
            );
          }
          let eligible: boolean;
          try {
            const members = await this.repos.auth.listClinicUsers(clinicId);
            eligible = members.some(
              ({ membership, user }) =>
                membership.clinicId === clinicId &&
                membership.userId === user.id &&
                membership.role === 'clinic_admin' &&
                membership.active &&
                membership.deletedAt === null &&
                user.active &&
                user.email?.trim().toLowerCase() === recipient.toLowerCase(),
            );
          } catch {
            return this.repos.notification.markFailed({
              clinicId,
              notificationEventId,
              error: 'user_management_email_recipient_check_failed',
            });
          }
          if (!eligible) {
            return this.repos.notification.markCancelled(
              clinicId,
              notificationEventId,
              'user_management_email_recipient_no_longer_active',
            );
          }
        }
      }

      if (!(await this.repos.notification.ownsDeliveryLease(claimed))) return null;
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

  private phone(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    try {
      return normalizeWhatsAppRecipient(value, this.env.WHATSAPP_DEFAULT_COUNTRY_CODE);
    } catch {
      return null;
    }
  }

  private async deliverWhatsApp(
    clinicId: string,
    event: NotificationEventRow,
    templateKey: string,
    payload: Record<string, unknown>,
  ) {
    const token = event.deliveryLeaseToken;
    if (!token || event.clinicId !== clinicId) {
      return this.repos.notification.markCancelled(
        clinicId,
        event.id,
        'whatsapp_delivery_lease_invalid',
      );
    }
    let sendStarted = false;
    try {
      const prepared = await this.prepareWhatsApp(event, templateKey, payload);
      if (!prepared)
        return this.repos.notification.markCancelled(
          clinicId,
          event.id,
          'whatsapp_notification_no_longer_eligible',
        );
      // Render before invoking the adapter so invalid persisted payloads cannot
      // be mistaken for an ambiguous provider send or retried indefinitely.
      try {
        renderWhatsAppMessage(templateKey, prepared.payload);
      } catch {
        return this.repos.notification.markCancelled(
          clinicId,
          event.id,
          'whatsapp_notification_invalid_payload',
        );
      }
      const [latest] = await this.repos.notification.findById(clinicId, event.id);
      if (!latest || latest.status !== 'processing' || latest.deliveryLeaseToken !== token)
        return latest ?? event;
      if (
        !latest.deliveryLeaseExpiresAt ||
        new Date(latest.deliveryLeaseExpiresAt).getTime() <= Date.now()
      ) {
        return this.repos.notification.markCancelled(
          clinicId,
          event.id,
          'whatsapp_delivery_lease_expired',
        );
      }
      sendStarted = true;
      const result = await this.messagingProvider.sendWhatsApp({
        recipient: prepared.recipient,
        templateKey,
        payload: prepared.payload,
      });
      if (
        typeof result?.providerMessageId !== 'string' ||
        !result.providerMessageId.trim() ||
        result.providerMessageId.length > 500 ||
        /\p{Cc}/u.test(result.providerMessageId)
      ) {
        throw new EvolutionDeliveryError('invalid_response');
      }
      const providerMessageId = result.providerMessageId.trim();
      return await this.repos.notification.markSent(
        clinicId,
        event.id,
        {
          provider_message_id: providerMessageId,
          providerMessageId,
          channel: 'whatsapp',
        },
        token,
      );
    } catch (error) {
      const known =
        error instanceof EvolutionDeliveryError && EVOLUTION_FAILURE_REASONS.has(error.reason);
      const reason = known
        ? error.reason
        : sendStarted
          ? 'unconfirmed_delivery'
          : 'pre_send_check_failed';
      // No raw exceptions, recipient details, provider response or credentials
      // are copied into persisted errors. An uncertain send is never requeued.
      if (
        sendStarted &&
        (!known ||
          error.deliveryUncertain ||
          (error.httpStatus !== undefined && error.httpStatus >= 500))
      ) {
        return this.repos.notification.markUncertain(
          clinicId,
          event.id,
          `whatsapp_${reason}`,
          token,
        );
      }
      return this.repos.notification.markFailed({
        clinicId,
        notificationEventId: event.id,
        error: `whatsapp_${reason}`,
        leaseToken: token,
        ...(known && error.reason === 'rate_limited' ? { retryDelayMs: 60_000 } : {}),
      });
    }
  }

  private async prepareWhatsApp(
    event: NotificationEventRow,
    templateKey: string,
    payload: Record<string, unknown>,
  ) {
    const recipient = this.phone(event.recipientPhone);
    if (!recipient) return null;
    // OTPs are transient direct sends and must never be accepted by the outbox.
    const appointmentTemplate =
      /^whatsapp\.(booking|pending|confirmed|reschedule|reschedule_rejected|cancel|visited|missed_action|action_request)\.(patient|doctor|admin)$/.exec(
        templateKey,
      );
    const reminder = templateKey === 'whatsapp.reminder.patient';
    const digest = templateKey === 'whatsapp.digest.admin';
    // App-update broadcasts are disabled, including events queued before removal.
    if (templateKey === 'whatsapp.major_update' || event.eventType === 'app.major_update')
      return null;
    if (!appointmentTemplate && !reminder && !digest) return null;
    const [clinic] = await this.repos.clinics.findClinicById(event.clinicId);
    if (!clinic?.active) return null;
    const userId = typeof payload.recipient_user_id === 'string' ? payload.recipient_user_id : null;
    if (digest) {
      if (
        event.eventType !== 'clinic.daily_digest' ||
        event.recipientType !== 'clinic_admin' ||
        !userId
      )
        return null;
      const admins = await this.repos.whatsappNotifications.listActiveClinicAdmins(event.clinicId);
      if (!admins.some((admin) => admin.userId === userId && this.phone(admin.phone) === recipient))
        return null;
      return {
        recipient,
        payload: {
          clinic_name: clinic.name,
          report_date: payload.report_date,
          bookings: payload.bookings,
          cancellations: payload.cancellations,
          pending_approvals: payload.pending_approvals,
          revenue: null,
          revenue_text: 'Not recorded',
        },
      };
    }
    const action = reminder ? 'reminder' : appointmentTemplate![1]!;
    const role = reminder ? 'patient' : appointmentTemplate![2]!;
    const expectedEvent = (
      {
        booking: 'appointment.created',
        pending: 'appointment.pending_confirmation',
        confirmed: 'appointment.confirmed',
        reschedule: 'appointment.rescheduled',
        reschedule_rejected: 'appointment.reschedule_rejected',
        cancel: 'appointment.cancelled',
        visited: 'appointment.visited',
        missed_action: 'appointment.missed_action',
        action_request: 'staff.action_request',
        reminder: 'appointment.reminder',
      } as Record<string, string>
    )[action];
    const recipientType = role === 'admin' ? 'clinic_admin' : role;
    if (
      (action === 'booking'
        ? !['appointment.created', 'appointment.pending_confirmation'].includes(event.eventType)
        : event.eventType !== expectedEvent) ||
      event.recipientType !== recipientType ||
      typeof payload.appointment_id !== 'string'
    )
      return null;
    const current = await this.repos.whatsappNotifications.findAppointment(
      event.clinicId,
      payload.appointment_id,
    );
    if (!current || current.clinicId !== event.clinicId) return null;
    if (action === 'reschedule_rejected') {
      const requestId = actionRequestIdSchema.safeParse(payload.action_request_id);
      if (role !== 'patient' || !requestId.success) return null;
      const [request] = await this.repos.appointmentLifecycle.findActionRequestById(
        event.clinicId,
        requestId.data,
      );
      if (
        request?.appointmentId !== current.appointmentId ||
        request.requestType !== 'reschedule' ||
        request.status !== 'rejected'
      )
        return null;
    }
    if (role === 'patient' && this.phone(current.patientPhone) !== recipient) return null;
    if (
      role === 'patient' &&
      typeof (payload.recipient_patient_id ?? payload.patient_id) === 'string' &&
      (payload.recipient_patient_id ?? payload.patient_id) !== current.patientId
    )
      return null;
    if (
      role === 'doctor' &&
      (!userId || current.doctorUserId !== userId || this.phone(current.doctorPhone) !== recipient)
    )
      return null;
    if (role === 'admin') {
      if (!userId) return null;
      const admins = await this.repos.whatsappNotifications.listActiveClinicAdmins(event.clinicId);
      if (!admins.some((admin) => admin.userId === userId && this.phone(admin.phone) === recipient))
        return null;
    }
    if (role === 'doctor' || role === 'admin') {
      const policyByAction: Partial<Record<string, AppointmentNotificationEventKey>> = {
        pending: 'pending_appointment',
        confirmed: 'confirmed_appointment',
        reschedule: 'reschedule_cancel_requests',
        cancel: 'cancelled_appointment',
        visited: 'visited_appointment',
        missed_action: 'missed_appointment_actions',
        action_request: 'reschedule_cancel_requests',
      };
      const policyKey =
        action === 'booking'
          ? event.eventType === 'appointment.pending_confirmation' ||
            payload.booking_status === 'pending_confirmation'
            ? 'pending_appointment'
            : 'confirmed_appointment'
          : policyByAction[action];
      if (!policyKey) return null;
      const policies = await this.repos.whatsappNotifications.getAppointmentNotificationPolicies(
        event.clinicId,
      );
      const policyRole = role === 'admin' ? 'clinic_admin' : 'doctor';
      if (!policies[policyKey][policyRole]) return null;
    }
    if (action === 'cancel' && current.status !== 'cancelled') return null;
    if (action === 'visited' && current.status !== 'visited') return null;
    if (
      (action === 'pending' || action === 'missed_action') &&
      current.status !== 'pending_confirmation'
    )
      return null;
    if (action === 'confirmed' && current.status !== 'confirmed') return null;
    if (
      ['booking', 'reschedule', 'action_request'].includes(action) &&
      !['pending_confirmation', 'confirmed'].includes(current.status)
    )
      return null;
    if (action === 'reschedule' || reminder) {
      if (
        payload.schedule_version !== current.scheduleVersion ||
        payload.appointment_start !== current.appointmentStart
      )
        return null;
    }
    if (reminder) {
      const reminderHours = getDueAppointmentReminderHours(
        current.appointmentStartUtc,
        current.appointmentCreatedAt,
        new Date(),
      );
      if (
        current.status !== 'confirmed' ||
        reminderHours === undefined ||
        payload.reminder_hours !== reminderHours
      )
        return null;
    }
    return {
      recipient,
      payload: {
        clinic_name: current.clinicName,
        clinic_address: current.clinicAddress,
        clinic_timezone: current.clinicTimezone,
        appointment_id: current.appointmentId,
        appointment_start:
          action === 'reschedule_rejected' ? payload.appointment_start : current.appointmentStart,
        appointment_end: current.appointmentEnd,
        patient_name: current.patientName,
        doctor_id: current.doctorId,
        doctor_name: current.doctorName,
        clinic_service_id: current.clinicServiceId,
        service_name: current.serviceName,
        booking_status: current.status,
        schedule_version: current.scheduleVersion,
        ...(reminder ? { reminder_hours: payload.reminder_hours } : {}),
        ...(action === 'reschedule' || action === 'cancel'
          ? { reason: typeof payload.reason === 'string' ? payload.reason : 'Not provided' }
          : {}),
        ...(action === 'reschedule' && typeof payload.previous_appointment_start === 'string'
          ? { previous_appointment_start: payload.previous_appointment_start }
          : {}),
        ...(action === 'action_request' &&
        (payload.request_type === 'reschedule' || payload.request_type === 'cancel')
          ? { request_type: payload.request_type }
          : {}),
      },
    };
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
