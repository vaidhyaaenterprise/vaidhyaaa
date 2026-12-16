import type { ConversationSessionRow } from '@vaidya/db';

const CALLER_VERIFICATION_TTL_MS = 60 * 60 * 1000;

/** Accept formatting, never partial numbers, extensions, or arbitrary text. */
export function patientLookupPhoneVariants(value: string): string[] | null {
  if (value.length > 64 || !/^\+?[\d\s().-]+$/.test(value)) return null;
  let digits = value.replace(/\D/g, '');
  const international = value.startsWith('+') || digits.startsWith('00');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (!international && digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (!/^[1-9]\d{7,14}$/.test(digits)) return null;
  if (digits.length === 12 && digits.startsWith('91')) {
    const local = digits.slice(2);
    return [local, digits, `00${digits}`, `0${local}`];
  }
  if (!international && digits.length === 10) {
    return [digits, `91${digits}`, `0091${digits}`, `0${digits}`];
  }
  return [digits, `00${digits}`];
}

export function verifiedCallerPhoneVariants(
  session: Pick<
    ConversationSessionRow,
    'channel' | 'status' | 'createdAt' | 'expiresAt' | 'verifiedCallerPhone'
  >,
  claimedPhone?: string | null,
): string[] | null {
  const now = Date.now();
  const age = now - session.createdAt.getTime();
  if (
    session.channel !== 'voice_call' ||
    session.status !== 'active' ||
    !session.verifiedCallerPhone ||
    !Number.isFinite(age) ||
    age >= CALLER_VERIFICATION_TTL_MS ||
    (session.expiresAt && session.expiresAt.getTime() <= now)
  ) {
    return null;
  }
  const verified = patientLookupPhoneVariants(session.verifiedCallerPhone);
  if (!claimedPhone) return verified;
  const claimed = patientLookupPhoneVariants(claimedPhone);
  return claimed && verified?.includes(claimed[0]!) ? verified : null;
}
