import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiEnv } from '@vaidya/config';
import type { DatabaseConnection, NotificationEventRow } from '@vaidya/db';
import type { MessagingProvider } from '@vaidya/shared';
import { EvolutionDeliveryError } from '../src/common/adapters/evolution-messaging.provider';
import { NotificationDeliveryService } from '../src/modules/notification/notification-delivery.service';
import type { EmailService } from '../src/modules/email/email.service';
const { repository, whatsapp, clinics } = vi.hoisted(() => ({
  repository: {
    findById: vi.fn(),
    findSentByDeduplicationKey: vi.fn(),
    claimForProcessing: vi.fn(),
    markSent: vi.fn(),
    markFailed: vi.fn(),
    markUncertain: vi.fn(),
    markCancelled: vi.fn(),
  },
  whatsapp: {
    findAppointment: vi.fn(),
    listActiveClinicAdmins: vi.fn(),
    getUserPreferences: vi.fn(),
    findActivePortalUser: vi.fn(),
    findAnnouncement: vi.fn(),
    getAppointmentNotificationPolicies: vi.fn(),
  },
  clinics: { findClinicById: vi.fn() },
}));
vi.mock('@vaidya/db', () => ({
  createRepositories: () => ({
    notification: repository,
    whatsappNotifications: whatsapp,
    clinics,
  }),
}));
vi.mock('../src/modules/database/database.module', () => ({
  DATABASE_CONNECTION: Symbol('test-db'),
}));
const NOW = new Date('2026-11-27T02:00:00Z');
const CLINIC = '00000000-0000-0000-0000-000000000001',
  EVENT = '00000000-0000-0000-0000-000000000002',
  LEASE = '00000000-0000-0000-0000-000000000003';
