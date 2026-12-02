import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { createRepositories, type DatabaseConnection, type Repositories } from '@vaidya/db';
import type { ApiEnv } from '@vaidya/config';
import { API_ENV } from '../../config/api-config.module';

import { DATABASE_CONNECTION } from '../database/database.module';
import { AppointmentWhatsAppService } from './appointment-whatsapp.service';
import { NotificationOutboxService } from './notification-outbox.service';

const HOUR_MS = 60 * 60 * 1000;
const REMINDER_GRACE_MS = 5 * 60 * 1000;
const IST_OFFSET_MS = 330 * 60 * 1000;

export function dailyDigestReportDate(now: Date): string | null {
  const local = new Date(now.getTime() + IST_OFFSET_MS);
  if (local.getUTCHours() < 8) return null;
  return new Date(local.getTime() - 24 * HOUR_MS).toISOString().slice(0, 10);
}

@Injectable()
export class NotificationSchedulerService implements OnModuleDestroy {
  private readonly repos: Repositories;
  private readonly logger = new Logger(NotificationSchedulerService.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private running = false;

  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(NotificationOutboxService) private readonly outbox: NotificationOutboxService,
    @Inject(AppointmentWhatsAppService)
    private readonly appointmentWhatsApp: AppointmentWhatsAppService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {
    this.repos = createRepositories(connection.db);
  }

  async run(now = new Date()) {
    if (!this.env.EVOLUTION_ENABLED)
      return {
        disabled: true,
        skipped: true,
        remindersQueued: 0,
        digestsQueued: 0,
        announcementsQueued: 0,
      };
    if (this.running)
      return { skipped: true, remindersQueued: 0, digestsQueued: 0, announcementsQueued: 0 };
    this.running = true;
    try {
      const results = await Promise.allSettled([
        this.queueReminders(now),
        this.queueDailyDigests(now),
        this.queueAnnouncements(),
        this.queueMissedAppointmentActions(now),
        this.outbox.recoverPending(100),
      ]);
      if (results.some((result) => result.status === 'rejected')) {
        throw new Error(
          'Some scheduled notifications could not be prepared; persisted notifications remain available for retry.',
        );
      }
      const remindersQueued = (results[0] as PromiseFulfilledResult<number>).value;
      const digestsQueued = (results[1] as PromiseFulfilledResult<number>).value;
      const announcementsQueued = (results[2] as PromiseFulfilledResult<number>).value;
      const outbox = (results[4] as PromiseFulfilledResult<{ queued: number; failed: number }>)
        .value;
      return { skipped: false, remindersQueued, digestsQueued, announcementsQueued, outbox };
    } finally {
      this.running = false;
    }
  }

  private async queueMissedAppointmentActions(now: Date) {
    const appointments =
      await this.repos.whatsappNotifications.listMissedAppointmentActionCandidates(now);
    let failed = false;
    for (const appointment of appointments) {
      await this.appointmentWhatsApp
        .missedAction(appointment.clinicId, appointment.appointmentId)
        .catch(() => {
          failed = true;
        });
    }
    if (appointments.length > 0) this.appointmentWhatsApp.kick();
    if (failed) throw new Error('Some missed appointment action notifications could not be saved.');
  }

  private async queueReminders(now: Date) {
    const appointments = await this.repos.whatsappNotifications.listReminderCandidates(now);
    let queued = 0;
    let failed = false;
    for (const appointment of appointments) {
      if (appointment.status !== 'confirmed' || !appointment.patientPhone?.trim()) continue;
      const remaining = new Date(appointment.appointmentStartUtc).getTime() - now.getTime();
      if (!(remaining > 0 && remaining <= 24 * HOUR_MS)) continue;
      const lead = remaining > HOUR_MS ? 24 : 1;
      // Missed jobs must not turn a 24-hour reminder into a late same-day alert.
      if (remaining <= lead * HOUR_MS - REMINDER_GRACE_MS) continue;
      const version = appointment.scheduleVersion;
      const event = await this.outbox
        .enqueue({
          clinicId: appointment.clinicId,
          eventType: 'appointment.reminder',
          recipientType: 'patient',
          recipientPhone: appointment.patientPhone,
          channel: 'whatsapp',
          templateKey: 'whatsapp.reminder.patient',
          payload: {
            clinic_name: appointment.clinicName,
            clinic_address: appointment.clinicAddress,
            clinic_timezone: appointment.clinicTimezone,
            appointment_id: appointment.appointmentId,
            appointment_start: appointment.appointmentStart,
            appointment_end: appointment.appointmentEnd,
            schedule_version: version,
            doctor_id: appointment.doctorId,
            doctor_name: appointment.doctorName,
            clinic_service_id: appointment.clinicServiceId,
            service_name: appointment.serviceName,
            patient_name: appointment.patientName,
            recipient_patient_id: appointment.patientId,
            reminder_hours: lead,
          },
          deduplicationKey: `appointment.reminder:${appointment.appointmentId}:${version}:${lead}`,
        })
        .catch(() => {
          failed = true;
          return null;
        });
      if (!event) failed = true;
      if (event?.status === 'pending' || event?.status === 'processing') queued += 1;
    }
    if (failed) throw new Error('Some appointment reminders could not be saved.');
    return queued;
  }

  private async queueDailyDigests(now: Date) {
    const reportDate = dailyDigestReportDate(now);
    if (!reportDate) return 0;
    const clinics = await this.repos.whatsappNotifications.listDailyDigestCandidates(reportDate);
    let queued = 0;
    let failed = false;
    for (const clinic of clinics) {
      for (const admin of clinic.admins) {
        if (!admin.phone?.trim()) continue;
        const event = await this.outbox
          .enqueue({
            clinicId: clinic.clinicId,
            eventType: 'clinic.daily_digest',
            recipientType: 'clinic_admin',
            recipientPhone: admin.phone,
            channel: 'whatsapp',
            templateKey: 'whatsapp.digest.admin',
            payload: {
              recipient_user_id: admin.userId,
              clinic_name: clinic.clinicName,
              report_date: reportDate,
              bookings: clinic.bookedCount,
              cancellations: clinic.cancelledCount,
              pending_approvals: clinic.pendingCount,
              revenue: null,
              revenue_text: 'Not recorded',
            },
            deduplicationKey: `clinic.daily_digest:${clinic.clinicId}:${reportDate}:${admin.userId}`,
          })
          .catch(() => {
            failed = true;
            return null;
          });
        if (!event) failed = true;
        if (event?.status === 'pending' || event?.status === 'processing') queued += 1;
      }
    }
    if (failed) throw new Error('Some daily clinic summaries could not be saved.');
    return queued;
  }

  private async queueAnnouncements() {
    const announcements = await this.repos.whatsappNotifications.listPendingAnnouncements(10);
    let queued = 0;
    for (const announcement of announcements) {
      const recipients = await this.repos.whatsappNotifications.listOptedInAnnouncementRecipients(
        announcement.id,
        100,
      );
      for (const recipient of recipients) {
        if (recipient.recipientType !== 'user') continue;
        const recipientType =
          recipient.role === 'doctor'
            ? 'doctor'
            : recipient.role === 'clinic_admin'
              ? 'clinic_admin'
              : null;
        if (!recipientType) continue;
        const event = await this.outbox.enqueue({
          clinicId: recipient.clinicId,
          eventType: 'app.major_update',
          recipientType,
          recipientPhone: recipient.phone,
          channel: 'whatsapp',
          templateKey: 'whatsapp.major_update',
          payload: {
            announcement_id: announcement.id,
            announcement_recipient_id: recipient.id,
            recipient_user_id: recipient.userId,
            recipient_patient_id: recipient.patientId,
            clinic_name: recipient.clinicName,
            announcement_category: announcement.category,
            title: announcement.title,
            message: announcement.message,
          },
          deduplicationKey: `app.major_update:${announcement.id}:${recipient.clinicId}:${recipient.recipientType}:${recipient.recipientId}`,
        });
        if (!event) throw new Error('The app announcement could not be saved for delivery.');
        await this.repos.whatsappNotifications.linkAnnouncementRecipient(recipient.id, event.id);
        if (event.status === 'pending' || event.status === 'processing') queued += 1;
      }
      await this.repos.whatsappNotifications.markAnnouncementCompleted(announcement.id);
    }
    return queued;
  }

  startWorker(): void {
    if (this.timer) return;
    const run = () => {
      void this.run().catch(() =>
        this.logger.warn('Scheduled notifications could not be prepared; the next run will retry.'),
      );
    };
    run();
    this.timer = setInterval(run, 60_000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }
}
