import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseConnection } from '@vaidya/db';
import type { MessagingProvider } from '@vaidya/shared';
import type { ApiEnv } from '@vaidya/config';
import { EmailService } from '../src/modules/email/email.service';
import { NotificationDeliveryService } from '../src/modules/notification/notification-delivery.service';

const { repository } = vi.hoisted(() => ({
  repository: {
    findById: vi.fn(),
    findSentByDeduplicationKey: vi.fn(),
    claimForProcessing: vi.fn(),
    ownsDeliveryLease: vi.fn(),
    markSent: vi.fn(),
    markFailed: vi.fn(),
    markCancelled: vi.fn(),
    listClinicUsers: vi.fn(),
  },
}));
vi.mock('@vaidya/db', () => ({
  createRepositories: () => ({
    notification: repository,
    auth: { listClinicUsers: repository.listClinicUsers },
  }),
}));
vi.mock('../src/modules/database/database.module', () => ({
  DATABASE_CONNECTION: Symbol('test-db'),
}));

const CLINIC_ID = '00000000-0000-0000-0000-000000000001';
const EVENT_ID = '00000000-0000-0000-0000-000000000201';
function adminRecipient() {
  return {
    membership: {
      clinicId: CLINIC_ID,
      userId: 'admin-1',
      role: 'clinic_admin',
      active: true,
      deletedAt: null as Date | null,
    },
    user: { id: 'admin-1', active: true, email: ' ADMIN@EXAMPLE.TEST ' as string | null },
  };
}
const event = {
  id: EVENT_ID,
  clinicId: CLINIC_ID,
  status: 'pending',
  channel: 'email',
  recipientType: 'clinic_admin',
  recipientPhone: '9876543210',
  recipientEmail: ' admin@example.test ',
  templateKey: 'staff.pending_appointment',
  deduplicationKey: 'pending-appointment:1',
  payloadJson: {
    clinic_name: 'Example Clinic',
    appointment_date: '2026-11-26',
    appointment_time: '10:30',
  },
};
const email = { sendNotificationEmail: vi.fn() };
const messaging = { sendSms: vi.fn(), sendWhatsApp: vi.fn() };
const service = new NotificationDeliveryService(
  { db: {} } as DatabaseConnection,
  messaging as unknown as MessagingProvider,
  email as unknown as EmailService,
  { WHATSAPP_DEFAULT_COUNTRY_CODE: '91' } as ApiEnv,
);

beforeEach(() => {
  vi.resetAllMocks();
  repository.findById.mockResolvedValue([event]);
  repository.findSentByDeduplicationKey.mockResolvedValue([]);
  repository.claimForProcessing.mockResolvedValue(event);
  repository.ownsDeliveryLease.mockResolvedValue(true);
  repository.markSent.mockImplementation(async (_clinic, _id, providerResponse) => ({
    ...event,
    status: 'sent',
    providerResponseJson: providerResponse,
  }));
  repository.markFailed.mockResolvedValue({ ...event, status: 'pending', attemptCount: 1 });
  repository.listClinicUsers.mockResolvedValue([adminRecipient()]);
  email.sendNotificationEmail.mockResolvedValue({ messageId: '<real-email-provider-id>' });
});

