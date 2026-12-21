import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import {
  createRepositories,
  type DatabaseConnection,
  type NotificationEventRow,
  type Repositories,
} from '@vaidya/db';
import type { ApiEnv } from '@vaidya/config';
import { flushAllLogs } from '@vaidya/logging';
import { APPOINTMENT_REMINDER_HOURS, APPOINTMENT_REMINDER_WINDOW_MS } from '@vaidya/shared';
import { API_ENV } from '../../config/api-config.module';

import { DATABASE_CONNECTION } from '../database/database.module';
import { AppointmentWhatsAppService } from './appointment-whatsapp.service';
import { NotificationOutboxService } from './notification-outbox.service';

const HOUR_MS = 60 * 60 * 1000;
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
    const startedAt = performance.now();
    this.logger.log(
      JSON.stringify({ event: 'scheduler_started', job_type: 'notification_scheduler' }),
    );
    try {
      const results = await Promise.allSettled([
        this.queueReminders(now),
        this.queueDailyDigests(now),
        // Preserve the scheduler response shape without preparing app-update broadcasts.
        Promise.resolve(0),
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
      this.logger.log(
        JSON.stringify({
          event: 'scheduler_completed',
          job_type: 'notification_scheduler',
          reminders_queued: remindersQueued,
          digests_queued: digestsQueued,
          outbox_queued: outbox.queued,
          outbox_failed: outbox.failed,
          execution_time: Math.max(0, performance.now() - startedAt),
        }),
      );
      return { skipped: false, remindersQueued, digestsQueued, announcementsQueued, outbox };
    } catch (error) {
      this.logger.error(
        error instanceof Error ? error : new Error('Scheduled notifications could not be prepared'),
        {
          event: 'scheduler_failed',
          job_type: 'notification_scheduler',
          execution_time: Math.max(0, performance.now() - startedAt),
        },
      );
      throw error;
    } finally {
      this.running = false;
      await flushAllLogs();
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
    const reminders: NotificationEventRow[] = [];
    let failed = false;
    for (const appointment of appointments) {
      if (appointment.status !== 'confirmed' || !appointment.patientPhone?.trim()) continue;
      const remaining = new Date(appointment.appointmentStartUtc).getTime() - now.getTime();
      if (!(remaining > 0 && remaining <= APPOINTMENT_REMINDER_WINDOW_MS)) continue;
      const version = appointment.scheduleVersion;
      const event = await this.outbox
        .enqueue(
          {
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
              reminder_hours: APPOINTMENT_REMINDER_HOURS,
            },
            deduplicationKey: `appointment.reminder:${appointment.appointmentId}:${version}:${APPOINTMENT_REMINDER_HOURS}`,
          },
          { deferQueue: true },
        )
        .catch(() => {
          failed = true;
          return null;
        });
      if (!event) failed = true;
      if (event?.status === 'pending') reminders.push(event);
    }
    const dispatch = await this.outbox.dispatchCommitted(reminders);
    if (failed) throw new Error('Some appointment reminders could not be saved.');
    if (dispatch.failed) throw new Error('Some appointment reminders could not be queued.');
    return dispatch.queued;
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

  startWorker(): void {
    if (this.timer) return;
    const run = () => {
      // run() records the failure once; retain the recurring worker after it.
      void this.run().catch(() => undefined);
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
