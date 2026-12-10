import type { MessagingProvider } from '@vaidya/shared';
import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiEnv } from '@vaidya/config';
import type { DatabaseConnection, DatabaseService, OtpPurpose, Repositories } from '@vaidya/db';
import { AppError, type EmailProviderFailureReason } from '@vaidya/shared';

import { hashOtp } from '../src/common/crypto/otp';
import { AuthService } from '../src/modules/auth/auth.service';
import type { EmailService } from '../src/modules/email/email.service';

const EMAIL = 'patient@example.test';
const SECRET = 'auth-email-test-secret';
type Flow = 'verification' | 'reset';
type Token = {
  id: string;
  email: string;
  purpose: OtpPurpose;
  otpHash: string;
  expiresAt: Date;
  lastSentAt: Date;
  usedAt: Date | null;
  attempts: number;
  verifiedAt: Date | null;
};

function setup(flow: Flow) {
  const tokens: Token[] = [];
  const otp = {
    findLatestForEmail: vi.fn(async (email: string, purpose: OtpPurpose) =>
      tokens.filter((token) => token.email === email && token.purpose === purpose).slice(-1),
    ),
    invalidateAllForEmail: vi.fn(async (email: string, purpose: OtpPurpose) => {
      tokens
        .filter((token) => token.email === email && token.purpose === purpose)
        .forEach((token) => {
          token.usedAt = new Date();
        });
    }),
    insert: vi.fn(
      async (input: Omit<Token, 'id' | 'lastSentAt' | 'usedAt' | 'attempts' | 'verifiedAt'>) => {
        const token: Token = {
          ...input,
          id: `token-${tokens.length + 1}`,
          lastSentAt: new Date(),
          usedAt: null,
          attempts: 0,
          verifiedAt: null,
        };
        tokens.push(token);
        return [token];
      },
    ),
    markUsed: vi.fn(async (id: string) => {
      const token = tokens.find((row) => row.id === id);
      if (token) token.usedAt = new Date();
      return token ? [token] : [];
    }),
    markVerified: vi.fn(async (id: string) => {
      const token = tokens.find((row) => row.id === id)!;
      token.usedAt = token.verifiedAt = new Date();
      return [token];
    }),
    markVerifiedOnly: vi.fn(async (id: string) => {
      const token = tokens.find((row) => row.id === id)!;
      token.verifiedAt = new Date();
      return [token];
    }),
  };
  const auth = {
    findUserByEmail: vi
      .fn()
      .mockResolvedValue(flow === 'reset' ? [{ id: 'known-user', active: true }] : []),
  };
  const email = {
    sendVerificationCode: vi.fn().mockResolvedValue({ messageId: 'provider-id' }),
    sendPasswordResetCode: vi.fn().mockResolvedValue({ messageId: 'provider-id' }),
  };
  const users = { updatePasswordHash: vi.fn().mockResolvedValue([]) };
  const service = new AuthService(
    { db: {} } as DatabaseConnection,
    {} as DatabaseService,
    { JWT_SECRET: SECRET } as ApiEnv,
    email as unknown as EmailService,
    {} as MessagingProvider,
  );
  Reflect.set(service, 'repos', { auth, otp, users } as unknown as Repositories);
  return {
    service,
    tokens,
    otp,
    auth,
    email,
    users,
    mail: flow === 'verification' ? email.sendVerificationCode : email.sendPasswordResetCode,
    send: () =>
      flow === 'verification'
        ? service.sendVerificationCode({ email: ` ${EMAIL.toUpperCase()} ` })
        : service.forgotPassword({ email: ` ${EMAIL.toUpperCase()} ` }),
    resend: () =>
      flow === 'verification'
        ? service.resendVerificationCode({ email: EMAIL })
        : service.resendPasswordResetCode({ email: EMAIL }),
  };
}

