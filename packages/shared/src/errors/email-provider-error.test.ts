import { describe, expect, it } from 'vitest';
import { EMAIL_PROVIDER_FAILURE_REASONS, getSafeEmailProviderError } from './email-provider-error';

describe('getSafeEmailProviderError', () => {
  it.each(EMAIL_PROVIDER_FAILURE_REASONS)('returns a fixed safe message for %s', (reason) => {
    const input = {
      channel: 'email',
      provider: reason === 'provider_missing' ? 'none' : 'brevo',
      reason,
      httpStatus: 400,
    };
    const result = getSafeEmailProviderError(input);
    expect(result?.message).toBeTruthy();
    expect(result?.details).toEqual(input);
  });

  it('reconstructs details and ignores upstream messages, credentials, and payloads', () => {
    const result = getSafeEmailProviderError({
      channel: 'email',
      provider: 'brevo',
      reason: 'authentication_failed',
      httpStatus: 401,
      message: 'raw-otp 123456',
      apiKey: 'private-provider-key',
      recipient: 'patient@example.test',
      nested: { password: 'private-password' },
    });
    expect(result).toEqual({
      message: 'Email service authentication failed. Please contact support.',
      details: {
        channel: 'email',
        provider: 'brevo',
        reason: 'authentication_failed',
        httpStatus: 401,
      },
    });
    expect(JSON.stringify(result)).not.toMatch(/raw-otp|123456|private-|patient@/);
  });

  it.each(['brevo', 'smtp', 'resend'])(
    'supports %s without requiring an HTTP status',
    (provider) => {
      expect(
        getSafeEmailProviderError({ channel: 'email', provider, reason: 'sender_missing' }),
      ).toEqual({
        message: 'Email sender is not configured. Please contact support.',
        details: { channel: 'email', provider, reason: 'sender_missing' },
      });
    },
  );

  it.each([
    null,
    undefined,
    [],
    'provider-error',
    {},
    { provider: 'brevo', reason: 'sender_missing' },
    { channel: 'sms', provider: 'brevo', reason: 'sender_missing' },
    { channel: 'email', provider: 'unknown-private-value', reason: 'sender_missing' },
    { channel: 'email', provider: 'brevo', reason: 'raw-secret-message' },
    { channel: 'email', provider: 'brevo', reason: '__proto__' },
    { channel: 'email', provider: 'none', reason: 'sender_missing' },
    { channel: 'email', provider: 'brevo', reason: 'provider_missing' },
    ...[399, 600, 401.5, '401', null, Number.NaN].map((httpStatus) => ({
      channel: 'email',
      provider: 'brevo',
      reason: 'sender_missing',
      httpStatus,
    })),
  ])('fails closed for invalid or unrelated details: %j', (details) => {
    expect(getSafeEmailProviderError(details)).toBeNull();
  });
});
