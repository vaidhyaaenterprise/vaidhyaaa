import { Logger } from '@nestjs/common';
import { parseApiEnv } from '@vaidya/config';
import { type Database, type DatabaseConnection } from '@vaidya/db';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppointmentWhatsAppService } from '../src/modules/notification/appointment-whatsapp.service';
import { type NotificationOutboxService } from '../src/modules/notification/notification-outbox.service';

const mocks = vi.hoisted(() => ({
  findAppointment: vi.fn(),
  listActiveClinicAdmins: vi.fn(),
  cancelPendingAppointmentReminders: vi.fn(),
  scheduleBackgroundWork: vi.fn(),
}));
vi.mock('@vaidya/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vaidya/db')>()),
  createRepositories: () => ({ whatsappNotifications: mocks }),
}));
vi.mock('../src/common/jobs/background-work', () => ({
  scheduleBackgroundWork: mocks.scheduleBackgroundWork,
}));

const appointment = {
  clinicId: 'clinic-1',
  clinicName: 'Care Clinic',
  clinicTimezone: 'Asia/Kolkata',
  appointmentId: 'appointment-1',
  appointmentStart: '2026-12-01 09:30:00',
  appointmentEnd: '2026-12-01 10:00:00',
  scheduleVersion: 'schedule-2',
  status: 'confirmed',
  patientId: 'patient-1',
  patientName: 'Patient Private Name',
  patientPhone: '9876543210',
  doctorId: 'doctor-1',
  doctorName: 'Doctor Private Name',
  doctorUserId: 'doctor-user-1',
  doctorPhone: '+91 98765 43211',
  clinicServiceId: 'service-1',
  serviceName: 'General Consultation',
  reasonForVisit: 'PRIVATE CLINICAL DETAILS',
};
const tx = { transaction: 'current' } as unknown as Database;
let enqueue: ReturnType<typeof vi.fn>;
let recoverPending: ReturnType<typeof vi.fn>;
let warning: ReturnType<typeof vi.spyOn>;

function service(enabled = true) {
  const env = parseApiEnv({
    NODE_ENV: 'test',
    APP_ENV: 'local',
    DATABASE_URL: 'postgresql://postgres:postgres@localhost:5433/test',
    JWT_SECRET: 'test-secret',
    EVOLUTION_ENABLED: String(enabled),
    ...(enabled
      ? {
          EVOLUTION_API_URL: 'https://evolution.example.test',
          EVOLUTION_API_KEY: 'test-key',
          EVOLUTION_INSTANCE: 'test-instance',
        }
      : {}),
  });
  return new AppointmentWhatsAppService(
    env,
    { db: {} } as DatabaseConnection,
    { enqueue, recoverPending } as unknown as NotificationOutboxService,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findAppointment.mockResolvedValue({ ...appointment });
  mocks.listActiveClinicAdmins.mockResolvedValue([
    { userId: 'admin-1', name: 'Admin One', phone: '9876543212' },
    { userId: 'admin-2', name: 'Admin Two', phone: '+919876543213' },
  ]);
  mocks.cancelPendingAppointmentReminders.mockResolvedValue([]);
  enqueue = vi.fn().mockResolvedValue({ id: 'event-1', status: 'pending' });
  recoverPending = vi.fn().mockResolvedValue({ queued: 1, failed: 0 });
  warning = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
});

