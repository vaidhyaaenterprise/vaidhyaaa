import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseConnection } from '@vaidya/db';
import type { ApiEnv } from '@vaidya/config';
import type { NotificationOutboxService } from '../src/modules/notification/notification-outbox.service';
import type { AppointmentWhatsAppService } from '../src/modules/notification/appointment-whatsapp.service';
import {
  NotificationSchedulerService,
  dailyDigestReportDate,
} from '../src/modules/notification/notification-scheduler.service';
import { NotificationSchedulerController } from '../src/modules/notification/notification-scheduler.controller';
import type { ClinicAgentDeploymentService } from '../src/modules/clinic-setup/clinic-agent-deployment.service';

const now = new Date('2026-11-27T02:30:00.000Z');
const appointment = {
  clinicId: 'clinic-1',
  clinicName: 'Clinic One',
  clinicAddress: '24 Park Street, Chennai, Tamil Nadu, 600002',
  clinicTimezone: 'Asia/Kolkata',
  appointmentId: 'appointment-1',
  appointmentStart: '2026-11-27 11:00:00',
  appointmentEnd: '2026-11-27 11:30:00',
  appointmentStartUtc: new Date('2026-11-27T05:30:00Z'),
  appointmentUpdatedAt: new Date('2026-11-25T05:00:00Z'),
  appointmentCreatedAt: new Date('2026-11-25T05:00:00Z'),
  scheduleVersion: 'event-created-1',
  status: 'confirmed',
  doctorId: 'doctor-1',
  doctorName: 'Doctor One',
  clinicServiceId: 'service-1',
  serviceName: 'General Consultation',
  patientName: 'Patient One',
  patientPhone: '9876543210',
};

