import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiEnv } from '@vaidya/config';
import type { DatabaseConnection, DatabaseService } from '@vaidya/db';
import { AppError, type MessagingProvider } from '@vaidya/shared';
import { hashAccountOtp } from '../src/common/crypto/otp';
import { AuthService } from '../src/modules/auth/auth.service';
import { PhoneVerificationService } from '../src/modules/auth/phone-verification.service';
import type { EmailService } from '../src/modules/email/email.service';

vi.mock('../src/common/crypto/otp', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  generateOtp: () => '482913',
}));
const userId = '10000000-0000-4000-8000-000000000001';
const secret = 'whatsapp-otp-test-secret';
type Challenge = {
  id: string;
  purpose: string;
  identifier: string;
  otpHash: string;
  expiresAt: Date;
  consumedAt: Date | null;
  deleted?: boolean;
  attemptCount: number;
  createdAt: Date;
};
function setup(enabled = true) {
  const env = {
    JWT_SECRET: secret,
    NODE_ENV: 'test',
    APP_ENV: 'local',
    EVOLUTION_ENABLED: enabled,
    WHATSAPP_DEFAULT_COUNTRY_CODE: '91',
  } as ApiEnv;
  const user = {
    id: userId,
    active: true,
    phone: '9876543210',
    phoneVerifiedAt: new Date('2026-11-26T08:00:00Z') as Date | null,
    otpFactorVersion: 0,
    sessionVersion: 0,
    email: 'admin@example.test',
    platformRole: 'platform_admin',
  };
  const challenges: Challenge[] = [];
  const active = (id: string) =>
    challenges.find(
      (row) =>
        row.id === id &&
        !row.deleted &&
        !row.consumedAt &&
        row.expiresAt.getTime() > Date.now() &&
        row.attemptCount < 5,
    );
  const auth = {
    createPortalSession: vi.fn().mockResolvedValue(undefined),
    findUserById: vi.fn().mockImplementation(async () => [user]),
    findUserByIdentifier: vi.fn().mockImplementation(async () => [user]),
    findUserByEmail: vi.fn().mockImplementation(async () => [user]),
    findUserForPasswordReset: vi.fn().mockImplementation(async () => [user]),
    listActiveClinicMemberships: vi.fn().mockResolvedValue([]),
    issueBoundOtpChallenge: vi.fn(
      async (input: Pick<Challenge, 'purpose' | 'identifier' | 'otpHash' | 'expiresAt'>) => {
        const latest = challenges
          .filter((row) => row.purpose === input.purpose && !row.deleted)
          .at(-1);
        if (latest && Date.now() - latest.createdAt.getTime() < 60_000)
          return { challenge: null, retryAfterMs: 60_000 };
        for (const row of challenges.filter((row) => row.purpose === input.purpose))
          row.consumedAt = new Date();
        const challenge: Challenge = {
          ...input,
          id: `20000000-0000-4000-8000-${String(challenges.length + 1).padStart(12, '0')}`,
          consumedAt: null,
          attemptCount: 0,
          createdAt: new Date(),
        };
        challenges.push(challenge);
        return { challenge, retryAfterMs: 0 };
      },
    ),
    findActiveOtpChallenge: vi.fn(async (id: string) => {
      const row = active(id);
      return row ? [{ ...row }] : [];
    }),
    rejectOtpChallengeAttempt: vi.fn(async (id: string, purpose: string) => {
      const row = active(id);
      if (row?.purpose !== purpose) return [];
      row.attemptCount++;
      if (row.attemptCount >= 5) row.consumedAt = new Date();
      return [row];
    }),
    invalidateOtpChallenge: vi.fn(async (id: string, purpose: string) => {
      const row = challenges.find((row) => row.id === id && row.purpose === purpose);
      if (row) row.deleted = true;
      return row ? [row] : [];
    }),
    consumeLoginChallenge: vi.fn(
      async (input: {
        challengeId: string;
        userId: string;
        otpHash: string;
        otpFactorVersion: number;
        sessionVersion: number;
      }) => {
        const row = active(input.challengeId);
        if (
          !row ||
          row.purpose !== `login:${input.userId}` ||
          row.otpHash !== input.otpHash ||
          input.otpFactorVersion !== user.otpFactorVersion ||
          input.sessionVersion !== user.sessionVersion
        )
          return null;
        row.consumedAt = new Date();
        return { id: user.id, session_version: user.sessionVersion };
      },
    ),
    consumePhoneChallenge: vi.fn(
      async (input: {
        challengeId: string;
        userId: string;
        purpose: string;
        phone: string;
        otpHash: string;
        otpFactorVersion: number;
        sessionVersion: number;
      }) => {
        const row = active(input.challengeId);
        if (
          !row ||
          !user.active ||
          input.userId !== user.id ||
          row.purpose !== input.purpose ||
          row.identifier !== input.phone ||
          row.otpHash !== input.otpHash ||
          input.otpFactorVersion !== user.otpFactorVersion ||
          input.sessionVersion !== user.sessionVersion
        )
          return null;
        row.consumedAt = new Date();
        user.phone = input.phone;
        user.phoneVerifiedAt = new Date();
        user.otpFactorVersion++;
        return { phone: input.phone };
      },
    ),
  };
  const otp = {
    findLatestForEmail: vi.fn().mockResolvedValue([]),
    issueWithCooldown: vi.fn().mockResolvedValue({
      token: { id: 'reset-token-1' },
      retryAfterMs: 0,
    }),
    markDeliveryRejected: vi.fn().mockResolvedValue(undefined),
  };
  const email = {
    sendPasswordResetCode: vi.fn().mockResolvedValue({ messageId: 'email-provider-id' }),
    sendVerificationCode: vi.fn().mockResolvedValue({ messageId: 'email-provider-id' }),
  };
  const messaging = {
    sendWhatsApp: vi.fn().mockResolvedValue({ providerMessageId: 'whatsapp-provider-id' }),
  };
  const service = new AuthService(
    { db: {} } as DatabaseConnection,
    {} as DatabaseService,
    env,
    email as unknown as EmailService,
    messaging as unknown as MessagingProvider,
  );
  const phones = new PhoneVerificationService(
    { db: {} } as DatabaseConnection,
    env,
    messaging as unknown as MessagingProvider,
  );
  Object.defineProperty(service, 'repos', { value: { auth, otp } });
  Object.defineProperty(phones, 'repos', { value: { auth } });
  return { service, phones, auth, otp, email, messaging, user, env, challenges };
}
const whatsappFailure = (reason: string) =>
  new AppError('PROVIDER_FAILURE', 'Safe WhatsApp failure.', {
    channel: 'whatsapp',
    provider: 'evolution',
    reason,
  });
