import { beforeEach, describe, expect, it, vi } from 'vitest';

import { apiGet, apiPatch, apiPost } from '@/lib/api/client';
import {
  fetchAppointmentNotificationSettings,
  fetchPersonalNotificationPreferences,
  requestPhoneVerification,
  updateAppointmentNotificationSettings,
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
  it('loads the saved number and appointment policies without submitting app-update preferences', async () => {
    const signal = new AbortController().signal;

    await fetchPersonalNotificationPreferences(CLINIC_ID, signal);
    await fetchAppointmentNotificationSettings(CLINIC_ID, signal);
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
      `/v1/clinics/${CLINIC_ID}/notification-preferences/appointments`,
      { appointment_notifications: settings },
    );
    expect(apiPatch).toHaveBeenCalledOnce();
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