function setup(enabled = true) {
  const repository = {
    listReminderCandidates: vi.fn().mockResolvedValue([]),
    listMissedAppointmentActionCandidates: vi.fn().mockResolvedValue([]),
    listDailyDigestCandidates: vi.fn().mockResolvedValue([]),
    listPendingAnnouncements: vi.fn().mockResolvedValue([]),
    listOptedInAnnouncementRecipients: vi.fn().mockResolvedValue([]),
    linkAnnouncementRecipient: vi.fn().mockResolvedValue({}),
    markAnnouncementCompleted: vi.fn().mockResolvedValue({}),
  };
  const outbox = {
    enqueue: vi.fn().mockResolvedValue({ id: 'event-1', status: 'pending' }),
    dispatchCommitted: vi.fn(async (events: unknown[]) => ({ queued: events.length, failed: 0 })),
    recoverPending: vi.fn().mockResolvedValue({ queued: 1, failed: 0 }),
  };
  const appointmentWhatsApp = {
    missedAction: vi.fn().mockResolvedValue(undefined),
    kick: vi.fn(),
  };
  const service = new NotificationSchedulerService(
    { db: {} } as DatabaseConnection,
    outbox as unknown as NotificationOutboxService,
    appointmentWhatsApp as unknown as AppointmentWhatsAppService,
    { EVOLUTION_ENABLED: enabled } as ApiEnv,
  );
  Object.defineProperty(service, 'repos', { value: { whatsappNotifications: repository } });
  return { service, repository, outbox, appointmentWhatsApp };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('scheduled WhatsApp notifications', () => {
  it('does not create or recover WhatsApp work while the channel is disabled', async () => {
    const h = setup(false);
    await expect(h.service.run(now)).resolves.toMatchObject({
      disabled: true,
      remindersQueued: 0,
      digestsQueued: 0,
      announcementsQueued: 0,
    });
    expect(h.repository.listReminderCandidates).not.toHaveBeenCalled();
    expect(h.repository.listMissedAppointmentActionCandidates).not.toHaveBeenCalled();
    expect(h.repository.listDailyDigestCandidates).not.toHaveBeenCalled();
    expect(h.repository.listPendingAnnouncements).not.toHaveBeenCalled();
    expect(h.outbox.enqueue).not.toHaveBeenCalled();
    expect(h.outbox.recoverPending).not.toHaveBeenCalled();
  });

  it('reconciles overdue pending appointments as missed actions with idempotent fan-out', async () => {
    const h = setup();
    h.repository.listMissedAppointmentActionCandidates.mockResolvedValue([
      { clinicId: 'clinic-1', appointmentId: 'pending-1' },
      { clinicId: 'clinic-2', appointmentId: 'pending-2' },
    ]);
    await h.service.run(now);
    expect(h.repository.listMissedAppointmentActionCandidates).toHaveBeenCalledWith(now);
    expect(h.appointmentWhatsApp.missedAction.mock.calls).toEqual([
      ['clinic-1', 'pending-1'],
      ['clinic-2', 'pending-2'],
    ]);
    expect(h.appointmentWhatsApp.kick).toHaveBeenCalledOnce();
  });
  it('opens the previous IST calendar report exactly at 08:00 IST', () => {
    expect(dailyDigestReportDate(new Date('2026-11-27T02:29:59.999Z'))).toBeNull();
    expect(dailyDigestReportDate(now)).toBe('2026-11-26');
    expect(dailyDigestReportDate(new Date('2026-11-27T18:29:59.999Z'))).toBe('2026-11-26');
    expect(dailyDigestReportDate(new Date('2026-11-27T18:30:00.000Z'))).toBeNull();
  });

  it('queues one reminder for each confirmed appointment starting within the next three hours', async () => {
    const h = setup();
    h.repository.listReminderCandidates.mockResolvedValue([
      appointment,
      {
        ...appointment,
        appointmentId: 'next-quarter-hour-check',
        appointmentStartUtc: new Date(now.getTime() + 165 * 60_000),
      },
      {
        ...appointment,
        appointmentId: 'late-confirmation',
        appointmentStartUtc: new Date(now.getTime() + 45 * 60_000),
      },
      { ...appointment, appointmentId: 'already-started', appointmentStartUtc: new Date(now) },
      {
        ...appointment,
        appointmentId: 'too-early',
        appointmentStartUtc: new Date(now.getTime() + 180 * 60_000 + 1),
      },
      { ...appointment, appointmentId: 'cancelled', status: 'cancelled' },
      { ...appointment, appointmentId: 'no-phone', patientPhone: null },
    ]);
    const result = await h.service.run(now);
    expect(
      h.outbox.enqueue.mock.calls.map(([event]) => [
        event.payload.appointment_id,
        event.payload.reminder_hours,
      ]),
    ).toEqual([
      ['appointment-1', 3],
      ['next-quarter-hour-check', 3],
      ['late-confirmation', 3],
    ]);
    expect(result.remindersQueued).toBe(3);
    expect(result).not.toHaveProperty('sent');
    expect(h.outbox.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'appointment.reminder',
        channel: 'whatsapp',
        recipientType: 'patient',
        recipientPhone: appointment.patientPhone,
        templateKey: 'whatsapp.reminder.patient',
        deduplicationKey: `appointment.reminder:${appointment.appointmentId}:${appointment.scheduleVersion}:3`,
        payload: expect.objectContaining({
          clinic_address: appointment.clinicAddress,
          appointment_start: appointment.appointmentStart,
          clinic_timezone: appointment.clinicTimezone,
          schedule_version: appointment.scheduleVersion,
          doctor_id: 'doctor-1',
          clinic_service_id: 'service-1',
          reminder_hours: 3,
        }),
      }),
      { deferQueue: true },
    );
  });

  it('awaits dispatch of a newly persisted reminder when outbox recovery is skipped', async () => {
    const h = setup();
    const reminder = { id: 'saved-reminder', status: 'pending' };
    h.repository.listReminderCandidates.mockResolvedValue([appointment]);
    h.outbox.enqueue.mockResolvedValueOnce(reminder);
    h.outbox.recoverPending.mockResolvedValue({ queued: 0, failed: 0 });
    let finishDispatch!: (result: { queued: number; failed: number }) => void;
    h.outbox.dispatchCommitted.mockReturnValueOnce(
      new Promise((resolve) => {
        finishDispatch = resolve;
      }),
    );

    const complete = vi.fn();
    const run = h.service.run(now);
    void run.then(complete, complete);
    await vi.waitFor(() => expect(h.outbox.dispatchCommitted).toHaveBeenCalledWith([reminder]));
    expect(complete).not.toHaveBeenCalled();

    finishDispatch({ queued: 1, failed: 0 });
    await expect(run).resolves.toMatchObject({
      remindersQueued: 1,
      outbox: { queued: 0, failed: 0 },
    });
  });

  it('queues the day-before reminder only when booked more than 24 hours ahead', async () => {
    const h = setup();
    const dayBefore = {
      ...appointment,
      appointmentStart: '2026-11-28 08:00:00',
      appointmentEnd: '2026-11-28 08:30:00',
      appointmentStartUtc: new Date('2026-11-28T02:30:00Z'),
      appointmentCreatedAt: new Date(now.getTime() - 1),
    };
    h.repository.listReminderCandidates.mockResolvedValue([
      dayBefore,
      {
        ...dayBefore,
        appointmentId: 'booked-exactly-24-hours-ahead',
        appointmentCreatedAt: new Date('2026-11-27T02:20:00Z'),
        appointmentStartUtc: new Date('2026-11-28T02:20:00Z'),
      },
      {
        ...dayBefore,
        appointmentId: 'booked-within-24-hours',
        appointmentCreatedAt: new Date('2026-11-27T02:25:00Z'),
        appointmentStartUtc: new Date('2026-11-28T02:20:00Z'),
      },
    ]);

    await expect(h.service.run(now)).resolves.toMatchObject({ remindersQueued: 1 });
    const dayBeforeEvent = h.outbox.enqueue.mock.calls[0]![0];
    expect(dayBeforeEvent.deduplicationKey).toBe(
      'appointment.reminder:appointment-1:event-created-1:24',
    );
    expect(dayBeforeEvent.payload.reminder_hours).toBe(24);

    h.repository.listReminderCandidates.mockResolvedValue([dayBefore]);
    h.outbox.enqueue.mockResolvedValueOnce({ id: 'saved-day-before-reminder', status: 'sent' });
    await expect(h.service.run(new Date('2026-11-27T02:45:00Z'))).resolves.toMatchObject({
      remindersQueued: 0,
    });
    expect(h.outbox.enqueue.mock.calls[1]![0].deduplicationKey).toBe(dayBeforeEvent.deduplicationKey);

    await expect(h.service.run(new Date('2026-11-27T23:30:00Z'))).resolves.toMatchObject({
      remindersQueued: 1,
    });
    expect(h.outbox.enqueue.mock.calls[2]![0]).toMatchObject({
      deduplicationKey: 'appointment.reminder:appointment-1:event-created-1:3',
      payload: { reminder_hours: 3 },
    });
  });

  it('reports reminder dispatch failure so the scheduler can retry the persisted notification', async () => {
    const h = setup();
    h.repository.listReminderCandidates.mockResolvedValue([appointment]);
    h.outbox.dispatchCommitted.mockResolvedValue({ queued: 0, failed: 1 });
    await expect(h.service.run(now)).rejects.toThrow('Some scheduled notifications');
    expect(h.outbox.recoverPending).toHaveBeenCalledWith(100);
  });

  it('reuses the reminder key on the next check and permits a revised appointment', async () => {
    const h = setup();
    h.repository.listReminderCandidates.mockResolvedValue([appointment]);
    await h.service.run(now);
    const nextCheck = new Date(now.getTime() + 15 * 60_000);
    h.repository.listReminderCandidates.mockResolvedValue([
      {
        ...appointment,
        patientName: 'Corrected name',
        appointmentUpdatedAt: new Date('2026-11-26T04:00:00Z'),
      },
    ]);
    // Another scheduler may have sent the reminder since this check selected the appointment.
    h.outbox.enqueue.mockResolvedValueOnce({ id: 'event-1', status: 'sent' });
    await expect(h.service.run(nextCheck)).resolves.toMatchObject({ remindersQueued: 0 });
    const original = h.outbox.enqueue.mock.calls[0]![0].deduplicationKey;
    expect(h.outbox.enqueue.mock.calls[1]![0].deduplicationKey).toBe(original);
    h.repository.listReminderCandidates.mockResolvedValue([
      {
        ...appointment,
        appointmentStart: '2026-11-27 11:15:00',
        appointmentStartUtc: new Date('2026-11-27T05:45:00Z'),
        scheduleVersion: 'event-rescheduled-1',
      },
    ]);
    await expect(h.service.run(nextCheck)).resolves.toMatchObject({ remindersQueued: 1 });
    expect(h.outbox.enqueue.mock.calls[2]![0].deduplicationKey).not.toBe(original);
  });

  it('continues other recipients after one reminder cannot be persisted and reports the failure', async () => {
    const h = setup();
    h.repository.listReminderCandidates.mockResolvedValue([
      appointment,
      { ...appointment, appointmentId: 'second-appointment', clinicId: 'other-clinic' },
    ]);
    h.outbox.enqueue.mockRejectedValueOnce(new Error('Database temporarily unavailable'));
    await expect(h.service.run(now)).rejects.toThrow('Some scheduled notifications');
    expect(h.outbox.enqueue).toHaveBeenCalledTimes(2);
    expect(h.outbox.enqueue).toHaveBeenLastCalledWith(
      expect.objectContaining({ clinicId: 'other-clinic' }),
      { deferQueue: true },
    );
    expect(h.outbox.dispatchCommitted).toHaveBeenCalledWith([{ id: 'event-1', status: 'pending' }]);
    expect(h.outbox.recoverPending).toHaveBeenCalledWith(100);
  });

  it('never broadcasts app announcements to patients even if a malformed batch contains one', async () => {
    const h = setup();
    h.repository.listPendingAnnouncements.mockResolvedValue([
      { id: 'announcement-1', category: 'app_release', title: 'Release', message: 'Update' },
    ]);
    h.repository.listOptedInAnnouncementRecipients.mockResolvedValue([
      {
        id: 'recipient-1',
        clinicId: 'clinic-1',
        recipientType: 'patient',
        recipientId: 'patient-1',
        patientId: 'patient-1',
        userId: null,
        phone: '9876543210',
        role: 'patient',
      },
    ]);
    await expect(h.service.run(now)).resolves.toMatchObject({ announcementsQueued: 0 });
    expect(h.outbox.enqueue).not.toHaveBeenCalled();
    expect(h.repository.linkAnnouncementRecipient).not.toHaveBeenCalled();
  });
  it('sends daily summaries to each actual admin phone without inventing revenue', async () => {
    const h = setup();
    h.repository.listDailyDigestCandidates.mockResolvedValue([
      {
        clinicId: 'clinic-1',
        clinicName: 'Clinic One',
        reportDate: '2026-11-26',
        bookedCount: 3,
        cancelledCount: 1,
        visitedCount: 2,
        noShowCount: 1,
        todayScheduleCount: 4,
        pendingCount: 2,
        actualRevenue: null,
        admins: [
          { userId: 'admin-1', phone: '9876543210' },
          { userId: 'admin-2', phone: '9876543211' },
          { userId: 'missing-phone', phone: null },
        ],
      },
    ]);
    await h.service.run(now);
    expect(h.repository.listDailyDigestCandidates).toHaveBeenCalledWith('2026-11-26');
    expect(h.outbox.enqueue).toHaveBeenCalledTimes(2);
    const [first, second] = h.outbox.enqueue.mock.calls.map(([event]) => event);
    expect(first).toMatchObject({
      templateKey: 'whatsapp.digest.admin',
      recipientPhone: '9876543210',
      payload: {
        bookings: 3,
        cancellations: 1,
        pending_approvals: 2,
        revenue: null,
        revenue_text: 'Not recorded',
      },
    });
    expect(first.deduplicationKey).not.toBe(second.deduplicationKey);
    await h.service.run(new Date('2026-11-27T02:29:59Z'));
    expect(h.repository.listDailyDigestCandidates).toHaveBeenCalledTimes(1);
  });

  it('does not scan or fan out pending app announcements even for opted-in portal users', async () => {
    const h = setup();
    h.repository.listPendingAnnouncements.mockResolvedValue([
      { id: 'announcement-1', title: 'Release', message: 'Update' },
    ]);
    h.repository.listOptedInAnnouncementRecipients.mockResolvedValue([
      { recipientType: 'user', role: 'doctor', phone: '9876543210' },
    ]);
    await expect(h.service.run(now)).resolves.toMatchObject({ announcementsQueued: 0 });
    expect(h.repository.listPendingAnnouncements).not.toHaveBeenCalled();
    expect(h.repository.listOptedInAnnouncementRecipients).not.toHaveBeenCalled();
    expect(h.repository.linkAnnouncementRecipient).not.toHaveBeenCalled();
    expect(h.repository.markAnnouncementCompleted).not.toHaveBeenCalled();
    expect(h.outbox.enqueue).not.toHaveBeenCalled();
    expect(h.outbox.recoverPending).toHaveBeenCalledWith(100);
  });

  it('keeps reminders working without consulting legacy announcement storage', async () => {
    const h = setup();
    h.repository.listPendingAnnouncements.mockRejectedValue(
      new Error('Legacy broadcast storage unavailable'),
    );
    h.repository.listReminderCandidates.mockResolvedValue([appointment]);
    await expect(h.service.run(now)).resolves.toMatchObject({
      announcementsQueued: 0,
      remindersQueued: 1,
    });
    expect(h.outbox.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({ templateKey: 'whatsapp.reminder.patient' }),
      { deferQueue: true },
    );
    expect(h.repository.listPendingAnnouncements).not.toHaveBeenCalled();
    expect(h.outbox.recoverPending).toHaveBeenCalledWith(100);
  });

  it('runs the same scheduler each minute in a worker and stops on shutdown', async () => {
    vi.useFakeTimers();
    const h = setup();
    const run = vi.spyOn(h.service, 'run').mockResolvedValue({
      skipped: true,
      remindersQueued: 0,
      digestsQueued: 0,
      announcementsQueued: 0,
    });
    h.service.startWorker();
    h.service.startWorker();
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(run).toHaveBeenCalledTimes(2);
    h.service.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('rejects invalid cron credentials before scheduling anything', async () => {
    const run = vi.fn().mockResolvedValue({ remindersQueued: 1 });
    const scheduleDueVoiceUsage = vi.fn();
    const controller = new NotificationSchedulerController(
      { run } as unknown as NotificationSchedulerService,
      { scheduleDueVoiceUsage } as unknown as ClinicAgentDeploymentService,
    );
    vi.stubEnv('CRON_SECRET', 'scheduler-test-secret');
    for (const credential of [undefined, '', 'Bearer wrong', 'scheduler-test-secret'])
      expect(() => controller.run(credential)).toThrow('A valid cron secret is required');
    expect(run).not.toHaveBeenCalled();
    expect(scheduleDueVoiceUsage).not.toHaveBeenCalled();
    await expect(controller.run('Bearer scheduler-test-secret')).resolves.toEqual({
      remindersQueued: 1,
      reminderLeadHours: 3,
      dayBeforeReminderLeadHours: 24,
    });
    expect(scheduleDueVoiceUsage).toHaveBeenCalledOnce();
    vi.stubEnv('CRON_SECRET', '');
    expect(() => controller.run('Bearer ')).toThrow('A valid cron secret is required');
  });
});