describe('appointment WhatsApp fan-out', () => {
  it('persists patient, doctor and every active admin notification in the booking transaction', async () => {
    await service().created('clinic-1', 'appointment-1', tx);
    expect(mocks.findAppointment).toHaveBeenCalledWith('clinic-1', 'appointment-1', tx);
    expect(mocks.listActiveClinicAdmins).toHaveBeenCalledWith('clinic-1', tx);
    expect(enqueue).toHaveBeenCalledTimes(4);
    expect(enqueue.mock.calls.map(([input]) => input.templateKey)).toEqual([
      'whatsapp.booking.patient',
      'whatsapp.booking.doctor',
      'whatsapp.booking.admin',
      'whatsapp.booking.admin',
    ]);
    for (const [input, options] of enqueue.mock.calls) {
      expect(input).toMatchObject({
        clinicId: 'clinic-1',
        eventType: 'appointment.created',
        channel: 'whatsapp',
        payload: {
          appointment_id: 'appointment-1',
          appointment_start: appointment.appointmentStart,
          appointment_end: appointment.appointmentEnd,
          clinic_name: 'Care Clinic',
          clinic_timezone: 'Asia/Kolkata',
          patient_id: 'patient-1',
          patient_name: appointment.patientName,
          doctor_id: 'doctor-1',
          doctor_name: appointment.doctorName,
          clinic_service_id: 'service-1',
          booking_status: 'confirmed',
          schedule_version: 'schedule-2',
          reason: 'Not provided',
        },
      });
      expect(options).toEqual({ db: tx, deferQueue: true });
      expect(JSON.stringify(input)).not.toContain('PRIVATE CLINICAL DETAILS');
    }
    expect(enqueue.mock.calls[0]![0]).toMatchObject({
      recipientType: 'patient',
      recipientPhone: '919876543210',
    });
    expect(enqueue.mock.calls[0]![0].payload).not.toHaveProperty('recipient_user_id');
    expect(enqueue.mock.calls[1]![0]).toMatchObject({
      recipientType: 'doctor',
      recipientPhone: '919876543211',
      payload: { recipient_user_id: 'doctor-user-1' },
    });
    expect(enqueue.mock.calls[2]![0].payload.recipient_user_id).toBe('admin-1');
    expect(enqueue.mock.calls[3]![0].payload.recipient_user_id).toBe('admin-2');
    expect(mocks.scheduleBackgroundWork).not.toHaveBeenCalled();
    expect(recoverPending).not.toHaveBeenCalled();
  });

  it('performs no repository reads, reminder changes or delivery when disabled', async () => {
    const notifications = service(false);
    await notifications.created('clinic-1', 'appointment-1', tx);
    await notifications.changed('clinic-1', 'appointment-1', 'cancel', { tx });
    notifications.kick();
    expect(mocks.findAppointment).not.toHaveBeenCalled();
    expect(mocks.listActiveClinicAdmins).not.toHaveBeenCalled();
    expect(mocks.cancelPendingAppointmentReminders).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
    expect(mocks.scheduleBackgroundWork).not.toHaveBeenCalled();
  });

  it('deduplicates normalized numbers once per role while retaining distinct audiences', async () => {
    mocks.findAppointment.mockResolvedValue({ ...appointment, doctorPhone: '+919876543210' });
    mocks.listActiveClinicAdmins.mockResolvedValue([
      { userId: 'admin-1', phone: '9876543210' },
      { userId: 'admin-duplicate', phone: '+91 98765 43210' },
    ]);
    await service().created('clinic-1', 'appointment-1', tx);
    expect(enqueue).toHaveBeenCalledTimes(3);
    expect(enqueue.mock.calls.map(([input]) => input.recipientType)).toEqual([
      'patient',
      'doctor',
      'clinic_admin',
    ]);
    expect(new Set(enqueue.mock.calls.map(([input]) => input.deduplicationKey)).size).toBe(3);
  });

  it('skips missing or invalid phones without logging names, numbers or clinical data', async () => {
    mocks.findAppointment.mockResolvedValue({ ...appointment, doctorPhone: null });
    mocks.listActiveClinicAdmins.mockResolvedValue([
      { userId: 'admin-1', phone: null },
      { userId: 'admin-2', phone: '120363012345@g.us' },
      { userId: 'admin-3', phone: '9876543213' },
    ]);
    await service().created('clinic-1', 'appointment-1', tx);
    expect(enqueue).toHaveBeenCalledTimes(2);
    expect(warning).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(warning.mock.calls)).not.toMatch(/98765|120363|Private|CLINICAL/);
  });

  it.each(['reschedule', 'cancel'] as const)(
    'invalidates reminders before preparing %s events with the actual action reason',
    async (action) => {
      await service().changed('clinic-1', 'appointment-1', action, {
        reason: ' Doctor unavailable ',
        previousStart: '2026-12-01 09:00:00',
        tx,
      });
      expect(mocks.cancelPendingAppointmentReminders).toHaveBeenCalledWith(
        'clinic-1',
        'appointment-1',
        tx,
      );
      expect(mocks.cancelPendingAppointmentReminders.mock.invocationCallOrder[0]).toBeLessThan(
        mocks.findAppointment.mock.invocationCallOrder[0]!,
      );
      expect(enqueue.mock.calls[0]![0]).toMatchObject({
        eventType: action === 'cancel' ? 'appointment.cancelled' : 'appointment.rescheduled',
        templateKey: `whatsapp.${action}.patient`,
        payload: {
          reason: 'Doctor unavailable',
          previous_appointment_start: '2026-12-01 09:00:00',
        },
      });
      expect(JSON.stringify(enqueue.mock.calls)).not.toContain('PRIVATE CLINICAL DETAILS');
    },
  );

  it('keeps booking deduplication stable but gives each actual change a distinct event identity', async () => {
    const notifications = service();
    await notifications.created('clinic-1', 'appointment-1');
    await notifications.created('clinic-1', 'appointment-1');
    expect(enqueue.mock.calls[0]![0].deduplicationKey).toBe(
      enqueue.mock.calls[4]![0].deduplicationKey,
    );
    expect(enqueue.mock.calls[0]![1]).toEqual({ deferQueue: false });
    enqueue.mockClear();
    await notifications.changed('clinic-1', 'appointment-1', 'reschedule');
    await notifications.changed('clinic-1', 'appointment-1', 'reschedule');
    expect(enqueue.mock.calls[0]![0].deduplicationKey).not.toBe(
      enqueue.mock.calls[4]![0].deduplicationKey,
    );
    expect(enqueue.mock.calls[0]![0].payload.reason).toBe('Not provided');
  });

  it('propagates missing snapshot and database failures to roll back the caller transaction', async () => {
    mocks.findAppointment.mockResolvedValue(null);
    await expect(service().created('clinic-1', 'appointment-1', tx)).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
    });
    expect(enqueue).not.toHaveBeenCalled();
    mocks.findAppointment.mockResolvedValue(appointment);
    const failure = new Error('outbox database write failed');
    enqueue.mockResolvedValueOnce({ id: 'first' }).mockRejectedValueOnce(failure);
    await expect(service().created('clinic-1', 'appointment-1', tx)).rejects.toBe(failure);
    expect(enqueue).toHaveBeenCalledTimes(2);
    expect(enqueue.mock.calls.every(([, options]) => options.db === tx)).toBe(true);
    expect(mocks.scheduleBackgroundWork).not.toHaveBeenCalled();
  });

  it('propagates reminder invalidation failures before writing any change notification', async () => {
    const failure = new Error('reminder invalidation failed');
    mocks.cancelPendingAppointmentReminders.mockRejectedValueOnce(failure);
    await expect(service().changed('clinic-1', 'appointment-1', 'cancel', { tx })).rejects.toBe(
      failure,
    );
    expect(mocks.findAppointment).not.toHaveBeenCalled();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('starts recovery only on explicit post-commit kick and sanitizes failure logs', async () => {
    const notifications = service();
    notifications.kick();
    expect(recoverPending).not.toHaveBeenCalled();
    const operation = mocks.scheduleBackgroundWork.mock.calls[0]![0] as () => Promise<unknown>;
    recoverPending.mockRejectedValueOnce(new Error('PRIVATE PROVIDER CREDENTIALS'));
    await expect(operation()).resolves.toBeUndefined();
    expect(recoverPending).toHaveBeenCalledWith(100);
    expect(JSON.stringify(warning.mock.calls)).not.toContain('PRIVATE');
  });
});
