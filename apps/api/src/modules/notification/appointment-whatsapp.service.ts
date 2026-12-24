import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { type ApiEnv } from '@vaidya/config';
import {
  createRepositories,
  type AppointmentNotificationEventKey,
  type AppointmentNotificationRecipientRole,
  type Database,
  type DatabaseConnection,
  type NotificationEventRow,
  type Repositories,
} from '@vaidya/db';
import { AppError, type NotificationRecipientType } from '@vaidya/shared';
import { normalizeWhatsAppRecipient } from '../../common/adapters/evolution-messaging.provider';
import { scheduleBackgroundWork } from '../../common/jobs/background-work';
import { API_ENV } from '../../config/api-config.module';
import { DATABASE_CONNECTION } from '../database/database.module';
import { NotificationOutboxService } from './notification-outbox.service';

type ChangeOptions = { reason?: string; previousStart?: string; tx?: Database };
type RequestOptions = {
  requestId: string;
  requestType: 'reschedule' | 'cancel';
  tx?: Database;
};
type AppointmentAction =
  | 'created'
  | 'pending'
  | 'confirmed'
  | 'reschedule'
  | 'reschedule_rejected'
  | 'cancel'
  | 'visited'
  | 'missed_action'
  | 'action_request';
type Recipient = {
  type: NotificationRecipientType;
  role: 'patient' | AppointmentNotificationRecipientRole;
  phone: string | null;
  userId?: string | null;
};

const STAFF_POLICY: Record<
  Exclude<AppointmentAction, 'created' | 'reschedule_rejected'>,
  AppointmentNotificationEventKey
> = {
  pending: 'pending_appointment',
  confirmed: 'confirmed_appointment',
  reschedule: 'reschedule_cancel_requests',
  cancel: 'cancelled_appointment',
  visited: 'visited_appointment',
  missed_action: 'missed_appointment_actions',
  action_request: 'reschedule_cancel_requests',
};

/** Persist fan-out inside the appointment transaction; delivery starts after commit. */
@Injectable()
export class AppointmentWhatsAppService {
  private readonly repos: Repositories;
  private readonly logger = new Logger(AppointmentWhatsAppService.name);

  constructor(
    @Inject(API_ENV) private readonly env: ApiEnv,
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(NotificationOutboxService) private readonly outbox: NotificationOutboxService,
  ) {
    this.repos = createRepositories(connection.db);
  }

  async created(clinicId: string, appointmentId: string, tx?: Database) {
    if (!this.env.EVOLUTION_ENABLED) return [];
    return this.prepare(clinicId, appointmentId, 'created', tx ? { tx } : {});
  }

  async confirmed(clinicId: string, appointmentId: string, tx?: Database): Promise<void> {
    if (!this.env.EVOLUTION_ENABLED) return;
    await this.prepare(clinicId, appointmentId, 'confirmed', tx ? { tx } : {});
  }

  async visited(clinicId: string, appointmentId: string, tx?: Database): Promise<void> {
    if (!this.env.EVOLUTION_ENABLED) return;
    await this.prepare(clinicId, appointmentId, 'visited', tx ? { tx } : {});
  }

  async missedAction(clinicId: string, appointmentId: string, tx?: Database): Promise<void> {
    if (!this.env.EVOLUTION_ENABLED) return;
    await this.prepare(clinicId, appointmentId, 'missed_action', tx ? { tx } : {});
  }

  async actionRequested(
    clinicId: string,
    appointmentId: string,
    options: RequestOptions,
  ): Promise<void> {
    if (!this.env.EVOLUTION_ENABLED) return;
    await this.prepare(clinicId, appointmentId, 'action_request', options);
  }

  async rescheduleRejected(
    clinicId: string,
    appointmentId: string,
    requestId: string,
    tx: Database,
  ): Promise<void> {
    if (!this.env.EVOLUTION_ENABLED) return;
    await this.prepare(clinicId, appointmentId, 'reschedule_rejected', {
      requestId,
      requestType: 'reschedule',
      tx,
    });
  }

  async changed(
    clinicId: string,
    appointmentId: string,
    action: 'reschedule' | 'cancel',
    options: ChangeOptions = {},
  ): Promise<NotificationEventRow[]> {
    if (!this.env.EVOLUTION_ENABLED) return [];
    await this.repos.whatsappNotifications.cancelPendingAppointmentReminders(
      clinicId,
      appointmentId,
      options.tx,
    );
    return this.prepare(clinicId, appointmentId, action, options);
  }

