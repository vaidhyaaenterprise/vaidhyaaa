import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiGet, apiPatch, apiPost } from '@/lib/api/client';
import {
  fetchAppointmentNotificationSettings,
  fetchPersonalNotificationPreferences,
  requestPhoneVerification,
  updateAppointmentNotificationSettings,
  updatePersonalNotificationPreferences,
  verifyPhoneVerification,
  type AppointmentNotificationMatrix,
} from '@/lib/api/notification-preferences';

vi.mock('@/lib/api/client', () => ({
  apiGet: vi.fn(),
  apiPatch: vi.fn(),
  apiPost: vi.fn(),
}));

const CLINIC_ID = 'clinic-id';
const settings: AppointmentNotificationMatrix = {
  pending_appointment: { clinic_admin: false, doctor: false },
  confirmed_appointment: { clinic_admin: true, doctor: true },
  cancelled_appointment: { clinic_admin: true, doctor: true },
  missed_appointment_actions: { clinic_admin: false, doctor: false },
  visited_appointment: { clinic_admin: false, doctor: false },
  reschedule_cancel_requests: { clinic_admin: true, doctor: true },
};

beforeEach(() => vi.clearAllMocks());

describe('notification preferences API client', () => {
  it('uses the versioned clinic routes for both notification settings cards', async () => {
    const signal = new AbortController().signal;

    await fetchPersonalNotificationPreferences(CLINIC_ID, signal);
    await fetchAppointmentNotificationSettings(CLINIC_ID, signal);
    await updatePersonalNotificationPreferences(CLINIC_ID, true);
    await updateAppointmentNotificationSettings(CLINIC_ID, settings);

    expect(apiGet).toHaveBeenNthCalledWith(
      1,
      `/v1/clinics/${CLINIC_ID}/notification-preferences`,
      signal,
    );
    expect(apiGet).toHaveBeenNthCalledWith(
      2,
      `/v1/clinics/${CLINIC_ID}/notification-preferences/appointments`,
      signal,
    );
    expect(apiPatch).toHaveBeenNthCalledWith(
      1,
      `/v1/clinics/${CLINIC_ID}/notification-preferences`,
      { major_updates_opt_in: true },
    );
    expect(apiPatch).toHaveBeenNthCalledWith(
      2,
      `/v1/clinics/${CLINIC_ID}/notification-preferences/appointments`,
      { appointment_notifications: settings },
    );
  });

  it('uses versioned routes for WhatsApp phone verification', async () => {
    await requestPhoneVerification('+919876543210');
    await verifyPhoneVerification('challenge-id', '123456');

    expect(apiPost).toHaveBeenNthCalledWith(1, '/v1/auth/phone/request', {
      phone: '+919876543210',
    });
    expect(apiPost).toHaveBeenNthCalledWith(2, '/v1/auth/phone/verify', {
      challenge_id: 'challenge-id',
      otp: '123456',
    });
  });
});