describe('notification delivery retries and existing channels', () => {
  it('skips sending if the clinic closes after the worker claimed the notification', async () => {
    repository.ownsDeliveryLease.mockResolvedValueOnce(false);
    await expect(service.deliverNotificationEvent(CLINIC_ID, EVENT_ID)).resolves.toBeNull();
    expect(email.sendNotificationEmail).not.toHaveBeenCalled();
    expect(repository.markSent).not.toHaveBeenCalled();
  });

  it('keeps provider failures in the normal retry flow and reuses the same email idempotency key', async () => {
    email.sendNotificationEmail.mockRejectedValueOnce(new Error('Email provider unavailable'));
    await service.deliverNotificationEvent(CLINIC_ID, EVENT_ID);
    expect(repository.markFailed).toHaveBeenCalledWith({
      clinicId: CLINIC_ID,
      notificationEventId: EVENT_ID,
      error: 'Email provider unavailable',
    });
    expect(repository.markSent).not.toHaveBeenCalled();
    await service.deliverNotificationEvent(CLINIC_ID, EVENT_ID);
    expect(email.sendNotificationEmail).toHaveBeenCalledTimes(2);
    const [first, retry] = email.sendNotificationEmail.mock.calls.map((call) => call[0]);
    expect(retry).toEqual(first);
    expect(repository.markSent).toHaveBeenCalledOnce();
  });

  it('does not mark email as sent when the provider has no message identifier', async () => {
    email.sendNotificationEmail.mockResolvedValueOnce({ messageId: '' });
    await service.deliverNotificationEvent(CLINIC_ID, EVENT_ID);
    expect(repository.markFailed).toHaveBeenCalledWith(
      expect.objectContaining({
        error: 'The email provider did not confirm delivery.',
      }),
    );
    expect(repository.markSent).not.toHaveBeenCalled();
  });

  it('does not resend completed notifications or claim a duplicate business event', async () => {
    repository.findById.mockResolvedValueOnce([{ ...event, status: 'sent' }]);
    const result = await service.deliverNotificationEvent(CLINIC_ID, EVENT_ID);
    expect(result?.status).toBe('sent');
    expect(repository.claimForProcessing).not.toHaveBeenCalled();
    expect(email.sendNotificationEmail).not.toHaveBeenCalled();
    repository.findSentByDeduplicationKey.mockResolvedValueOnce([
      { ...event, id: 'earlier-event' },
    ]);
    await service.deliverNotificationEvent(CLINIC_ID, EVENT_ID);
    expect(repository.markCancelled).toHaveBeenCalledWith(
      CLINIC_ID,
      EVENT_ID,
      'deduplication_key_already_sent',
    );
    expect(repository.claimForProcessing).not.toHaveBeenCalled();
    expect(email.sendNotificationEmail).not.toHaveBeenCalled();
  });

  it('does not send when a different worker already claimed the notification', async () => {
    repository.claimForProcessing.mockResolvedValueOnce(null);
    repository.findById
      .mockResolvedValueOnce([event])
      .mockResolvedValueOnce([{ ...event, status: 'processing' }]);
    expect((await service.deliverNotificationEvent(CLINIC_ID, EVENT_ID))?.status).toBe(
      'processing',
    );
    expect(email.sendNotificationEmail).not.toHaveBeenCalled();
    expect(repository.markSent).not.toHaveBeenCalled();
  });

  it.each(['sms'])('preserves existing %s delivery', async (channel) => {
    repository.claimForProcessing.mockResolvedValueOnce({ ...event, channel });
    const provider = channel === 'sms' ? messaging.sendSms : messaging.sendWhatsApp;
    provider.mockResolvedValueOnce({ providerMessageId: 'existing-messaging-id' });
    await service.deliverNotificationEvent(CLINIC_ID, EVENT_ID);
    expect(provider).toHaveBeenCalledWith({
      recipient: event.recipientPhone,
      templateKey: event.templateKey,
      payload: event.payloadJson,
    });
    expect(email.sendNotificationEmail).not.toHaveBeenCalled();
    expect(repository.markSent).toHaveBeenCalledWith(CLINIC_ID, EVENT_ID, {
      provider_message_id: 'existing-messaging-id',
      channel,
    });
  });

  it('blocks legacy WhatsApp templates while preserving email and SMS', async () => {
    repository.claimForProcessing.mockResolvedValueOnce({
      ...event,
      channel: 'whatsapp',
      deliveryLeaseToken: 'lease-token',
    });
    await service.deliverNotificationEvent(CLINIC_ID, EVENT_ID);
    expect(messaging.sendWhatsApp).not.toHaveBeenCalled();
    expect(repository.markCancelled).toHaveBeenCalledWith(
      CLINIC_ID,
      EVENT_ID,
      'whatsapp_notification_no_longer_eligible',
    );
  });

  it('preserves dashboard delivery without calling an external email or messaging provider', async () => {
    repository.claimForProcessing.mockResolvedValueOnce({ ...event, channel: 'dashboard' });
    await service.deliverNotificationEvent(CLINIC_ID, EVENT_ID);
    expect(repository.markSent).toHaveBeenCalledWith(CLINIC_ID, EVENT_ID, {
      provider_message_id: `dashboard_${EVENT_ID}`,
      channel: 'dashboard',
    });
    expect(email.sendNotificationEmail).not.toHaveBeenCalled();
    expect(messaging.sendSms).not.toHaveBeenCalled();
    expect(messaging.sendWhatsApp).not.toHaveBeenCalled();
  });
});

