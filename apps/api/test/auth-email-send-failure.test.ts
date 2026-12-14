import type { MessagingProvider } from '@vaidya/shared';
import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiEnv } from '@vaidya/config';
import type { DatabaseConnection, DatabaseService, OtpPurpose, Repositories } from '@vaidya/db';
import { AppError, type EmailProviderFailureReason } from '@vaidya/shared';

import { hashAccountOtp, hashOtp } from '../src/common/crypto/otp';
import { AuthService } from '../src/modules/auth/auth.service';
import type { EmailService } from '../src/modules/email/email.service';

const EMAIL = 'patient@example.test';
const SECRET = 'auth-email-test-secret';

vi.mock('@vaidya/db', async (importOriginal) => {
  const database = await importOriginal<typeof import('@vaidya/db')>();
  return {
    ...database,
    createRepositories: (db: Parameters<typeof database.createRepositories>[0]) =>
      (db as { repositories?: Repositories }).repositories ?? database.createRepositories(db),
  };
});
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
    issueWithCooldown: vi.fn(
      async (
        input: Pick<Token, 'email' | 'otpHash' | 'purpose'> & {
          ttlMs: number;
          cooldownMs: number;
        },
      ) => {
        const matching = tokens.filter(
          (token) => token.email === input.email && token.purpose === input.purpose,
        );
        const latest = matching.at(-1);
        const retryAfterMs = latest
          ? Math.max(0, latest.lastSentAt.getTime() + input.cooldownMs - Date.now())
          : 0;
        if (retryAfterMs > 0) return { token: null, retryAfterMs };
        for (const token of matching) token.usedAt ??= new Date();
        const token: Token = {
          email: input.email,
          purpose: input.purpose,
          otpHash: input.otpHash,
          expiresAt: new Date(Date.now() + input.ttlMs),
          id: `token-${tokens.length + 1}`,
          lastSentAt: new Date(),
          usedAt: null,
          attempts: 0,
          verifiedAt: null,
        };
        tokens.push(token);
        return { token, retryAfterMs: 0 };
      },
    ),
    markDeliveryRejected: vi.fn(async (id: string) => {
      const token = tokens.find((row) => row.id === id);
      if (token && !token.usedAt) {
        token.usedAt = new Date();
        token.lastSentAt = new Date(0);
      }
    }),
    consumePasswordReset: vi.fn(async (id: string, otpHash: string) => {
      const token = tokens.find((row) => row.id === id && row.otpHash === otpHash && !row.usedAt);
      if (!token) return [];
      token.usedAt = new Date();
      return [{ id: token.id }];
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
    clearPasswordAttempts: vi.fn().mockResolvedValue(undefined),
    lockOtpAccount: vi.fn().mockResolvedValue([{ id: 'known-user' }]),
    findUserByEmail: vi
      .fn()
      .mockResolvedValue(flow === 'reset' ? [{ id: 'known-user', active: true }] : []),
  };
  const email = {
    sendVerificationCode: vi.fn().mockResolvedValue({ messageId: 'provider-id' }),
    sendPasswordResetCode: vi.fn().mockResolvedValue({ messageId: 'provider-id' }),
  };
  const users = { updatePasswordHash: vi.fn().mockResolvedValue([{ id: 'known-user' }]) };
  const repositories = { auth, otp, users } as unknown as Repositories;
  const database = { repositories };
  const service = new AuthService(
    { db: database } as unknown as DatabaseConnection,
    {
      withTransaction: (work: (tx: typeof database) => Promise<unknown>) => work(database),
    } as unknown as DatabaseService,
    { JWT_SECRET: SECRET } as ApiEnv,
    email as unknown as EmailService,
    {} as MessagingProvider,
  );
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
    expect(h.otp.markDeliveryRejected).toHaveBeenCalledWith('token-1');
    expect(h.tokens[0]!.usedAt).toBeInstanceOf(Date);
    await expect(h.resend()).resolves.toEqual({ ok: true });
    expect(h.mail).toHaveBeenCalledTimes(2);
    expect(h.tokens[1]!.usedAt).toBeNull();
    expect(h.otp.issueWithCooldown).toHaveBeenCalledTimes(2);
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
      expect(h.otp.markDeliveryRejected).not.toHaveBeenCalled();
      await expect(h.resend()).rejects.toMatchObject({ code: 'RATE_LIMITED' });
      expect(h.mail).toHaveBeenCalledOnce();
    },
  );

  it('preserves the provider error if token cleanup fails and retains the cooldown', async () => {
    const warning = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const h = setup(flow);
    const failure = providerFailure('authentication_failed');
    h.mail.mockRejectedValueOnce(failure);
    h.otp.markDeliveryRejected.mockRejectedValueOnce(new Error('Private database error'));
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
    expect(h.otp.markDeliveryRejected).not.toHaveBeenCalled();
    expect(h.tokens[0]!.usedAt).toBeNull();
  });

  it('preserves the successful flow and its resend cooldown', async () => {
    const h = setup(flow);
    await expect(h.send()).resolves.toEqual({ ok: true });
    const code = h.mail.mock.calls[0]![1] as string;
    expect(code).toMatch(/^\d{6}$/);
    expect(h.tokens[0]!.otpHash).toBe(
      flow === 'reset'
        ? hashAccountOtp(code, SECRET, { id: 'known-user' }, 'password-reset')
        : hashOtp(code, SECRET),
    );
    expect(h.tokens[0]!.usedAt).toBeNull();
    await expect(h.resend()).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    expect(h.otp.markDeliveryRejected).not.toHaveBeenCalled();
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
    expect(h.otp.markDeliveryRejected).toHaveBeenCalledWith('token-1');
    expect(h.tokens[1]!.usedAt).toBeNull();
    expect(h.otp.issueWithCooldown).toHaveBeenCalledOnce();
    await expect(h.resend()).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  });
});

describe('password-reset cooldown isolation', () => {
  it('keeps unknown accounts private and throttles repeated requests', async () => {
    const h = setup('reset');
    h.auth.findUserByEmail.mockResolvedValue([]);
    await expect(h.send()).resolves.toEqual({ ok: true });
    expect(h.mail).not.toHaveBeenCalled();
    expect(h.otp.issueWithCooldown).not.toHaveBeenCalled();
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
