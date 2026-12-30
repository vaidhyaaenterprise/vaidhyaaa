import { apiPost, apiRequest } from '@/lib/api/client';
import type { PortalSession } from '@/lib/api/types';
import type { ClinicRole } from '@vaidya/shared';

export type UsernamePasswordLoginResult = PortalSession;

export async function loginWithUsernamePassword(
  username: string,
  password: string,
  role: ClinicRole,
) {
  // Login retries share a request ID for tracing. A single bounded retry handles
  // a transient serverless cold start or connection pool hand-off.
  return apiPost<UsernamePasswordLoginResult>(
    '/v1/auth/login',
    { username, password, role },
    { retryTransient: true, retryRateLimited: false },
  );
}

export function changeDoctorTemporaryPassword(
  username: string,
  password: string,
  newPassword: string,
  confirmPassword: string,
) {
  return apiPost<PortalSession>(
    '/v1/auth/change-temporary-password',
    { username, password, new_password: newPassword, confirm_password: confirmPassword },
    { retryRateLimited: false },
  );
}

export function revokePortalSession(signal: AbortSignal) {
  return apiRequest<{ ok: true }>('/v1/auth/logout', { method: 'POST', signal });
}

export function migratePortalSession(legacyToken: string, signal: AbortSignal) {
  return apiRequest<PortalSession>('/v1/auth/session/migrate', {
    method: 'POST',
    headers: { Authorization: `Bearer ${legacyToken}` },
    signal,
  });
}

export function recordPortalSessionActivity(idleForMs: number) {
  return apiRequest<{ session_expires_in_ms: number }>('/v1/auth/session/activity', {
    method: 'POST',
    body: JSON.stringify({ idle_for_ms: idleForMs }),
    keepalive: true,
  });
}

export type RegisterClinicAdminPayload = {
  clinic_name: string;
  clinic_phone: string;
  address_line1: string;
  city: string;
  state: string;
  country: string;
  zip_code: string;
  admin_name: string;
  admin_email: string;
  admin_phone: string;
  password: string;
  confirm_password: string;
};

export type RegisterClinicAdminResult = {
  email: string;
  clinic_unique_number: number;
};

export async function registerClinicAdmin(payload: RegisterClinicAdminPayload) {
  return apiPost<RegisterClinicAdminResult>('/v1/auth/register', payload);
}

export async function sendVerificationCode(email: string) {
  return apiPost<{ ok: true }>('/v1/auth/send-verification-code', { email });
}

export async function resendVerificationCode(email: string) {
  return apiPost<{ ok: true }>('/v1/auth/resend-verification-code', { email });
}

export async function verifyEmail(email: string, otp: string) {
  return apiPost<{ ok: true }>('/v1/auth/verify-email', { email, otp });
}

export async function forgotPassword(email: string) {
  return apiPost<{ ok: true }>('/v1/auth/forgot-password', { email });
}

export async function resendPasswordResetCode(email: string) {
  return apiPost<{ ok: true }>('/v1/auth/resend-password-reset-code', { email });
}

export async function verifyPasswordResetCode(email: string, otp: string) {
  return apiPost<{ ok: true }>('/v1/auth/verify-password-reset-code', { email, otp });
}

export async function resetPassword(email: string, otp: string, newPassword: string) {
  return apiPost<{ ok: true }>('/v1/auth/reset-password', {
    email,
    otp,
    new_password: newPassword,
    confirm_password: newPassword,
  });
}

export function requestDoctorPasswordReset(username: string) {
  return apiPost<{ challenge_id: string }>(
    '/v1/auth/doctor-password-reset/request',
    { username },
    { retryRateLimited: false },
  );
}

export function verifyDoctorPasswordResetCode(challengeId: string, otp: string) {
  return apiPost<{ ok: true }>('/v1/auth/doctor-password-reset/verify', {
    challenge_id: challengeId,
    otp,
  });
}

export function resetDoctorPassword(
  challengeId: string,
  otp: string,
  newPassword: string,
  confirmPassword: string,
) {
  return apiPost<{ ok: true }>('/v1/auth/doctor-password-reset/complete', {
    challenge_id: challengeId,
    otp,
    new_password: newPassword,
    confirm_password: confirmPassword,
  });
}
