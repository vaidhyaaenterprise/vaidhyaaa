import { describe, expect, it } from 'vitest';
import type { NotificationEventRow } from '@vaidya/db';
import { platformNotificationView } from '../src/modules/platform/platform-notification-view';

function notification(overrides: Partial<NotificationEventRow> = {}) {
  return {
    id: 'notification-1',
    clinicId: 'clinic-1',
    eventType: 'appointment.created',
    channel: 'whatsapp',
    status: 'uncertain',
    recipientPhone: '919955008811',
    recipientEmail: null,
    attemptCount: 1,
    createdAt: new Date('2026-11-27T03:00:00Z'),
    lastError: 'whatsapp_timeout',
    providerMessageId: 'message-123',
    providerStatus: 'delivered',
    providerUpdatedAt: new Date('2026-11-27T03:01:00Z'),
    payloadJson: {
      appointment_id: 'appointment-1',
      appointment_start: '2026-11-28 10:00:00',
      otp: '646464',
      patient_phone: 'private-phone',
      examination_notes: 'private-notes',
      nested: { otp: '123456' },
    },
    providerResponseJson: { apikey: 'private-key', body: { otp: '123456' } },
    ...overrides,
  } as NotificationEventRow;
}
describe('safe platform notification view', () => {
  it('preserves uncertain status and receipt metadata while removing messages, OTPs and raw provider data', () => {
    const view = platformNotificationView(notification());
    expect(view).toMatchObject({
      status: 'uncertain',
      provider_message_id: 'message-123',
      provider_status: 'delivered',
      provider_updated_at: '2026-11-27T03:01:00.000Z',
      payload_json: { appointment_id: 'appointment-1', appointment_start: '2026-11-28 10:00:00' },
    });
    const encoded = JSON.stringify(view);
    for (const secret of [
      '646464',
      '123456',
      'private-key',
      'private-notes',
      'private-phone',
      'provider_response_json',
    ])
      expect(encoded).not.toContain(secret);
  });
  it('never exposes a historical OTP payload even under an allowed metadata key', () => {
    expect(
      platformNotificationView(
        notification({ eventType: 'patient.otp', payloadJson: { appointment_id: '646464' } }),
      ).payload_json,
    ).toEqual({});
  });
  it('reconstructs only a legacy message ID and ignores unknown statuses/raw provider errors', () => {
    expect(
      platformNotificationView(
        notification({
          providerMessageId: null,
          providerStatus: 'unknown-private-value',
          providerResponseJson: { provider_message_id: 'legacy-123', response: 'private-body' },
          lastError: 'raw provider body: private-key',
        }),
      ),
    ).toMatchObject({
      provider_message_id: 'legacy-123',
      provider_status: null,
      last_error: 'WhatsApp delivery could not be completed. Check its delivery status.',
    });
  });
});
