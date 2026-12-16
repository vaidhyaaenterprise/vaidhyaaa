import { describe, expect, it } from 'vitest';
import {
  notificationChannelSchema,
  notificationEventStatusSchema,
  notificationEventTypeSchema,
} from './notification';

describe('notification compatibility', () => {
  it('keeps historic channels and semantic events while adding WhatsApp matrix events', () => {
    for (const channel of ['email', 'whatsapp', 'sms', 'dashboard']) {
      expect(notificationChannelSchema.parse(channel)).toBe(channel);
    }
    for (const event of [
      'appointment.created',
      'appointment.cancelled',
      'appointment.rescheduled',
      'appointment.reschedule_rejected',
      'appointment.reminder',
      'clinic.daily_digest',
      'clinic.user_management_updated',
      'app.major_update',
      'portal.major_update',
      'patient.otp',
    ]) {
      expect(notificationEventTypeSchema.parse(event)).toBe(event);
    }
    expect(notificationEventStatusSchema.parse('uncertain')).toBe('uncertain');
  });
});
