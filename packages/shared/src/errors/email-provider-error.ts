import { z } from 'zod';

export const EMAIL_ERROR_PROVIDERS = ['brevo', 'smtp', 'resend', 'none'] as const;
export const EMAIL_PROVIDER_FAILURE_REASONS = [
  'provider_missing',
  'sender_missing',
  'sender_invalid',
  'authentication_failed',
  'access_denied',
  'sender_rejected',
  'rate_limited',
  'provider_unavailable',
  'timeout',
  'network_error',
  'invalid_response',
  'request_rejected',
  'delivery_unconfirmed',
] as const;

export type EmailErrorProvider = (typeof EMAIL_ERROR_PROVIDERS)[number];
export type EmailProviderFailureReason = (typeof EMAIL_PROVIDER_FAILURE_REASONS)[number];
export type SafeEmailProviderErrorDetails = {
  channel: 'email';
  provider: EmailErrorProvider;
  reason: EmailProviderFailureReason;
  httpStatus?: number;
};

const safeEmailErrorDetailsSchema = z.object({
  channel: z.literal('email'),
  provider: z.enum(EMAIL_ERROR_PROVIDERS),
  reason: z.enum(EMAIL_PROVIDER_FAILURE_REASONS),
  httpStatus: z.number().int().min(400).max(599).optional(),
});

const SAFE_MESSAGES: Record<EmailProviderFailureReason, string> = {
  provider_missing: 'Email sending is not configured. Please contact support.',
  sender_missing: 'Email sender is not configured. Please contact support.',
  sender_invalid: 'Email sender configuration is invalid. Please contact support.',
  authentication_failed: 'Email service authentication failed. Please contact support.',
  access_denied: 'The email provider denied access. Please contact support.',
  sender_rejected: 'The email provider rejected the sender. Please contact support.',
  rate_limited: 'Email sending is temporarily limited. Please try again later.',
  provider_unavailable: 'The email service is temporarily unavailable. Please try again later.',
  timeout: 'The email service took too long to respond. Please try again shortly.',
  network_error: 'The email service could not be reached. Please try again shortly.',
  invalid_response:
    'The email service returned an invalid response. Delivery could not be confirmed.',
  request_rejected: 'The email provider rejected the request. Please contact support.',
  delivery_unconfirmed:
    'Email delivery could not be confirmed. Please check delivery status before retrying.',
};

/** Rebuild a public error from categories, never from provider messages or payloads. */
export function getSafeEmailProviderError(details: unknown): {
  message: string;
  details: SafeEmailProviderErrorDetails;
} | null {
  const parsed = safeEmailErrorDetailsSchema.safeParse(details);
  if (!parsed.success) return null;
  const { provider, reason, httpStatus } = parsed.data;
  if ((provider === 'none') !== (reason === 'provider_missing')) return null;
  return {
    message: SAFE_MESSAGES[reason],
    details: {
      channel: 'email',
      provider,
      reason,
      ...(httpStatus !== undefined ? { httpStatus } : {}),
    },
  };
}