function makeEvent(overrides: Partial<NotificationEventRow> = {}): NotificationEventRow {
  return {
    id: EVENT,
    clinicId: CLINIC,
    eventType: 'appointment.created',
    recipientType: 'patient',
    recipientPhone: '919876543210',
    recipientEmail: null,
    channel: 'whatsapp',
    templateKey: 'whatsapp.booking.patient',
    languageCode: null,
    payloadJson: {
      appointment_id: 'appointment-1',
      appointment_start: '2026-11-27 13:30:00',
      schedule_version: 'schedule-1',
      date: '1999-01-01',
      time: '00:00',
      clinic_address: 'Old clinic address',
      examination_notes: 'Private notes',
    },
    deduplicationKey: 'created:appointment-1:patient',
    status: 'pending',
    attemptCount: 0,
    maxAttempts: 3,
    providerResponseJson: null,
    lastError: null,
    scheduledAt: NOW,
    sentAt: null,
    createdAt: NOW,
    updatedAt: NOW,
    deliveryLeaseToken: LEASE,
    deliveryLeaseExpiresAt: new Date(NOW.getTime() + 120_000),
    providerMessageId: null,
    providerStatus: null,
    providerUpdatedAt: null,
    ...overrides,
  };
}
function appointment(overrides: Record<string, unknown> = {}) {
  return {
    clinicId: CLINIC,
    clinicName: 'Current Clinic',
    clinicAddress: '12 Lake Road, Chennai, Tamil Nadu, 600097',
    clinicTimezone: 'Asia/Kolkata',
    appointmentId: 'appointment-1',
    appointmentStart: '2026-11-27 13:30:00',
    appointmentEnd: '2026-11-27 14:00:00',
    appointmentStartUtc: new Date('2026-11-27T08:00:00Z'),
    appointmentCreatedAt: new Date('2026-11-25T08:00:00Z'),
    patientId: 'patient-1',
    patientName: 'Current Patient',
    patientPhone: '9876543210',
    doctorName: 'Doctor Current',
    doctorId: 'doctor-1',
    doctorUserId: 'doctor-user-1',
    doctorPhone: '9123456780',
    clinicServiceId: 'service-1',
    serviceName: 'Consultation',
    scheduleVersion: 'schedule-1',
    status: 'confirmed',
    ...overrides,
  };
}
let current: NotificationEventRow;
const messaging = { sendWhatsApp: vi.fn(), sendSms: vi.fn() };
const service = new NotificationDeliveryService(
  { db: {} } as DatabaseConnection,
  messaging as unknown as MessagingProvider,
  {} as EmailService,
  { WHATSAPP_DEFAULT_COUNTRY_CODE: '91' } as ApiEnv,
);
function payload() {
  return current.payloadJson as Record<string, unknown>;
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  current = makeEvent();
  repository.findById.mockImplementation(async () => [current]);
  repository.findSentByDeduplicationKey.mockResolvedValue([]);
  repository.claimForProcessing.mockImplementation(async () => {
    current = { ...current, status: 'processing' };
    return current;
  });
  repository.markSent.mockImplementation(async (_clinic, _id, response) => {
    current = { ...current, status: 'sent', providerResponseJson: response };
    return current;
  });
  repository.markFailed.mockImplementation(async () => ({ ...current, status: 'pending' }));
  repository.markUncertain.mockImplementation(async () => {
    current = { ...current, status: 'uncertain' };
    return current;
  });
  repository.markCancelled.mockImplementation(async () => {
    current = { ...current, status: 'cancelled' };
    return current;
  });
  whatsapp.findAppointment.mockResolvedValue(appointment());
  whatsapp.listActiveClinicAdmins.mockResolvedValue([{ userId: 'admin-1', phone: '9988776655' }]);
  whatsapp.getUserPreferences.mockResolvedValue({ majorUpdatesOptIn: true });
  whatsapp.findActivePortalUser.mockResolvedValue({
    userId: 'admin-1',
    role: 'clinic_admin',
    phone: '9988776655',
  });
  whatsapp.findAnnouncement.mockResolvedValue({
    id: 'announcement-1',
    clinicId: null,
    status: 'completed',
    category: 'policy_change',
    title: 'Current title',
    message: 'Approved announcement',
  });
  whatsapp.getAppointmentNotificationPolicies.mockResolvedValue({
    pending_appointment: { clinic_admin: false, doctor: false },
    confirmed_appointment: { clinic_admin: true, doctor: true },
    cancelled_appointment: { clinic_admin: true, doctor: true },
    missed_appointment_actions: { clinic_admin: false, doctor: false },
    visited_appointment: { clinic_admin: false, doctor: false },
    reschedule_cancel_requests: { clinic_admin: true, doctor: true },
  });
  clinics.findClinicById.mockResolvedValue([{ id: CLINIC, name: 'Current Clinic', active: true }]);
  messaging.sendWhatsApp.mockResolvedValue({ providerMessageId: 'receipt-123' });
});
afterEach(() => vi.useRealTimers());
describe('WhatsApp send policy', () => {
  it('uses fresh details and the lease, stores the receipt once, and drops stale dates/medical fields', async () => {
    await service.deliverNotificationEvent(CLINIC, EVENT);
    expect(messaging.sendWhatsApp).toHaveBeenCalledWith({
      recipient: '919876543210',
      templateKey: 'whatsapp.booking.patient',
      payload: expect.objectContaining({
        patient_name: 'Current Patient',
        clinic_name: 'Current Clinic',
        clinic_address: '12 Lake Road, Chennai, Tamil Nadu, 600097',
        appointment_start: '2026-11-27 13:30:00',
      }),
    });
    const sent = messaging.sendWhatsApp.mock.calls[0]?.[0].payload;
    expect(sent).not.toHaveProperty('date');
    expect(sent).not.toHaveProperty('examination_notes');
    expect(sent.clinic_address).not.toBe('Old clinic address');
    expect(repository.markSent).toHaveBeenCalledWith(
      CLINIC,
      EVENT,
      { providerMessageId: 'receipt-123', provider_message_id: 'receipt-123', channel: 'whatsapp' },
      LEASE,
    );
    await service.deliverNotificationEvent(CLINIC, EVENT);
    expect(messaging.sendWhatsApp).toHaveBeenCalledOnce();
  });
  it.each(['sent', 'cancelled', 'uncertain', 'processing'])(
    'does not reclaim %s notifications',
    async (status) => {
      current = makeEvent({ status });
      await service.deliverNotificationEvent(CLINIC, EVENT);
      expect(repository.claimForProcessing).not.toHaveBeenCalled();
    },
  );
  it.each(['notification.generic', 'cancel.completed', 'whatsapp.otp', 'whatsapp.reminder.doctor'])(
    'blocks unapproved outbox key %s',
    async (templateKey) => {
      current = makeEvent({ templateKey });
      await service.deliverNotificationEvent(CLINIC, EVENT);
      expect(messaging.sendWhatsApp).not.toHaveBeenCalled();
      expect(repository.markCancelled).toHaveBeenCalled();
    },
  );
  it.each([
    { eventType: 'staff.callback_request' },
    { recipientType: 'doctor' },
    { recipientPhone: '919999999999' },
    { payloadJson: {} },
    { clinicId: 'other-clinic' },
  ])('rejects mismatched routing %j', async (overrides) => {
    current = makeEvent(overrides);
    await service.deliverNotificationEvent(CLINIC, EVENT);
    expect(messaging.sendWhatsApp).not.toHaveBeenCalled();
  });
  it.each(['cancelled', 'visited', 'no_show'])(
    'discards a delayed booking after %s',
    async (status) => {
      whatsapp.findAppointment.mockResolvedValue(appointment({ status }));
      await service.deliverNotificationEvent(CLINIC, EVENT);
      expect(messaging.sendWhatsApp).not.toHaveBeenCalled();
    },
  );
  it.each(['reschedule', 'cancel'])('sends a valid current %s', async (action) => {
    current = makeEvent({
      eventType: action === 'cancel' ? 'appointment.cancelled' : 'appointment.rescheduled',
      templateKey: `whatsapp.${action}.patient`,
    });
    whatsapp.findAppointment.mockResolvedValue(
      appointment({ status: action === 'cancel' ? 'cancelled' : 'confirmed' }),
    );
    await service.deliverNotificationEvent(CLINIC, EVENT);
    expect(messaging.sendWhatsApp).toHaveBeenCalledOnce();
  });
  it('suppresses an old schedule version and a cancellation after restoration', async () => {
    current = makeEvent({
      eventType: 'appointment.rescheduled',
      templateKey: 'whatsapp.reschedule.patient',
    });
    whatsapp.findAppointment.mockResolvedValue(appointment({ scheduleVersion: 'schedule-2' }));
    await service.deliverNotificationEvent(CLINIC, EVENT);
    current = makeEvent({
      eventType: 'appointment.cancelled',
      templateKey: 'whatsapp.cancel.patient',
    });
    whatsapp.findAppointment.mockResolvedValue(appointment());
    await service.deliverNotificationEvent(CLINIC, EVENT);
    expect(messaging.sendWhatsApp).not.toHaveBeenCalled();
  });
  it.each(['doctor', 'admin'])('requires the current %s user and phone', async (role) => {
    const options = {
      templateKey: `whatsapp.booking.${role}`,
      recipientType: role === 'admin' ? 'clinic_admin' : 'doctor',
      recipientPhone: role === 'admin' ? '919988776655' : '919123456780',
    };
    current = makeEvent({
      ...options,
      payloadJson: {
        ...payload(),
        recipient_user_id: role === 'admin' ? 'admin-1' : 'doctor-user-1',
      },
    });
    await service.deliverNotificationEvent(CLINIC, EVENT);
    expect(messaging.sendWhatsApp).toHaveBeenCalledOnce();
    current = makeEvent({
      ...options,
      payloadJson: { ...payload(), recipient_user_id: 'wrong-user' },
    });
    await service.deliverNotificationEvent(CLINIC, EVENT);
    expect(messaging.sendWhatsApp).toHaveBeenCalledOnce();
  });
  it('re-checks the current clinic role policy before sending a queued staff update', async () => {
    current = makeEvent({
      eventType: 'appointment.confirmed',
      templateKey: 'whatsapp.confirmed.doctor',
      recipientType: 'doctor',
      recipientPhone: '919123456780',
      payloadJson: { ...payload(), recipient_user_id: 'doctor-user-1' },
    });
    whatsapp.getAppointmentNotificationPolicies.mockResolvedValueOnce({
      pending_appointment: { clinic_admin: false, doctor: false },
      confirmed_appointment: { clinic_admin: true, doctor: false },
      cancelled_appointment: { clinic_admin: true, doctor: true },
      missed_appointment_actions: { clinic_admin: false, doctor: false },
      visited_appointment: { clinic_admin: false, doctor: false },
      reschedule_cancel_requests: { clinic_admin: true, doctor: true },
    });
    await service.deliverNotificationEvent(CLINIC, EVENT);
    expect(messaging.sendWhatsApp).not.toHaveBeenCalled();

    current = makeEvent({
      eventType: 'appointment.confirmed',
      templateKey: 'whatsapp.confirmed.doctor',
      recipientType: 'doctor',
      recipientPhone: '919123456780',
      payloadJson: { ...payload(), recipient_user_id: 'doctor-user-1' },
    });
    await service.deliverNotificationEvent(CLINIC, EVENT);
    expect(messaging.sendWhatsApp).toHaveBeenCalledOnce();
  });
  it('does not begin HTTP after lease expiry', async () => {
    current = makeEvent({ deliveryLeaseExpiresAt: new Date(NOW.getTime() - 1) });
    await service.deliverNotificationEvent(CLINIC, EVENT);
    expect(messaging.sendWhatsApp).not.toHaveBeenCalled();
    expect(repository.markCancelled).toHaveBeenCalledWith(
      CLINIC,
      EVENT,
      'whatsapp_delivery_lease_expired',
    );
  });
});
describe('appointment reminder windows', () => {
  it('requires a confirmed appointment and the current patient identity', async () => {
    const reminder = {
      eventType: 'appointment.reminder',
      templateKey: 'whatsapp.reminder.patient',
      payloadJson: { ...payload(), reminder_hours: 3 },
    };
    current = makeEvent(reminder);
    whatsapp.findAppointment.mockResolvedValue(
      appointment({
        status: 'pending_confirmation',
        appointmentStartUtc: new Date(NOW.getTime() + 58 * 60_000),
      }),
    );
    await service.deliverNotificationEvent(CLINIC, EVENT);
    expect(messaging.sendWhatsApp).not.toHaveBeenCalled();
    current = makeEvent({
      ...reminder,
      payloadJson: { ...reminder.payloadJson, recipient_patient_id: 'other-patient' },
    });
    whatsapp.findAppointment.mockResolvedValue(
      appointment({ appointmentStartUtc: new Date(NOW.getTime() + 58 * 60_000) }),
    );
    await service.deliverNotificationEvent(CLINIC, EVENT);
    expect(messaging.sendWhatsApp).not.toHaveBeenCalled();
  });
  it.each([
    { lead: 3, minutes: 180, sends: true },
    { lead: 3, minutes: 165, sends: true },
    { lead: 3, minutes: 120, sends: true },
    { lead: 3, minutes: 1, sends: true },
    { lead: 3, minutes: 181, sends: false },
    { lead: 3, minutes: 0, sends: false },
    { lead: 3, minutes: -1, sends: false },
    { lead: 1, minutes: 58, sends: false },
    { lead: 24, minutes: 1441, sends: false },
    { lead: 24, minutes: 1440, sends: true },
    { lead: 24, minutes: 1425, sends: true },
    { lead: 24, minutes: 1410, sends: true },
    { lead: 24, minutes: 1409, sends: false },
    { lead: 24, minutes: 1425, bookedMinutesAhead: 1441, sends: true },
    { lead: 24, minutes: 1425, bookedMinutesAhead: 1440, sends: false },
    { lead: 24, minutes: 1425, bookedMinutesAhead: 1439, sends: false },
    { lead: 24, minutes: 170, sends: false },
  ])(
    'checks $lead hour reminder at $minutes minutes remaining',
    async ({ lead, minutes, bookedMinutesAhead = 2880, sends }) => {
      current = makeEvent({
        eventType: 'appointment.reminder',
        templateKey: 'whatsapp.reminder.patient',
        payloadJson: { ...payload(), reminder_hours: lead },
      });
      const start = NOW.getTime() + minutes * 60_000;
      whatsapp.findAppointment.mockResolvedValue(
        appointment({
          appointmentStartUtc: new Date(start),
          appointmentCreatedAt: new Date(start - bookedMinutesAhead * 60_000),
        }),
      );
      await service.deliverNotificationEvent(CLINIC, EVENT);
      await service.deliverNotificationEvent(CLINIC, EVENT);
      expect(messaging.sendWhatsApp).toHaveBeenCalledTimes(sends ? 1 : 0);
    },
  );
});
describe('announcements and digests', () => {
  function announcement() {
    current = makeEvent({
      eventType: 'app.major_update',
      templateKey: 'whatsapp.major_update',
      recipientType: 'clinic_admin',
      recipientPhone: '919988776655',
      payloadJson: {
        announcement_id: 'announcement-1',
        recipient_user_id: 'admin-1',
        title: 'Old title',
        message: 'Stale message',
      },
    });
  }
  it('cancels a previously queued app update even when its account opted in', async () => {
    announcement();
    await service.deliverNotificationEvent(CLINIC, EVENT);
    expect(messaging.sendWhatsApp).not.toHaveBeenCalled();
    expect(repository.markCancelled).toHaveBeenCalled();
    expect(whatsapp.getUserPreferences).not.toHaveBeenCalled();
    expect(whatsapp.findAnnouncement).not.toHaveBeenCalled();
  });
  it.each(['opted_out', 'inactive', 'other_clinic', 'removed', 'patient'])(
    'suppresses announcement for %s',
    async (condition) => {
      announcement();
      if (condition === 'opted_out')
        whatsapp.getUserPreferences.mockResolvedValue({ majorUpdatesOptIn: false });
      if (condition === 'inactive') whatsapp.findActivePortalUser.mockResolvedValue(null);
      if (condition === 'other_clinic')
        whatsapp.findAnnouncement.mockResolvedValue({
          clinicId: 'other-clinic',
          status: 'published',
        });
      if (condition === 'removed') whatsapp.findAnnouncement.mockResolvedValue(null);
      if (condition === 'patient') current.recipientType = 'patient';
      await service.deliverNotificationEvent(CLINIC, EVENT);
      expect(messaging.sendWhatsApp).not.toHaveBeenCalled();
    },
  );
  it('sends a digest only to a current admin and never invents revenue', async () => {
    current = makeEvent({
      eventType: 'clinic.daily_digest',
      templateKey: 'whatsapp.digest.admin',
      recipientType: 'clinic_admin',
      recipientPhone: '919988776655',
      payloadJson: {
        recipient_user_id: 'admin-1',
        report_date: '2026-11-26',
        bookings: 4,
        cancellations: 1,
        pending_approvals: 2,
        revenue: 9999,
      },
    });
    await service.deliverNotificationEvent(CLINIC, EVENT);
    expect(messaging.sendWhatsApp).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ revenue: null, revenue_text: 'Not recorded' }),
      }),
    );
    current = makeEvent({
      ...current,
      status: 'pending',
      payloadJson: { ...payload(), recipient_user_id: 'former-admin' },
    });
    await service.deliverNotificationEvent(CLINIC, EVENT);
    expect(messaging.sendWhatsApp).toHaveBeenCalledOnce();
  });
});
describe('uncertain delivery and safe retries', () => {
  it.each(['timeout', 'network_error', 'invalid_response', 'provider_unavailable'] as const)(
    'never automatically repeats %s',
    async (reason) => {
      messaging.sendWhatsApp.mockRejectedValueOnce(new EvolutionDeliveryError(reason));
      await service.deliverNotificationEvent(CLINIC, EVENT);
      expect(repository.markUncertain).toHaveBeenCalledWith(
        CLINIC,
        EVENT,
        `whatsapp_${reason}`,
        LEASE,
      );
      expect(repository.markFailed).not.toHaveBeenCalled();
      await service.deliverNotificationEvent(CLINIC, EVENT);
      expect(messaging.sendWhatsApp).toHaveBeenCalledOnce();
    },
  );
  it.each([
    'provider_disabled',
    'authentication_failed',
    'request_rejected',
    'rate_limited',
  ] as const)('retries definitive %s safely', async (reason) => {
    messaging.sendWhatsApp.mockRejectedValueOnce(new EvolutionDeliveryError(reason));
    await service.deliverNotificationEvent(CLINIC, EVENT);
    expect(repository.markFailed).toHaveBeenCalledWith({
      clinicId: CLINIC,
      notificationEventId: EVENT,
      error: `whatsapp_${reason}`,
      leaseToken: LEASE,
      ...(reason === 'rate_limited' ? { retryDelayMs: 60_000 } : {}),
    });
    expect(repository.markUncertain).not.toHaveBeenCalled();
  });
  it('retries a failed lookup before HTTP without leaking its raw error', async () => {
    whatsapp.findAppointment.mockRejectedValueOnce(new Error('private patient and apikey details'));
    await service.deliverNotificationEvent(CLINIC, EVENT);
    expect(messaging.sendWhatsApp).not.toHaveBeenCalled();
    expect(repository.markFailed).toHaveBeenCalledWith({
      clinicId: CLINIC,
      notificationEventId: EVENT,
      error: 'whatsapp_pre_send_check_failed',
      leaseToken: LEASE,
    });
    expect(repository.markUncertain).not.toHaveBeenCalled();
  });
  it.each([undefined, '', '  '])(
    'treats missing receipt %j as uncertain',
    async (providerMessageId) => {
      messaging.sendWhatsApp.mockResolvedValueOnce({ providerMessageId });
      await service.deliverNotificationEvent(CLINIC, EVENT);
      expect(repository.markUncertain).toHaveBeenCalledWith(
        CLINIC,
        EVENT,
        'whatsapp_invalid_response',
        LEASE,
      );
      expect(repository.markSent).not.toHaveBeenCalled();
    },
  );
  it('does not store a raw unknown provider exception', async () => {
    messaging.sendWhatsApp.mockRejectedValueOnce(new Error('apikey=secret and patient=9876543210'));
    await service.deliverNotificationEvent(CLINIC, EVENT);
    expect(repository.markUncertain).toHaveBeenCalledWith(
      CLINIC,
      EVENT,
      'whatsapp_unconfirmed_delivery',
      LEASE,
    );
  });
});
