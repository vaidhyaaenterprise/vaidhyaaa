import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { parseApiEnv } from '@vaidya/config';

const { resendSend, resendInit, smtpSend, smtpCreateTransport } = vi.hoisted(() => ({
  resendSend: vi.fn(),
  resendInit: vi.fn(),
  smtpSend: vi.fn(),
  smtpCreateTransport: vi.fn(),
}));

vi.mock('resend', () => ({
  Resend: class {
    constructor(key: string) {
      resendInit(key);
    }
    emails = { send: resendSend };
  },
}));
vi.mock('nodemailer', () => ({ createTransport: smtpCreateTransport }));

import { EmailService } from '../src/modules/email/email.service';

const UUID_PATTERN = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

function createEmailService(
  timeoutMs = 50,
  overrides: Record<string, string | undefined> = {},
): EmailService {
  const env = parseApiEnv({
    NODE_ENV: 'test',
    APP_ENV: 'local',
    DATABASE_URL: 'postgresql://postgres:postgres@localhost:5433/vaidya_test',
    JWT_SECRET: 'test-secret',
    AUTH_MODE: 'dev',
    RESEND_API_KEY: 're_test',
    EMAIL_FROM: 'Vaidhyaa <noreply@example.test>',
    EMAIL_PROVIDER_TIMEOUT_MS: String(timeoutMs),
    ...overrides,
  });
  return new EmailService(env);
}

