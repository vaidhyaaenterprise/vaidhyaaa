import { AppError, getSafeEmailProviderError, type MessagingProvider } from '@vaidya/shared';

const DEFINITE_EMAIL_REJECTIONS = new Set([
  'provider_missing',
  'sender_missing',
  'sender_invalid',
  'authentication_failed',
  'access_denied',
  'sender_rejected',
  'request_rejected',
]);
const DEFINITE_WHATSAPP_REJECTIONS = new Set([
  'provider_disabled',
  'configuration_missing',
  'insecure_transport',
  'authentication_failed',
  'instance_unavailable',
  'request_rejected',
]);

/** Throttling and uncertain transport outcomes retain their active code and cooldown. */
export function isDefiniteOtpDeliveryFailure(error: unknown): boolean {
  if (!(error instanceof AppError) || error.code !== 'PROVIDER_FAILURE') return false;
  const email = getSafeEmailProviderError(error.details);
  if (email) return DEFINITE_EMAIL_REJECTIONS.has(email.details.reason);
  const details = error.details;
  return (
    !!details &&
    details.channel === 'whatsapp' &&
    details.provider === 'evolution' &&
    typeof details.reason === 'string' &&
    DEFINITE_WHATSAPP_REJECTIONS.has(details.reason)
  );
}

export async function sendWhatsAppOtp(
  messaging: MessagingProvider,
  recipient: string,
  otp: string,
  purpose: string,
) {
  const response = await messaging.sendWhatsApp({
    recipient,
    templateKey: 'whatsapp.otp',
    payload: { otp, purpose },
  });
  if (!response?.providerMessageId?.trim()) {
    throw new AppError(
      'PROVIDER_FAILURE',
      'The WhatsApp provider did not confirm message acceptance.',
      {
        channel: 'whatsapp',
        provider: 'evolution',
        reason: 'invalid_response',
        deliveryUncertain: true,
      },
    );
  }
  return response;
}