function providerFailure(reason: EmailProviderFailureReason) {
  return new AppError('PROVIDER_FAILURE', 'Safe email failure.', {
    channel: 'email',
    provider: reason === 'provider_missing' ? 'none' : 'brevo',
    reason,
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-26T08:00:00Z'));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe.each<Flow>(['verification', 'reset'])('%s email send failure cleanup', (flow) => {
  it.each<EmailProviderFailureReason>([
    'provider_missing',
    'sender_missing',
    'sender_invalid',
    'authentication_failed',
    'access_denied',
    'sender_rejected',
    'request_rejected',
  ])('invalidates the rejected code and permits an immediate retry for %s', async (reason) => {
    const h = setup(flow);
    const failure = providerFailure(reason);
    h.mail.mockRejectedValueOnce(failure);
    await expect(h.send()).rejects.toBe(failure);
    expect(h.otp.markUsed).toHaveBeenCalledWith('token-1');
    expect(h.tokens[0]!.usedAt).toBeInstanceOf(Date);
    await expect(h.resend()).resolves.toEqual({ ok: true });
    expect(h.mail).toHaveBeenCalledTimes(2);
    expect(h.tokens[1]!.usedAt).toBeNull();
    expect(h.otp.invalidateAllForEmail).toHaveBeenCalledTimes(2);
  });

  it.each<EmailProviderFailureReason>([
    'rate_limited',
    'timeout',
    'network_error',
    'provider_unavailable',
    'invalid_response',
    'delivery_unconfirmed',
  ])(
    'keeps the code and cooldown when the provider throttles or delivery is uncertain: %s',
    async (reason) => {
      const h = setup(flow);
      const failure = providerFailure(reason);
      h.mail.mockRejectedValueOnce(failure);
      await expect(h.send()).rejects.toBe(failure);
      expect(h.tokens[0]!.usedAt).toBeNull();
      expect(h.otp.markUsed).not.toHaveBeenCalled();
      await expect(h.resend()).rejects.toMatchObject({ code: 'RATE_LIMITED' });
      expect(h.mail).toHaveBeenCalledOnce();
    },
  );

  it('preserves the provider error if token cleanup fails and retains the cooldown', async () => {
    const warning = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const h = setup(flow);
    const failure = providerFailure('authentication_failed');
    h.mail.mockRejectedValueOnce(failure);
    h.otp.markUsed.mockRejectedValueOnce(new Error('Private database error'));
    await expect(h.send()).rejects.toBe(failure);
    expect(h.tokens[0]!.usedAt).toBeNull();
    await expect(h.resend()).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    expect(warning).toHaveBeenCalledWith(
      'A rejected email verification code could not be invalidated.',
    );
    expect(JSON.stringify(warning.mock.calls)).not.toContain('Private database error');
  });

  it.each([
    new Error('Unclassified delivery failure'),
    new AppError('PROVIDER_FAILURE', 'Unclassified provider failure'),
    new AppError('PROVIDER_FAILURE', 'Another channel failed', {
      channel: 'sms',
      provider: 'brevo',
      reason: 'authentication_failed',
    }),
  ])('does not invalidate a code for an unclassified failure', async (failure) => {
    const h = setup(flow);
    h.mail.mockRejectedValueOnce(failure);
    await expect(h.send()).rejects.toBe(failure);
    expect(h.otp.markUsed).not.toHaveBeenCalled();
    expect(h.tokens[0]!.usedAt).toBeNull();
  });

  it('preserves the successful flow and its resend cooldown', async () => {
    const h = setup(flow);
    await expect(h.send()).resolves.toEqual({ ok: true });
    const code = h.mail.mock.calls[0]![1] as string;
    expect(code).toMatch(/^\d{6}$/);
    expect(h.tokens[0]!.otpHash).toBe(hashOtp(code, SECRET));
    expect(h.tokens[0]!.usedAt).toBeNull();
    await expect(h.resend()).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    expect(h.otp.markUsed).not.toHaveBeenCalled();
    if (flow === 'verification') {
      await expect(h.service.verifyEmail({ email: EMAIL, otp: code })).resolves.toEqual({
        ok: true,
      });
      expect(h.otp.markVerified).toHaveBeenCalledWith('token-1');
    } else {
      await expect(h.service.verifyPasswordResetCode({ email: EMAIL, otp: code })).resolves.toEqual(
        { ok: true },
      );
      expect(h.otp.markVerifiedOnly).toHaveBeenCalledWith('token-1');
      expect(h.tokens[0]!.usedAt).toBeNull();
    }
  });

  it('invalidates only its own failed token when a newer code exists', async () => {
    const h = setup(flow);
    let rejectSend!: (error: unknown) => void;
    h.mail.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectSend = reject;
        }),
    );
    const pending = h.send();
    await vi.waitFor(() => expect(h.mail).toHaveBeenCalledOnce());
    h.tokens.push({ ...h.tokens[0]!, id: 'newer-token', usedAt: null });
    const failure = providerFailure('sender_rejected');
    rejectSend(failure);
    await expect(pending).rejects.toBe(failure);
    expect(h.otp.markUsed).toHaveBeenCalledWith('token-1');
    expect(h.tokens[1]!.usedAt).toBeNull();
    expect(h.otp.invalidateAllForEmail).toHaveBeenCalledOnce();
    await expect(h.resend()).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  });
});

describe('password-reset cooldown isolation', () => {
  it('keeps unknown accounts private and throttles repeated requests', async () => {
    const h = setup('reset');
    h.auth.findUserByEmail.mockResolvedValue([]);
    await expect(h.send()).resolves.toEqual({ ok: true });
    expect(h.mail).not.toHaveBeenCalled();
    expect(h.otp.insert).not.toHaveBeenCalled();
    await expect(h.resend()).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  });

  it('does not clear a newer successful request cooldown when an older send fails', async () => {
    const h = setup('reset');
    let rejectOldSend!: (error: unknown) => void;
    h.mail.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectOldSend = reject;
        }),
    );
    const pending = h.send();
    await vi.waitFor(() => expect(h.mail).toHaveBeenCalledOnce());
    vi.setSystemTime(new Date(Date.now() + 61_000));
    await expect(h.resend()).resolves.toEqual({ ok: true });
    const latestCode = h.mail.mock.calls[1]![1] as string;
    await expect(
      h.service.resetPassword({
        email: EMAIL,
        otp: latestCode,
        new_password: 'A-valid-new-test-password',
        confirm_password: 'A-valid-new-test-password',
      }),
    ).resolves.toEqual({ ok: true });
    expect(h.tokens[1]!.usedAt).toBeInstanceOf(Date);
    const failure = providerFailure('sender_rejected');
    rejectOldSend(failure);
    await expect(pending).rejects.toBe(failure);
    await expect(h.resend()).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    expect(h.mail).toHaveBeenCalledTimes(2);
  });
});