const emailFailure = () =>
  new AppError('PROVIDER_FAILURE', 'Safe email failure.', {
    channel: 'email',
    provider: 'brevo',
    reason: 'authentication_failed',
  });
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-27T08:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('WhatsApp login codes', () => {
  it.each([
    { NODE_ENV: 'development' },
    { APP_ENV: 'production' },
    { EVOLUTION_API_URL: 'https://evolution.example.test' },
    { EVOLUTION_API_KEY: 'not-a-real-key' },
    { EVOLUTION_INSTANCE: 'configured-test-instance' },
  ])(
    'never uses a fixed code outside an unconfigured explicit test environment: %j',
    async (settings) => {
      const h = setup(false);
      Object.assign(h.env, settings);
      await expect(h.service.requestOtp(h.user.email)).rejects.toMatchObject({
        code: 'PROVIDER_FAILURE',
      });
      expect(h.auth.issueBoundOtpChallenge).not.toHaveBeenCalled();
      expect(h.messaging.sendWhatsApp).not.toHaveBeenCalled();
    },
  );
  it('sends a generated code to the saved phone and persists only its hash bound to the login user', async () => {
    const h = setup();
    const result = await h.service.requestOtp(h.user.email);
    expect(Object.keys(result).sort()).toEqual(['challenge_id', 'expires_at']);
    expect(h.messaging.sendWhatsApp).toHaveBeenCalledWith({
      recipient: '919876543210',
      templateKey: 'whatsapp.otp',
      payload: { otp: '482913', purpose: 'portal login' },
    });
    expect(h.challenges[0]).toMatchObject({
      identifier: userId,
      purpose: `login:${userId}`,
      otpHash: hashAccountOtp('482913', secret, h.user, 'login'),
    });
    expect(h.challenges[0]?.otpHash).not.toBe('482913');
    expect(h.email.sendVerificationCode).not.toHaveBeenCalled();
  });

  it('allows only one simultaneous successful consume and rejects replay', async () => {
    const h = setup();
    const challenge = await h.service.requestOtp(h.user.email);
    const results = await Promise.allSettled([
      h.service.verifyOtp({ ...challenge, otp: '482913' }),
      h.service.verifyOtp({ ...challenge, otp: '482913' }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    await expect(h.service.verifyOtp({ ...challenge, otp: '482913' })).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
  });

  it('enforces the durable resend cooldown and blocks a code after five wrong attempts', async () => {
    const h = setup();
    const challenge = await h.service.requestOtp(h.user.email);
    await expect(h.service.requestOtp(h.user.email)).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
    expect(h.messaging.sendWhatsApp).toHaveBeenCalledTimes(1);
    for (let attempt = 0; attempt < 5; attempt++)
      await expect(h.service.verifyOtp({ ...challenge, otp: '111111' })).rejects.toMatchObject({
        code: 'UNAUTHORIZED',
      });
    await expect(h.service.verifyOtp({ ...challenge, otp: '482913' })).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
    expect(h.challenges[0]?.attemptCount).toBe(5);
  });

  it.each(['rate_limited', 'timeout', 'network_error', 'provider_unavailable', 'invalid_response'])(
    'retains uncertain or throttled %s challenges and their cooldown',
    async (reason) => {
      const h = setup();
      const failure = whatsappFailure(reason);
      h.messaging.sendWhatsApp.mockRejectedValueOnce(failure);
      await expect(h.service.requestOtp(h.user.email)).rejects.toBe(failure);
      expect(h.auth.invalidateOtpChallenge).not.toHaveBeenCalled();
      await expect(h.service.requestOtp(h.user.email)).rejects.toMatchObject({
        code: 'RATE_LIMITED',
      });
    },
  );

  it('cleans up only a definitely rejected attempt while preserving the original provider error', async () => {
    const h = setup();
    const failure = whatsappFailure('authentication_failed');
    h.messaging.sendWhatsApp.mockRejectedValueOnce(failure);
    await expect(h.service.requestOtp(h.user.email)).rejects.toBe(failure);
    expect(h.auth.invalidateOtpChallenge).toHaveBeenCalledWith(
      h.challenges[0]?.id,
      `login:${userId}`,
    );
    await expect(h.service.requestOtp(h.user.email)).resolves.toHaveProperty('challenge_id');
  });

  it('never uses the development code or returns fake success in production with WhatsApp disabled', async () => {
    const h = setup(false);
    h.env.NODE_ENV = 'production';
    h.env.APP_ENV = 'production';
    await expect(h.service.requestOtp(h.user.email)).rejects.toMatchObject({
      code: 'PROVIDER_FAILURE',
    });
    expect(h.auth.issueBoundOtpChallenge).not.toHaveBeenCalled();
    expect(h.messaging.sendWhatsApp).not.toHaveBeenCalled();
    const local = setup(false);
    const challenge = await local.service.requestOtp(local.user.email);
    await expect(local.service.verifyOtp({ ...challenge, otp: '000000' })).resolves.toHaveProperty(
      'access_token',
    );
    expect(local.messaging.sendWhatsApp).not.toHaveBeenCalled();
  });
});

describe('authenticated phone verification', () => {
  it.each([
    '87787584612345',
    '+91 87787584612',
    '+1 415 555 013456',
    '+44 7700 9001234',
    '987654321',
    '98765abc43211',
  ])('rejects malformed numbers before creating or sending a challenge: %s', async (phone) => {
    const h = setup();
    await expect(h.phones.request({ userId }, phone)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      statusCode: 400,
    });
    expect(h.auth.issueBoundOtpChallenge).not.toHaveBeenCalled();
    expect(h.messaging.sendWhatsApp).not.toHaveBeenCalled();
  });

  it('returns 400 for an explicit recipient rejection and allows a corrected number immediately', async () => {
    const h = setup();
    h.messaging.sendWhatsApp.mockRejectedValueOnce(whatsappFailure('recipient_invalid'));
    await expect(h.phones.request({ userId }, '9876543211')).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      statusCode: 400,
    });
    expect(h.challenges[0]?.deleted).toBe(true);
    const challenge = await h.phones.request({ userId }, '+91 98765 43212');
    expect(h.messaging.sendWhatsApp).toHaveBeenLastCalledWith({
      recipient: '+919876543212',
      templateKey: 'whatsapp.otp',
      payload: { otp: '482913', purpose: 'phone verification' },
    });
    await expect(h.phones.verify({ userId }, { ...challenge, otp: '482913' })).resolves.toEqual({
      verified: true,
      phone: '+919876543212',
    });
  });

  it('keeps uncertain WhatsApp delivery as a 502 and preserves the existing resend cooldown', async () => {
    const h = setup();
    h.messaging.sendWhatsApp.mockRejectedValueOnce(whatsappFailure('provider_unavailable'));
    await expect(h.phones.request({ userId }, '9876543211')).rejects.toMatchObject({
      code: 'PROVIDER_FAILURE',
      statusCode: 502,
    });
    expect(h.auth.invalidateOtpChallenge).not.toHaveBeenCalled();
    await expect(h.phones.request({ userId }, '9876543211')).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
    expect(h.messaging.sendWhatsApp).toHaveBeenCalledOnce();
  });

  it('does not create phone challenges while WhatsApp is disabled', async () => {
    const h = setup(false);
    await expect(h.phones.request({ userId }, '9876543211')).rejects.toMatchObject({
      code: 'PROVIDER_FAILURE',
    });
    expect(h.auth.issueBoundOtpChallenge).not.toHaveBeenCalled();
    expect(h.messaging.sendWhatsApp).not.toHaveBeenCalled();
  });
  it('binds the challenge to the current user and normalized phone, then atomically saves that phone', async () => {
    const h = setup();
    const auth = { userId };
    const challenge = await h.phones.request(auth, '98765 43211');
    expect(h.challenges[0]).toMatchObject({
      purpose: `phone_verify:${userId}`,
      identifier: '+919876543211',
      otpHash: hashAccountOtp('482913', secret, h.user, 'phone-verification:+919876543211'),
    });
    expect(h.user.phone).toBe('9876543210');
    await expect(
      h.phones.verify({ userId: 'another-user' }, { ...challenge, otp: '482913' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(h.auth.consumePhoneChallenge).not.toHaveBeenCalled();
    expect(h.auth.rejectOtpChallengeAttempt).not.toHaveBeenCalled();
    await expect(h.phones.verify(auth, { ...challenge, otp: '482913' })).resolves.toEqual({
      verified: true,
      phone: '+919876543211',
    });
    expect(h.user.phone).toBe('+919876543211');
    await expect(h.phones.verify(auth, { ...challenge, otp: '482913' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    expect(h.auth.consumePhoneChallenge).toHaveBeenCalledTimes(1);
  });

  it('does not exchange a phone challenge for a login session or a login challenge for a saved phone', async () => {
    const h = setup();
    const phone = await h.phones.request({ userId }, '9876543211');
    await expect(h.service.verifyOtp({ ...phone, otp: '482913' })).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
    const login = await h.service.requestOtp(h.user.email);
    await expect(h.phones.verify({ userId }, { ...login, otp: '482913' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    expect(h.auth.consumePhoneChallenge).not.toHaveBeenCalled();
  });

  it('throttles changes to different phone numbers for the same user and rejects expired codes', async () => {
    const h = setup();
    const challenge = await h.phones.request({ userId }, '9876543211');
    await expect(h.phones.request({ userId }, '9876543212')).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
    vi.setSystemTime(new Date(Date.now() + 10 * 60_000));
    await expect(
      h.phones.verify({ userId }, { ...challenge, otp: '482913' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(h.auth.consumePhoneChallenge).not.toHaveBeenCalled();
  });

  it('does not save an unverified phone when provider rejection or code validation fails', async () => {
    const h = setup();
    h.messaging.sendWhatsApp.mockRejectedValueOnce(whatsappFailure('request_rejected'));
    await expect(h.phones.request({ userId }, '9876543211')).rejects.toMatchObject({
      code: 'PROVIDER_FAILURE',
    });
    expect(h.challenges[0]?.deleted).toBe(true);
    const challenge = await h.phones.request({ userId }, '9876543211');
    for (let attempt = 0; attempt < 5; attempt++)
      await expect(
        h.phones.verify({ userId }, { ...challenge, otp: '111111' }),
      ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(
      h.phones.verify({ userId }, { ...challenge, otp: '482913' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(h.user.phone).toBe('9876543210');
  });
});

describe('password reset email and WhatsApp delivery', () => {
  it('sends the same generated code on both configured channels and stores only a hash', async () => {
    const h = setup();
    await expect(h.service.forgotPassword({ email: h.user.email })).resolves.toEqual({ ok: true });
    expect(h.email.sendPasswordResetCode).toHaveBeenCalledWith(h.user.email, '482913');
    expect(h.messaging.sendWhatsApp).toHaveBeenCalledWith({
      recipient: '919876543210',
      templateKey: 'whatsapp.otp',
      payload: { otp: '482913', purpose: 'password reset' },
    });
    expect(h.otp.issueWithCooldown).toHaveBeenCalledWith(
      expect.objectContaining({
        otpHash: hashAccountOtp('482913', secret, h.user, 'password-reset'),
      }),
    );
  });
  it.each(['email', 'whatsapp'])('succeeds when only %s accepts the code', async (accepted) => {
    const h = setup();
    if (accepted === 'whatsapp')
      h.email.sendPasswordResetCode.mockRejectedValueOnce(emailFailure());
    else h.messaging.sendWhatsApp.mockRejectedValueOnce(whatsappFailure('authentication_failed'));
    await expect(h.service.forgotPassword({ email: h.user.email })).resolves.toEqual({ ok: true });
    expect(h.otp.markDeliveryRejected).not.toHaveBeenCalled();
  });
  it('allows retry only when both channels definitely rejected the code', async () => {
    const h = setup();
    const failure = emailFailure();
    h.email.sendPasswordResetCode.mockRejectedValueOnce(failure);
    h.messaging.sendWhatsApp.mockRejectedValueOnce(whatsappFailure('request_rejected'));
    await expect(h.service.forgotPassword({ email: h.user.email })).rejects.toBe(failure);
    expect(h.otp.markDeliveryRejected).toHaveBeenCalledWith('reset-token-1');
    await expect(h.service.forgotPassword({ email: h.user.email })).resolves.toEqual({ ok: true });
  });
  it('retains the code and cooldown if either failed channel may have accepted it', async () => {
    const h = setup();
    h.email.sendPasswordResetCode.mockRejectedValueOnce(emailFailure());
    h.messaging.sendWhatsApp.mockRejectedValueOnce(whatsappFailure('timeout'));
    await expect(h.service.forgotPassword({ email: h.user.email })).rejects.toMatchObject({
      code: 'PROVIDER_FAILURE',
    });
    expect(h.otp.markDeliveryRejected).not.toHaveBeenCalled();
    h.otp.issueWithCooldown.mockResolvedValueOnce({ token: null, retryAfterMs: 60_000 });
    await expect(h.service.forgotPassword({ email: h.user.email })).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
  });
  it('keeps email verification on email only when WhatsApp is enabled', async () => {
    const h = setup();
    h.auth.findUserByEmail.mockResolvedValueOnce([]);
    await expect(h.service.sendVerificationCode({ email: h.user.email })).resolves.toEqual({
      ok: true,
    });
    expect(h.email.sendVerificationCode).toHaveBeenCalledWith(h.user.email, '482913');
    expect(h.messaging.sendWhatsApp).not.toHaveBeenCalled();
  });
});