function mockBrevo() {
  const fetchMock = vi.fn().mockImplementation(
    async () =>
      new Response(JSON.stringify({ messageId: '<brevo-message-id@example.test>' }), {
        status: 201,
      }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function requestOptions(fetchMock: ReturnType<typeof vi.fn>, index = 0): RequestInit {
  return fetchMock.mock.calls[index]?.[1] as RequestInit;
}

function requestBody(fetchMock: ReturnType<typeof vi.fn>, index = 0) {
  return JSON.parse(String(requestOptions(fetchMock, index).body)) as {
    sender: { email: string; name?: string };
    to: Array<{ email: string }>;
    subject: string;
    htmlContent: string;
    textContent?: string;
    headers: { idempotencyKey: string };
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  resendSend.mockReset().mockResolvedValue({ data: { id: 'resend-email-id' }, error: null });
  smtpSend.mockReset().mockResolvedValue({ messageId: '<smtp-email-id@example.test>' });
  smtpCreateTransport.mockReturnValue({ sendMail: smtpSend });
  vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('EmailService Brevo delivery', () => {
  it('uses native Brevo ahead of SMTP and Resend with the configured sender', async () => {
    const fetchMock = mockBrevo();
    const service = createEmailService(50, {
      Brevo_apikey: 'test-brevo-key',
      SMTP_HOST: 'smtp.example.test',
      SMTP_USER: 'smtp-user',
      SMTP_PASS: 'smtp-password',
    });
    expect(service.providerConfigured).toBe(true);
    await expect(
      service.sendNotificationEmail({
        to: 'patient@example.test',
        subject: 'Appointment confirmed',
        html: '<p>Clinic &amp; doctor details</p>',
        text: 'Clinic & doctor details',
        idempotencyKey: 'notification-event-1',
      }),
    ).resolves.toEqual({ messageId: '<brevo-message-id@example.test>' });
    expect(JSON.parse(vi.mocked(Logger.prototype.log).mock.calls[0]![0] as string)).toEqual({
      event: 'provider_request_completed',
      provider: 'brevo',
      operation: 'send_email',
      execution_time: expect.any(Number),
    });
    expect(JSON.stringify(vi.mocked(Logger.prototype.log).mock.calls)).not.toMatch(
      /patient@example|Appointment confirmed|brevo-message-id|test-brevo-key/,
    );
    expect(fetchMock).toHaveBeenCalledWith('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'api-key': 'test-brevo-key',
      },
      signal: expect.any(AbortSignal),
      body: expect.any(String),
    });
    expect(requestBody(fetchMock)).toEqual({
      sender: { email: 'noreply@example.test', name: 'Vaidhyaa' },
      to: [{ email: 'patient@example.test' }],
      subject: 'Appointment confirmed',
      htmlContent: '<p>Clinic &amp; doctor details</p>',
      textContent: 'Clinic & doctor details',
      headers: { idempotencyKey: expect.stringMatching(UUID_PATTERN) },
    });
    expect(smtpCreateTransport).not.toHaveBeenCalled();
    expect(resendInit).not.toHaveBeenCalled();
  });

  it.each([
    ['sender@example.test', { email: 'sender@example.test' }],
    ['"Clinic Name" <sender@example.test>', { email: 'sender@example.test', name: 'Clinic Name' }],
    ['Vaidya <sender@example.test>', { email: 'sender@example.test', name: 'Vaidhyaa' }],
  ])('accepts EMAIL_FROM %s', async (from, sender) => {
    const fetchMock = mockBrevo();
    await createEmailService(50, {
      BREVO_API_KEY: 'test-brevo-key',
      EMAIL_FROM: from as string,
    }).sendVerificationCode('patient@example.test', '123456');
    expect(requestBody(fetchMock).sender).toEqual(sender);
  });

  it.each([
    undefined,
    '',
    'invalid-sender',
    'sender@localhost',
    'sender@vaidya.local',
    'Name\nInjected <sender@example.test>',
  ])('requires configured EMAIL_FROM instead of falling back to .local: %s', async (from) => {
    const fetchMock = mockBrevo();
    const service = createEmailService(50, { BREVO_API_KEY: 'test-brevo-key', EMAIL_FROM: from });
    await expect(
      service.sendVerificationCode('patient@example.test', '123456'),
    ).rejects.toMatchObject({
      code: 'PROVIDER_FAILURE',
      details: {
        channel: 'email',
        provider: 'brevo',
        reason: from ? 'sender_invalid' : 'sender_missing',
      },
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(Logger.prototype.error).toHaveBeenCalledWith({
      provider: 'brevo',
      reason: from ? 'sender_invalid' : 'sender_missing',
    });
  });

  it('delivers verification and reset templates and escapes values placed in HTML', async () => {
    const fetchMock = mockBrevo();
    const service = createEmailService(50, { BREVO_API_KEY: 'test-brevo-key' });
    await service.sendVerificationCode('patient@example.test', '123456');
    await service.sendPasswordResetCode('patient@example.test', '<script>&"\'');
    expect(requestBody(fetchMock).subject).toBe('Verify your email - Vaidhyaa');
    expect(requestBody(fetchMock).htmlContent).toContain('123456');
    expect(requestBody(fetchMock, 1).subject).toBe('Reset your password - Vaidhyaa');
    expect(requestBody(fetchMock, 1).htmlContent).toContain('&lt;script&gt;&amp;&quot;&#39;');
    expect(requestBody(fetchMock, 1).htmlContent).not.toContain('<script>');
    expect(requestBody(fetchMock)).not.toHaveProperty('textContent');
  });
});

describe('EmailService provider reliability', () => {
  it.each([
    [401, { code: 'unauthorized', message: 'Private API credential' }, 'authentication_failed'],
    [403, { message: 'Private account restrictions' }, 'access_denied'],
    [408, {}, 'timeout'],
    [429, {}, 'rate_limited'],
    [500, { message: 'Private provider failure' }, 'provider_unavailable'],
    [503, { code: 'unauthorized' }, 'provider_unavailable'],
    [400, { code: 'invalid_parameter', message: 'sender is not valid' }, 'sender_rejected'],
    [400, { code: 'invalid_parameter', message: 'sender is not verified' }, 'sender_rejected'],
    [400, { code: 'invalid_parameter', message: 'Invalid sender' }, 'sender_rejected'],
    [
      400,
      { code: 'invalid_parameter', message: 'sender is valid, but recipient is not valid' },
      'request_rejected',
    ],
    [
      400,
      { code: 'unrecognized-private-code', message: 'sender is not verified' },
      'request_rejected',
    ],
    [422, { code: 'invalid_parameter', message: 'sender is not verified' }, 'request_rejected'],
  ])(
    'classifies Brevo HTTP %s with safe bounded diagnostics (%j)',
    async (httpStatus, payload, reason) => {
      mockBrevo().mockResolvedValue(
        new Response(JSON.stringify(payload), { status: httpStatus as number }),
      );
      const service = createEmailService(50, { BREVO_API_KEY: 'test-brevo-key' });
      await expect(
        service.sendVerificationCode('patient@example.test', '123456'),
      ).rejects.toMatchObject({
        code: 'PROVIDER_FAILURE',
        details: { channel: 'email', provider: 'brevo', reason, httpStatus },
      });
      expect(Logger.prototype.error).toHaveBeenCalledTimes(1);
      expect(Logger.prototype.error).toHaveBeenCalledWith({
        provider: 'brevo',
        reason,
        httpStatus,
      });
      expect(JSON.stringify(vi.mocked(Logger.prototype.error).mock.calls)).not.toMatch(
        /Private|private|test-brevo-key|123456|patient@/,
      );
    },
  );

  it('classifies a fetch failure without exposing its error message or network details', async () => {
    mockBrevo().mockRejectedValue(
      new TypeError('Private network details test-brevo-key 123456 patient@example.test'),
    );
    await expect(
      createEmailService(50, { BREVO_API_KEY: 'test-brevo-key' }).sendVerificationCode(
        'patient@example.test',
        '123456',
      ),
    ).rejects.toMatchObject({
      code: 'PROVIDER_FAILURE',
      message: 'The email service could not be reached. Please try again shortly.',
      details: { channel: 'email', provider: 'brevo', reason: 'network_error' },
    });
    expect(Logger.prototype.error).toHaveBeenCalledWith({
      provider: 'brevo',
      reason: 'network_error',
    });
  });

  it('reports missing email configuration in production without exposing a dev provider', async () => {
    const service = createEmailService(50, {
      RESEND_API_KEY: undefined,
      NODE_ENV: 'production',
      DATABASE_URL:
        'postgresql://postgres.project-ref:password@aws-0-us-east-2.pooler.supabase.com:5432/postgres?sslmode=require',
    });
    await expect(
      service.sendVerificationCode('patient@example.test', '123456'),
    ).rejects.toMatchObject({
      code: 'PROVIDER_FAILURE',
      message: 'Email sending is not configured. Please contact support.',
      details: { channel: 'email', provider: 'none', reason: 'provider_missing' },
    });
    expect(Logger.prototype.error).toHaveBeenCalledWith({
      provider: 'none',
      reason: 'provider_missing',
    });
  });

  it('classifies SMTP authentication failures without copying SMTP response details', async () => {
    smtpSend.mockRejectedValue({
      code: 'EAUTH',
      responseCode: 535,
      response: 'Private SMTP credential',
      command: 'AUTH',
    });
    const service = createEmailService(50, {
      SMTP_HOST: 'smtp.example.test',
      SMTP_USER: 'user',
      SMTP_PASS: 'secret',
    });
    await expect(
      service.sendPasswordResetCode('patient@example.test', '123456'),
    ).rejects.toMatchObject({
      code: 'PROVIDER_FAILURE',
      details: { channel: 'email', provider: 'smtp', reason: 'authentication_failed' },
    });
    expect(Logger.prototype.error).toHaveBeenCalledWith({
      provider: 'smtp',
      reason: 'authentication_failed',
    });
  });

  it('classifies Resend HTTP failures and SDK network failures separately', async () => {
    const service = createEmailService();
    resendSend.mockResolvedValueOnce({
      data: null,
      error: { name: 'restricted_api_key', statusCode: 403, message: 'Private Resend payload' },
    });
    await expect(
      service.sendVerificationCode('patient@example.test', '123456'),
    ).rejects.toMatchObject({
      code: 'PROVIDER_FAILURE',
      details: { channel: 'email', provider: 'resend', reason: 'access_denied', httpStatus: 403 },
    });
    resendSend.mockResolvedValueOnce({
      data: null,
      error: { name: 'application_error', statusCode: null, message: 'Private network error' },
    });
    await expect(
      service.sendVerificationCode('patient@example.test', '123456'),
    ).rejects.toMatchObject({
      code: 'PROVIDER_FAILURE',
      details: { channel: 'email', provider: 'resend', reason: 'network_error' },
    });
    expect(JSON.stringify(vi.mocked(Logger.prototype.error).mock.calls)).not.toContain('Private');
  });
  it('preserves SMTP precedence over Resend and socket timeout settings', async () => {
    const service = createEmailService(100, {
      SMTP_HOST: 'smtp.example.test',
      SMTP_PORT: '587',
      SMTP_USER: 'smtp-user',
      SMTP_PASS: 'smtp-password',
    });
    await expect(
      service.sendNotificationEmail({
        to: 'patient@example.test',
        subject: 'Appointment',
        html: '<p>Details</p>',
        text: 'Details',
      }),
    ).resolves.toEqual({ messageId: '<smtp-email-id@example.test>' });
    expect(smtpCreateTransport).toHaveBeenCalledWith({
      host: 'smtp.example.test',
      port: 587,
      secure: false,
      requireTLS: true,
      auth: { user: 'smtp-user', pass: 'smtp-password' },
      connectionTimeout: 100,
      greetingTimeout: 100,
      socketTimeout: 100,
      dnsTimeout: 100,
    });
    expect(smtpSend).toHaveBeenCalledWith({
      from: 'Vaidhyaa <noreply@example.test>',
      to: 'patient@example.test',
      subject: 'Appointment',
      html: '<p>Details</p>',
      text: 'Details',
    });
    expect(resendInit).not.toHaveBeenCalled();
  });

  it('does not deduplicate separate equal OTP sends', async () => {
    const service = createEmailService();
    await service.sendVerificationCode('patient@example.test', '123456');
    await service.sendVerificationCode('patient@example.test', '123456');
    const first = resendSend.mock.calls[0]?.[1] as { idempotencyKey: string };
    const second = resendSend.mock.calls[1]?.[1] as { idempotencyKey: string };
    expect(first.idempotencyKey).not.toBe(second.idempotencyKey);
  });

  it('does not copy Resend errors into logs', async () => {
    resendSend.mockResolvedValue({
      data: null,
      error: { name: 'ProviderError', message: 'private-api-key 123456 patient@example.test' },
    });
    await expect(
      createEmailService().sendVerificationCode('patient@example.test', '123456'),
    ).rejects.toMatchObject({ code: 'PROVIDER_FAILURE' });
    expect(JSON.stringify(vi.mocked(Logger.prototype.error).mock.calls)).not.toContain(
      'private-api-key',
    );
  });

  it('keeps development OTP fallback private and rejects notifications without a real provider', async () => {
    const service = createEmailService(50, { RESEND_API_KEY: undefined });
    expect(service.providerConfigured).toBe(false);
    await expect(service.sendVerificationCode('patient@example.test', '123456')).resolves.toEqual({
      messageId: 'dev-console',
    });
    const logs = JSON.stringify(vi.mocked(Logger.prototype.warn).mock.calls);
    expect(logs).not.toContain('123456');
    expect(logs).not.toContain('patient@example.test');
    await expect(
      service.sendNotificationEmail({
        to: 'patient@example.test',
        subject: 'Appointment',
        html: '<p>Details</p>',
      }),
    ).rejects.toMatchObject({ code: 'PROVIDER_FAILURE' });
  });
  it('reuses Brevo event keys on retries but keeps future events and recipients distinct', async () => {
    const fetchMock = mockBrevo();
    const service = createEmailService(50, { BREVO_API_KEY: 'test-brevo-key' });
    const input = {
      to: 'patient@example.test',
      subject: 'Same message',
      html: '<p>Same message</p>',
    };
    await service.sendNotificationEmail({ ...input, idempotencyKey: 'event-1' });
    await service.sendNotificationEmail({ ...input, idempotencyKey: 'event-1' });
    await service.sendNotificationEmail({ ...input, idempotencyKey: 'event-2' });
    await service.sendNotificationEmail({
      ...input,
      to: 'another@example.test',
      idempotencyKey: 'event-1',
    });
    await service.sendNotificationEmail(input);
    await service.sendNotificationEmail(input);
    const keys = fetchMock.mock.calls.map(
      (_call, index) => requestBody(fetchMock, index).headers.idempotencyKey,
    );
    keys.forEach((key) => expect(key).toMatch(UUID_PATTERN));
    expect(keys[0]).toBe(keys[1]);
    expect(new Set([keys[0], ...keys.slice(2)]).size).toBe(5);
  });

  it('aborts a stalled Brevo request within the configured timeout', async () => {
    const fetchMock = mockBrevo().mockReturnValue(new Promise(() => undefined));
    const service = createEmailService(5, { BREVO_API_KEY: 'test-brevo-key' });
    await expect(
      service.sendPasswordResetCode('patient@example.test', '123456'),
    ).rejects.toMatchObject({
      code: 'PROVIDER_FAILURE',
      details: { channel: 'email', provider: 'brevo', reason: 'timeout' },
    });
    expect(requestOptions(fetchMock).signal).toBeInstanceOf(AbortSignal);
    expect(requestOptions(fetchMock).signal?.aborted).toBe(true);
  });

  it('handles rejection without logging the provider payload, recipient, key, or OTP', async () => {
    const fetchMock = mockBrevo().mockResolvedValue(
      new Response(
        JSON.stringify({
          code: 'unauthorized',
          message: 'sensitive-provider-payload test-brevo-key 123456 patient@example.test',
        }),
        { status: 401 },
      ),
    );
    const service = createEmailService(50, { BREVO_API_KEY: 'test-brevo-key' });
    await expect(
      service.sendVerificationCode('patient@example.test', '123456'),
    ).rejects.toMatchObject({
      code: 'PROVIDER_FAILURE',
      message: 'Email service authentication failed. Please contact support.',
      details: {
        channel: 'email',
        provider: 'brevo',
        reason: 'authentication_failed',
        httpStatus: 401,
      },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const logs = JSON.stringify(vi.mocked(Logger.prototype.error).mock.calls);
    for (const secret of [
      'sensitive-provider-payload',
      'test-brevo-key',
      '123456',
      'patient@example.test',
    ])
      expect(logs).not.toContain(secret);
  });

  it('reports duplicate acceptance as uncertain without inventing a message ID', async () => {
    mockBrevo().mockResolvedValue(
      new Response(
        JSON.stringify({ code: 'duplicate_parameter', message: 'Private original response' }),
        { status: 400 },
      ),
    );
    const service = createEmailService(50, { BREVO_API_KEY: 'test-brevo-key' });
    await expect(
      service.sendNotificationEmail({
        to: 'patient@example.test',
        subject: 'Appointment',
        html: '<p>Details</p>',
        idempotencyKey: 'existing-event',
      }),
    ).rejects.toMatchObject({
      code: 'PROVIDER_FAILURE',
      details: {
        channel: 'email',
        provider: 'brevo',
        reason: 'delivery_unconfirmed',
        httpStatus: 400,
      },
    });
  });

  it.each([
    {},
    { messageId: null },
    { messageId: 123 },
    { messageId: '' },
    { messageId: '   ' },
    [],
    'invalid',
  ])('does not claim delivery with a malformed message ID: %j', async (payload) => {
    mockBrevo().mockResolvedValue(new Response(JSON.stringify(payload), { status: 201 }));
    await expect(
      createEmailService(50, { BREVO_API_KEY: 'test-brevo-key' }).sendVerificationCode(
        'patient@example.test',
        '123456',
      ),
    ).rejects.toMatchObject({
      code: 'PROVIDER_FAILURE',
      details: { channel: 'email', provider: 'brevo', reason: 'invalid_response' },
    });
  });
  it('uses a stable idempotency key for retries of the same notification event', async () => {
    resendSend.mockResolvedValue({ data: { id: 'email-id' }, error: null });
    const service = createEmailService();

    const input = {
      to: 'patient@example.test',
      subject: 'Appointment',
      html: '<p>Details</p>',
      idempotencyKey: 'event-1',
    };
    await service.sendNotificationEmail(input);
    await service.sendNotificationEmail(input);

    const firstOptions = resendSend.mock.calls[0]?.[1] as { idempotencyKey?: string };
    const secondOptions = resendSend.mock.calls[1]?.[1] as { idempotencyKey?: string };
    expect(firstOptions.idempotencyKey).toMatch(UUID_PATTERN);
    expect(secondOptions.idempotencyKey).toBe(firstOptions.idempotencyKey);
  });

  it('fails within the configured provider timeout', async () => {
    resendSend.mockReturnValue(new Promise(() => undefined));
    const service = createEmailService(5);

    await expect(
      service.sendPasswordResetCode('patient@example.test', '123456'),
    ).rejects.toMatchObject({ code: 'PROVIDER_FAILURE' });

    const requestOptions = resendSend.mock.calls[0]?.[1] as { signal?: AbortSignal };
    expect(requestOptions.signal).toBeInstanceOf(AbortSignal);
    expect(requestOptions.signal?.aborted).toBe(true);
  });
});