  private async prepare(
    clinicId: string,
    appointmentId: string,
    action: AppointmentAction,
    options: ChangeOptions | RequestOptions,
  ): Promise<NotificationEventRow[]> {
    const appointment = await this.repos.whatsappNotifications.findAppointment(
      clinicId,
      appointmentId,
      options.tx,
    );
    if (!appointment)
      throw new AppError('INTERNAL_ERROR', 'Appointment notifications could not be prepared.');
    const resolvedAction =
      action === 'created'
        ? appointment.status === 'confirmed'
          ? 'confirmed'
          : 'pending'
        : action;
    const includesPatient = [
      'pending',
      'confirmed',
      'reschedule',
      'reschedule_rejected',
      'cancel',
    ].includes(resolvedAction);
    const recipients: Recipient[] = includesPatient
      ? [{ type: 'patient', role: 'patient', phone: appointment.patientPhone }]
      : [];
    if (resolvedAction !== 'reschedule_rejected') {
      const policyKey = STAFF_POLICY[resolvedAction];
      const [policies, staff] = await Promise.all([
        this.repos.whatsappNotifications.getAppointmentNotificationPolicies(clinicId, options.tx),
        this.repos.whatsappNotifications.listAppointmentStaffRecipients(
          clinicId,
          appointment.doctorUserId,
          options.tx,
        ),
      ]);
      for (const recipient of staff) {
        if (recipient.role !== 'clinic_admin' && recipient.role !== 'doctor') continue;
        if (!policies[policyKey][recipient.role]) continue;
        recipients.push({
          type: recipient.role,
          role: recipient.role,
          phone: recipient.phone,
          userId: recipient.userId,
        });
      }
    }
    const eventType = {
      pending: 'appointment.pending_confirmation',
      confirmed: 'appointment.confirmed',
      cancel: 'appointment.cancelled',
      reschedule: 'appointment.rescheduled',
      reschedule_rejected: 'appointment.reschedule_rejected',
      visited: 'appointment.visited',
      missed_action: 'appointment.missed_action',
      action_request: 'staff.action_request',
    }[resolvedAction];
    const eventKey =
      'requestId' in options
        ? `${appointmentId}:${options.requestId}`
        : resolvedAction === 'reschedule' || resolvedAction === 'cancel'
          ? `${appointmentId}:${randomUUID()}`
          : appointmentId;
    const payload = {
      appointment_id: appointmentId,
      appointment_start: appointment.appointmentStart,
      appointment_end: appointment.appointmentEnd,
      clinic_name: appointment.clinicName,
      clinic_address: appointment.clinicAddress,
      clinic_timezone: appointment.clinicTimezone,
      patient_name: appointment.patientName,
      patient_id: appointment.patientId,
      doctor_id: appointment.doctorId,
      doctor_name: appointment.doctorName,
      clinic_service_id: appointment.clinicServiceId,
      service_name: appointment.serviceName,
      booking_status: appointment.status,
      schedule_version: appointment.scheduleVersion,
      reason:
        ('reason' in options ? options.reason : undefined)
          ?.replace(/\p{Cc}/gu, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 1000) || 'Not provided',
      ...('previousStart' in options && options.previousStart
        ? { previous_appointment_start: options.previousStart }
        : {}),
      ...('requestType' in options
        ? { request_type: options.requestType, action_request_id: options.requestId }
        : {}),
    };
    const seen = new Set<string>();
    const events: NotificationEventRow[] = [];
    for (const recipient of recipients) {
      let phone: string;
      try {
        phone = normalizeWhatsAppRecipient(
          recipient.phone ?? '',
          this.env.WHATSAPP_DEFAULT_COUNTRY_CODE,
        );
      } catch {
        this.logger.warn('An appointment notification recipient has no valid WhatsApp phone.');
        continue;
      }
      const rolePhone = `${recipient.role}:${phone}`;
      if (seen.has(rolePhone)) continue;
      seen.add(rolePhone);
      const event = await this.outbox.enqueue(
        {
          clinicId,
          eventType,
          recipientType: recipient.type,
          recipientPhone: phone,
          channel: 'whatsapp',
          templateKey: this.templateKey(resolvedAction, recipient.role),
          payload: {
            ...payload,
            ...(recipient.role === 'patient'
              ? { recipient_patient_id: appointment.patientId }
              : {}),
            ...(recipient.userId ? { recipient_user_id: recipient.userId } : {}),
          },
          deduplicationKey: `${eventType}:${eventKey}:${rolePhone}`,
        },
        { ...(options.tx ? { db: options.tx } : {}), deferQueue: Boolean(options.tx) },
      );
      if (event) events.push(event);
    }
    return events;
  }

  private templateKey(
    action: Exclude<AppointmentAction, 'created'>,
    role: Recipient['role'],
  ): string {
    const suffix = role === 'clinic_admin' ? 'admin' : role;
    if (action === 'pending' && role === 'patient') return 'whatsapp.booking.patient';
    return `whatsapp.${action}.${suffix}`;
  }

  kick(events?: readonly NotificationEventRow[]): void {
    if (!this.env.EVOLUTION_ENABLED || events?.length === 0) return;
    scheduleBackgroundWork(async () => {
      try {
        if (events) {
          const { failed } = await this.outbox.dispatchCommitted(events);
          if (failed) this.logger.warn('Appointment notifications remain pending for retry.');
        } else {
          await this.outbox.recoverPending(100);
        }
      } catch {
        this.logger.warn('Appointment notification recovery will be retried.');
      }
    });
  }
}