describe('notification email delivery', () => {
  it('sends a user-management summary with escaped account details and no credential values', async () => {
    repository.claimForProcessing.mockResolvedValue({
      ...event,
      eventType: 'clinic.user_management_updated',
      templateKey: 'clinic.user_management_updated',
      payloadJson: {
        clinicName: 'Care <Clinic>',
        actorName: 'Admin & Owner',
        actorRole: 'clinic_admin',
        summary: 'Portal login details were updated.',
        occurredAt: '2026-11-30T16:30:00Z',
        targetName: 'Doctor <Example>',
        targetUsername: 'example.1007',
        targetRole: 'doctor',
        changedFields: [
          'Username',
          'Password',
          'Notification phone',
          'Username',
          'PRIVATE_FIELD',
          { password: 'PRIVATE_PASSWORD' },
        ],
        password: 'PRIVATE_PASSWORD',
        passwordHash: 'PRIVATE_HASH',
        passwordSalt: 'PRIVATE_SALT',
        phone: 'PRIVATE_PHONE',
        otp: 'PRIVATE_OTP',
        raw_body: { secret: 'PRIVATE_BODY' },
      },
    });
    await service.deliverNotificationEvent(CLINIC_ID, EVENT_ID);
    const message = email.sendNotificationEmail.mock.calls[0]![0] as {
      subject: string;
      html: string;
      text: string;
    };
    expect(message.subject).toBe('User management update');
    expect(message.html).toContain('Care &lt;Clinic&gt;');
    expect(message.html).toContain('Doctor &lt;Example&gt;');
    expect(message.html).toContain('Admin &amp; Owner');
    expect(message.text).toContain('Username: example.1007');
    expect(message.text).toContain('Changed fields: Username, Password, Notification phone');
    expect(message.text).toContain('Account role: Doctor');
    expect(message.text).toContain('Portal login details were updated.');
    expect(message.text).toContain('2026-11-30T16:30:00Z');
    expect(`${message.html}${message.text}`).not.toContain('PRIVATE_');
    expect(message.html).not.toContain('<Example>');
    expect(repository.markSent).toHaveBeenCalledOnce();
  });

  it.each([
    'paused',
    'deleted',
    'disabled',
    'doctor',
    'other-clinic',
    'mismatched-user',
    'email-changed',
    'email-removed',
  ])('cancels a queued user-management email when the recipient is %s', async (condition) => {
    const recipient = adminRecipient();
    if (condition === 'paused') recipient.membership.active = false;
    if (condition === 'deleted') recipient.membership.deletedAt = new Date();
    if (condition === 'disabled') recipient.user.active = false;
    if (condition === 'doctor') recipient.membership.role = 'doctor';
    if (condition === 'other-clinic') recipient.membership.clinicId = 'another-clinic';
    if (condition === 'mismatched-user') recipient.membership.userId = 'another-user';
    if (condition === 'email-changed') recipient.user.email = 'another@example.test';
    if (condition === 'email-removed') recipient.user.email = null;
    repository.listClinicUsers.mockResolvedValue([recipient]);
    repository.claimForProcessing.mockResolvedValue({
      ...event,
      eventType: 'clinic.user_management_updated',
      templateKey: 'clinic.user_management_updated',
    });
    await service.deliverNotificationEvent(CLINIC_ID, EVENT_ID);
    expect(repository.listClinicUsers).toHaveBeenCalledWith(CLINIC_ID);
    expect(repository.markCancelled).toHaveBeenCalledWith(
      CLINIC_ID,
      EVENT_ID,
      'user_management_email_recipient_no_longer_active',
    );
    expect(email.sendNotificationEmail).not.toHaveBeenCalled();
    expect(repository.markFailed).not.toHaveBeenCalled();
  });

  it.each([
    { eventType: 'portal.major_update', recipientType: 'clinic_admin' },
    { eventType: 'clinic.user_management_updated', recipientType: 'doctor' },
  ])('rejects mismatched user-management notification semantics: %j', async (overrides) => {
    repository.claimForProcessing.mockResolvedValue({
      ...event,
      ...overrides,
      templateKey: 'clinic.user_management_updated',
    });
    await service.deliverNotificationEvent(CLINIC_ID, EVENT_ID);
    expect(repository.markCancelled).toHaveBeenCalledWith(
      CLINIC_ID,
      EVENT_ID,
      'user_management_email_invalid_recipient_type',
    );
    expect(email.sendNotificationEmail).not.toHaveBeenCalled();
    expect(repository.listClinicUsers).not.toHaveBeenCalled();
  });

  it('retries a recipient lookup failure without exposing the database error or sending the email', async () => {
    repository.claimForProcessing.mockResolvedValue({
      ...event,
      eventType: 'clinic.user_management_updated',
      templateKey: 'clinic.user_management_updated',
    });
    repository.listClinicUsers.mockRejectedValue(new Error('PRIVATE_DATABASE_DETAILS'));
    await service.deliverNotificationEvent(CLINIC_ID, EVENT_ID);
    expect(repository.markFailed).toHaveBeenCalledWith({
      clinicId: CLINIC_ID,
      notificationEventId: EVENT_ID,
      error: 'user_management_email_recipient_check_failed',
    });
    expect(repository.markCancelled).not.toHaveBeenCalled();
    expect(email.sendNotificationEmail).not.toHaveBeenCalled();
  });

  it('uses safe generic copy for unknown template names without serializing arbitrary payload', async () => {
    repository.claimForProcessing.mockResolvedValue({
      ...event,
      templateKey: 'constructor',
      payloadJson: { diagnosis: 'PRIVATE_DIAGNOSIS' },
    });
    await service.deliverNotificationEvent(CLINIC_ID, EVENT_ID);
    expect(email.sendNotificationEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: 'Clinic notification',
        html: expect.not.stringContaining('PRIVATE_DIAGNOSIS'),
      }),
    );
    expect(repository.markSent).toHaveBeenCalledOnce();
  });

  it('uses the saved email address and real provider receipt, with a stable retry key', async () => {
    const result = await service.deliverNotificationEvent(CLINIC_ID, EVENT_ID);
    expect(email.sendNotificationEmail).toHaveBeenCalledOnce();
    expect(email.sendNotificationEmail).toHaveBeenCalledWith({
      to: 'admin@example.test',
      subject: 'Appointment needs confirmation',
      html: expect.stringContaining('Example Clinic'),
      text: expect.stringContaining('An appointment request is awaiting clinic confirmation.'),
      idempotencyKey: `notification:${CLINIC_ID}:${EVENT_ID}`,
    });
    expect(repository.markSent).toHaveBeenCalledWith(CLINIC_ID, EVENT_ID, {
      provider_message_id: '<real-email-provider-id>',
      channel: 'email',
    });
    expect(result?.status).toBe('sent');
    expect(repository.markFailed).not.toHaveBeenCalled();
    expect(messaging.sendSms).not.toHaveBeenCalled();
    expect(messaging.sendWhatsApp).not.toHaveBeenCalled();
  });

  it('renders the current and requested plans in the internal upgrade request email', async () => {
    repository.claimForProcessing.mockResolvedValueOnce({
      ...event,
      channel: 'email',
      recipientType: 'platform_admin',
      recipientEmail: 'vaidhyaaenterprise@gmail.com',
      eventType: 'clinic.subscription_upgrade_requested',
      templateKey: 'clinic.subscription_upgrade_requested',
      payloadJson: {
        clinic_name: 'Example Clinic',
        clinic_number: '1003',
        current_plan: 'Basic',
        daily_agent_minutes_limit: '30',
        requested_plan: 'Custom with 90 minutes & <more doctors>',
        requester_name: 'Clinic Admin',
        requester_email: 'admin@example.test',
        patient_name: 'UNRELATED_PATIENT',
      },
    });
    await service.deliverNotificationEvent(CLINIC_ID, EVENT_ID);

    expect(email.sendNotificationEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'vaidhyaaenterprise@gmail.com',
        subject: 'AI Voice Agent quota upgrade request — Basic',
        html: expect.stringContaining('Custom with 90 minutes &amp; &lt;more doctors&gt;'),
        text: expect.stringContaining('Requested plan: Custom with 90 minutes & <more doctors>'),
      }),
    );
    const sent = email.sendNotificationEmail.mock.calls[0]![0];
    expect(sent.text).toContain('Current plan: Basic');
    expect(sent.text).toContain('Clinic number: 1003');
    expect(sent.text).toContain('Daily AI call allowance (minutes): 30');
    expect(sent.text).not.toContain('UNRELATED_PATIENT');
  });

  it('escapes major-update fields and excludes unrelated patient and clinical data', async () => {
    repository.claimForProcessing.mockResolvedValue({
      ...event,
      templateKey: 'portal.major_update',
      payloadJson: {
        clinicName: 'Clinic <script>bad()</script>',
        actorName: 'A & B "Doctors"',
        actorRole: 'doctor',
        summary: "Changed <hours> & doctor's settings",
        occurredAt: '2026-11-26T11:30:00Z',
        patient_name: 'PRIVATE_PATIENT',
        diagnosis: 'PRIVATE_DIAGNOSIS',
        examination_notes: 'PRIVATE_NOTES',
        nested: { secret: 'PRIVATE_NESTED' },
      },
    });
    await service.deliverNotificationEvent(CLINIC_ID, EVENT_ID);
    const sent = email.sendNotificationEmail.mock.calls[0]![0] as {
      html: string;
      text: string;
      subject: string;
    };
    expect(sent.subject).toBe('Clinic portal update');
    expect(sent.html).toContain('Clinic &lt;script&gt;bad()&lt;/script&gt;');
    expect(sent.html).toContain('A &amp; B &quot;Doctors&quot;');
    expect(sent.html).toContain('Changed &lt;hours&gt; &amp; doctor&#39;s settings');
    expect(sent.html).toContain('Doctor');
    expect(sent.text).toContain("Changed <hours> & doctor's settings");
    expect(sent.text).toContain('2026-11-26T11:30:00Z');
    for (const content of [sent.html, sent.text]) {
      expect(content).not.toMatch(/PRIVATE_|diagnosis|examination_notes|\[object Object\]/);
    }
    expect(sent.html).not.toContain('<script>');
  });

  it.each([null, '', '9876543210', 'not-an-email', 'a@example.test,b@example.test'])(
    'fails a missing or invalid recipient (%s) without falling back to phone or role',
    async (recipientEmail) => {
      repository.claimForProcessing.mockResolvedValue({ ...event, recipientEmail });
      const result = await service.deliverNotificationEvent(CLINIC_ID, EVENT_ID);
      expect(result?.status).toBe('pending');
      expect(repository.markFailed).toHaveBeenCalledWith({
        clinicId: CLINIC_ID,
        notificationEventId: EVENT_ID,
        error: 'A valid recipient email address is required.',
      });
      expect(email.sendNotificationEmail).not.toHaveBeenCalled();
      expect(repository.markSent).not.toHaveBeenCalled();
    },
  );
});
