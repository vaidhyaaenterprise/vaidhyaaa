import { createHash, randomUUID } from 'node:crypto';

import { Inject, Injectable, Logger } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { Resend, type CreateEmailRequestOptions } from 'resend';

import { type ApiEnv } from '@vaidya/config';
import {
  AppError,
  getSafeEmailProviderError,
  type EmailErrorProvider,
  type EmailProviderFailureReason,
} from '@vaidya/shared';

import { API_ENV } from '../../config/api-config.module';

const DEFAULT_EMAIL_FROM = 'Vaidhyaa <noreply@vaidya.local>';

type EmailLayoutInput = {
  title: string;
  greeting: string;
  paragraphs: string[];
  code: string;
  expiryMinutes: number;
};

export type NotificationEmailInput = {
  to: string;
  subject: string;
  html: string;
  text?: string;
  idempotencyKey?: string;
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[character]!;
  });
}

function buildEmailLayout(input: EmailLayoutInput): string {
  const paragraphsHtml = input.paragraphs
    .map(
      (paragraph) =>
        `<p style="margin:0 0 14px 0;font-size:15px;line-height:1.65;color:#334155;">${escapeHtml(paragraph)}</p>`,
    )
    .join('');

  const codeHtml = input.code
    ? `<div style="background:#f0fdfa;border:1px dashed #14b8a6;border-radius:10px;padding:18px;margin:8px 0 18px 0;text-align:center;">
         <span style="font-size:30px;font-weight:800;letter-spacing:8px;color:#0f766e;font-family:monospace;">${escapeHtml(input.code)}</span>
       </div>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
</head>
<body style="margin:0;padding:0;background:#f1f5f9;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e2e8f0;">
          <tr>
            <td style="background:#0f766e;padding:20px 28px;">
              <p style="margin:0;color:#ffffff;font-size:18px;font-weight:800;font-family:Arial,Helvetica,sans-serif;">Vaidhyaa</p>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;font-family:Arial,Helvetica,sans-serif;">
              <h1 style="margin:0 0 16px 0;font-size:22px;font-weight:800;color:#0f172a;">${escapeHtml(input.title)}</h1>
              <p style="margin:0 0 14px 0;font-size:15px;line-height:1.65;color:#334155;">${escapeHtml(input.greeting)}</p>
              ${paragraphsHtml}
              ${codeHtml}
              <p style="margin:0 0 18px 0;font-size:13px;line-height:1.6;color:#64748b;">
                This code will expire in ${input.expiryMinutes} minutes.
              </p>
              <p style="margin:0 0 18px 0;font-size:13px;line-height:1.6;color:#64748b;">
                If you did not request this, you can safely ignore this email.
              </p>
              <p style="margin:0;font-size:13px;color:#94a3b8;">Thank you,<br/>The Vaidhyaa Team</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

type EmailProvider = Exclude<EmailErrorProvider, 'none'> | 'dev';

class EmailProviderTimeoutError extends Error {}

function emailFailure(
  provider: EmailErrorProvider,
  reason: EmailProviderFailureReason,
  httpStatus?: number,
): AppError {
  const safe = getSafeEmailProviderError({
    channel: 'email',
    provider,
    reason,
    ...(httpStatus !== undefined &&
    Number.isInteger(httpStatus) &&
    httpStatus >= 400 &&
    httpStatus <= 599
      ? { httpStatus }
      : {}),
  })!;
  return new AppError('PROVIDER_FAILURE', safe.message, safe.details);
}

function errorRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function providerRejection(
  provider: EmailErrorProvider,
  status: number | undefined,
  payload: unknown,
): AppError {
  const error = errorRecord(payload);
  const code = error.code ?? error.name;
  if (status === 401) {
    return emailFailure(provider, 'authentication_failed', status);
  }
  if (status === 403) return emailFailure(provider, 'access_denied', status);
  if (status === 408) return emailFailure(provider, 'timeout', status);
  if (status === 429) return emailFailure(provider, 'rate_limited', status);
  if (status !== undefined && status >= 500)
    return emailFailure(provider, 'provider_unavailable', status);
  if (provider === 'brevo' && status === 400 && code === 'duplicate_parameter') {
    return emailFailure(provider, 'delivery_unconfirmed', status);
  }
  if (code === 'unauthorized' || code === 'invalid_api_key' || code === 'missing_api_key') {
    return emailFailure(provider, 'authentication_failed', status);
  }
  // Brevo reports sender verification failures as invalid_parameter. Inspect
  // only this narrow phrase; never copy its provider-supplied text into logs.
  if (
    provider === 'brevo' &&
    status === 400 &&
    code === 'invalid_parameter' &&
    typeof error.message === 'string' &&
    (/\bsender(?:\s+email)?(?:\s+address)?\s+(?:is\s+)?(?:not\s+(?:valid|verified|authorized|allowed)|invalid|unverified)\b/i.test(
      error.message,
    ) ||
      /\b(?:invalid|unverified)\s+sender\b/i.test(error.message))
  )
    return emailFailure(provider, 'sender_rejected', status);
  return emailFailure(
    provider,
    status === undefined ? 'network_error' : 'request_rejected',
    status,
  );
}

function classifyEmailFailure(error: unknown, provider: EmailErrorProvider): AppError {
  if (error instanceof AppError && error.code === 'PROVIDER_FAILURE') {
    const safe = getSafeEmailProviderError(error.details);
    if (safe && safe.details.provider === provider) {
      return new AppError('PROVIDER_FAILURE', safe.message, safe.details);
    }
  }
  const record = errorRecord(error);
  if (
    error instanceof EmailProviderTimeoutError ||
    record.name === 'AbortError' ||
    record.code === 'ETIMEDOUT'
  ) {
    return emailFailure(provider, 'timeout');
  }
  if (provider === 'smtp') {
    if (record.code === 'EAUTH') return emailFailure(provider, 'authentication_failed');
    if (record.code === 'EENVELOPE' || record.code === 'EMESSAGE') {
      return emailFailure(provider, 'request_rejected');
    }
  }
  return emailFailure(provider, 'network_error');
}

async function withAbortableProviderTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
): Promise<T> {
  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timeout = setTimeout(() => {
      controller.abort();
      reject(new EmailProviderTimeoutError());
    }, timeoutMs);
  });

  try {
    return await Promise.race([operation(controller.signal), timeoutPromise]);
  } finally {
    if (timeout) {
      clearTimeout(timeout);
    }
  }
}

function emailIdempotencyKey(input: NotificationEmailInput): string {
  // Retries of a persisted notification event reuse its key. Separate sends,
  // including equal OTP values in later requests, must remain distinct events.
  const digest = createHash('sha256')
    .update(input.to.trim().toLowerCase())
    .update('\0')
    .update(input.idempotencyKey ?? randomUUID())
    .digest();
  // Brevo requires a UUID. Keep deterministic event/recipient identity without
  // putting recipient addresses or event details in the provider header.
  digest[6] = (digest[6]! & 0x0f) | 0x40;
  digest[8] = (digest[8]! & 0x3f) | 0x80;
  const hex = digest.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function parseSender(
  sender: string,
  provider: EmailErrorProvider,
): { email: string; name?: string } {
  const match = sender.match(/^(.*?)\s*<([^<>]+)>$/);
  const email = (match?.[2] ?? sender).trim();
  const name = match?.[1]?.trim().replace(/^"(.*)"$/, '$1');
  if (
    /[\r\n]/.test(sender) ||
    !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(email) ||
    email.toLowerCase().endsWith('.local')
  ) {
    throw emailFailure(provider, 'sender_invalid');
  }
  return { email, ...(name ? { name } : {}) };
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly provider: EmailProvider;
  private smtpTransport: Transporter | null = null;
  private readonly resendClient: Resend | null = null;

  constructor(@Inject(API_ENV) private readonly env: ApiEnv) {
    if (this.env.BREVO_API_KEY) {
      this.provider = 'brevo';
    } else if (this.env.SMTP_HOST && this.env.SMTP_USER && this.env.SMTP_PASS) {
      this.provider = 'smtp';
      this.smtpTransport = createTransport({
        host: this.env.SMTP_HOST,
        port: this.env.SMTP_PORT,
        secure: this.env.SMTP_PORT === 465,
        requireTLS: this.env.SMTP_PORT !== 465,
        auth: { user: this.env.SMTP_USER, pass: this.env.SMTP_PASS },
        connectionTimeout: this.env.EMAIL_PROVIDER_TIMEOUT_MS,
        greetingTimeout: this.env.EMAIL_PROVIDER_TIMEOUT_MS,
        socketTimeout: this.env.EMAIL_PROVIDER_TIMEOUT_MS,
        dnsTimeout: this.env.EMAIL_PROVIDER_TIMEOUT_MS,
      });
    } else if (this.env.RESEND_API_KEY) {
      this.provider = 'resend';
      this.resendClient = new Resend(this.env.RESEND_API_KEY);
    } else {
      this.provider = 'dev';
    }
  }

  get providerConfigured(): boolean {
    return this.provider !== 'dev';
  }

  private get from(): string {
    const configured = this.env.EMAIL_FROM?.trim();
    if (!configured && this.provider !== 'dev') {
      throw emailFailure(this.provider, 'sender_missing');
    }
    const sender = (configured || DEFAULT_EMAIL_FROM).replace(/^Vaidya(?=\s*<)/, 'Vaidhyaa');
    if (this.provider !== 'dev') parseSender(sender, this.provider);
    return sender;
  }

  async sendVerificationCode(to: string, otp: string): Promise<{ messageId: string }> {
    return this.send({
      to,
      subject: 'Verify your email - Vaidhyaa',
      html: buildEmailLayout({
        title: 'Verify Your Email',
        greeting: 'Hello,',
        paragraphs: ['Thank you for registering with Vaidhyaa.', 'Your verification code is:'],
        code: otp,
        expiryMinutes: 10,
      }),
    });
  }

  async sendPasswordResetCode(to: string, otp: string): Promise<{ messageId: string }> {
    return this.send({
      to,
      subject: 'Reset your password - Vaidhyaa',
      html: buildEmailLayout({
        title: 'Reset Your Password',
        greeting: 'Hello,',
        paragraphs: [
          'We received a request to reset the password for your Vaidhyaa account.',
          'Your password reset code is:',
        ],
        code: otp,
        expiryMinutes: 10,
      }),
    });
  }

  async sendNotificationEmail(input: NotificationEmailInput): Promise<{ messageId: string }> {
    if (!this.providerConfigured) {
      const failure = emailFailure('none', 'provider_missing');
      this.logFailure(failure);
      throw failure;
    }
    return this.send(input);
  }

  private async send(input: NotificationEmailInput): Promise<{ messageId: string }> {
    const startedAt = performance.now();
    if (this.provider === 'dev') {
      if (this.env.NODE_ENV !== 'production') {
        this.logger.warn(
          'No email provider is configured. Set BREVO_API_KEY, SMTP_HOST/SMTP_USER/SMTP_PASS, or RESEND_API_KEY to send real emails.',
        );
        return { messageId: 'dev-console' };
      }
      const failure = emailFailure('none', 'provider_missing');
      this.logFailure(failure);
      throw failure;
    }

    try {
      const { messageId } = await this.sendViaProvider({
        ...input,
        idempotencyKey: emailIdempotencyKey(input),
      });
      if (typeof messageId !== 'string' || !messageId.trim()) {
        throw emailFailure(this.provider, 'invalid_response');
      }
      this.logger.log(
        JSON.stringify({
          event: 'provider_request_completed',
          provider: this.provider,
          operation: 'send_email',
          execution_time: Math.max(0, performance.now() - startedAt),
        }),
      );
      return { messageId };
    } catch (error) {
      const failure = classifyEmailFailure(error, this.provider);
      this.logFailure(failure);
      throw failure;
    }
  }

  private logFailure(failure: AppError): void {
    const safe = getSafeEmailProviderError(failure.details)!;
    const { provider, reason, httpStatus } = safe.details;
    this.logger.error({ provider, reason, ...(httpStatus !== undefined ? { httpStatus } : {}) });
  }

  private async sendViaProvider(
    input: NotificationEmailInput & { idempotencyKey: string },
  ): Promise<{ messageId?: string }> {
    const from = this.from;
    if (this.provider === 'brevo') {
      return withAbortableProviderTimeout(async (signal) => {
        const response = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            accept: 'application/json',
            'content-type': 'application/json',
            'api-key': this.env.BREVO_API_KEY!,
          },
          signal,
          body: JSON.stringify({
            sender: parseSender(from, 'brevo'),
            to: [{ email: input.to }],
            subject: input.subject,
            htmlContent: input.html,
            ...(input.text !== undefined ? { textContent: input.text } : {}),
            headers: { idempotencyKey: input.idempotencyKey },
          }),
        });
        const payload: unknown = await response.json().catch(() => null);
        if (!response.ok) {
          throw providerRejection('brevo', response.status, payload);
        }
        const messageId =
          payload && typeof payload === 'object' && 'messageId' in payload
            ? payload.messageId
            : undefined;
        if (typeof messageId !== 'string' || !messageId.trim()) {
          throw emailFailure('brevo', 'invalid_response');
        }
        return { messageId };
      }, this.env.EMAIL_PROVIDER_TIMEOUT_MS);
    }

    if (this.provider === 'smtp' && this.smtpTransport) {
      // Nodemailer owns the socket, so use its connection, DNS, greeting and
      // inactivity timeouts instead of returning while a send is still alive.
      const info = await this.smtpTransport.sendMail({
        from,
        to: input.to,
        subject: input.subject,
        html: input.html,
        ...(input.text !== undefined ? { text: input.text } : {}),
      });
      return { messageId: info.messageId };
    }

    if (this.provider === 'resend' && this.resendClient) {
      const { data, error } = await withAbortableProviderTimeout((signal) => {
        // Resend forwards request options to fetch, although its public type
        // currently omits RequestInit.signal. Supplying it prevents a timed-
        // out OTP request from completing later and delivering a stale code.
        const requestOptions: CreateEmailRequestOptions & { signal: AbortSignal } = {
          idempotencyKey: input.idempotencyKey,
          signal,
        };
        return this.resendClient!.emails.send(
          {
            from,
            to: [input.to],
            subject: input.subject,
            html: input.html,
            ...(input.text !== undefined ? { text: input.text } : {}),
          },
          requestOptions,
        );
      }, this.env.EMAIL_PROVIDER_TIMEOUT_MS);

      if (error) {
        const status = errorRecord(error).statusCode;
        throw providerRejection('resend', typeof status === 'number' ? status : undefined, error);
      }

      return { messageId: data?.id };
    }

    throw this.provider === 'dev'
      ? emailFailure('none', 'provider_missing')
      : emailFailure(this.provider, 'provider_unavailable');
  }
}
