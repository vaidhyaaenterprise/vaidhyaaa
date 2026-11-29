import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { type ApiEnv } from '@vaidya/config';
import {
  createRepositories,
  type Database,
  type DatabaseConnection,
  type Repositories,
} from '@vaidya/db';
import { AppError, type NotificationRecipientType } from '@vaidya/shared';
import { normalizeWhatsAppRecipient } from '../../common/adapters/evolution-messaging.provider';
import { scheduleBackgroundWork } from '../../common/jobs/background-work';
import { API_ENV } from '../../config/api-config.module';
import { DATABASE_CONNECTION } from '../database/database.module';
import { NotificationOutboxService } from './notification-outbox.service';

type ChangeOptions = { reason?: string; previousStart?: string; tx?: Database };
type AppointmentAction = 'booking' | 'reschedule' | 'cancel';
type Recipient = {
  type: NotificationRecipientType;
  role: 'patient' | 'doctor' | 'admin';
  phone: string | null;
  userId?: string | null;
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

  async created(clinicId: string, appointmentId: string, tx?: Database): Promise<void> {
    if (!this.env.EVOLUTION_ENABLED) return;
    await this.prepare(clinicId, appointmentId, 'booking', tx ? { tx } : {});
  }

  async changed(
    clinicId: string,
    appointmentId: string,
    action: 'reschedule' | 'cancel',
    options: ChangeOptions = {},
  ): Promise<void> {
    if (!this.env.EVOLUTION_ENABLED) return;
    await this.repos.whatsappNotifications.cancelPendingAppointmentReminders(
      clinicId,
      appointmentId,
      options.tx,
    );
    await this.prepare(clinicId, appointmentId, action, options);
  }

  private async prepare(
    clinicId: string,
    appointmentId: string,
    action: AppointmentAction,
    options: ChangeOptions,
  ): Promise<void> {
    const appointment = await this.repos.whatsappNotifications.findAppointment(
      clinicId,
      appointmentId,
      options.tx,
    );
    if (!appointment)
      throw new AppError('INTERNAL_ERROR', 'Appointment notifications could not be prepared.');
    const admins = await this.repos.whatsappNotifications.listActiveClinicAdmins(
      clinicId,
      options.tx,
    );
    const recipients: Recipient[] = [
      { type: 'patient', role: 'patient', phone: appointment.patientPhone },
      {
        type: 'doctor',
        role: 'doctor',
        phone: appointment.doctorPhone,
        userId: appointment.doctorUserId,
      },
      ...admins.map((admin) => ({
        type: 'clinic_admin' as const,
        role: 'admin' as const,
        phone: admin.phone,
        userId: admin.userId,
      })),
    ];
    const eventType =
      action === 'booking'
        ? 'appointment.created'
        : action === 'cancel'
          ? 'appointment.cancelled'
          : 'appointment.rescheduled';
    const eventKey = action === 'booking' ? appointmentId : `${appointmentId}:${randomUUID()}`;
    const payload = {
      appointment_id: appointmentId,
      appointment_start: appointment.appointmentStart,
      appointment_end: appointment.appointmentEnd,
      clinic_name: appointment.clinicName,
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
        options.reason
          ?.replace(/\p{Cc}/gu, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 1000) || 'Not provided',
      ...(options.previousStart ? { previous_appointment_start: options.previousStart } : {}),
    };
    const seen = new Set<string>();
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
      await this.outbox.enqueue(
        {
          clinicId,
          eventType,
          recipientType: recipient.type,
          recipientPhone: phone,
          channel: 'whatsapp',
          templateKey: `whatsapp.${action}.${recipient.role}`,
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
    }
  }

  kick(): void {
    if (!this.env.EVOLUTION_ENABLED) return;
    scheduleBackgroundWork(() =>
      this.outbox.recoverPending(100).catch(() => {
        this.logger.warn('Appointment notification recovery will be retried.');
      }),
    );
  }
}
