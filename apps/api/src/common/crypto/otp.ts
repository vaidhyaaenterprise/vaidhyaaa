import { createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto';

export function generateOtp(length = 6): string {
  let otp = '';
  for (let index = 0; index < length; index += 1) {
    otp += randomInt(0, 10).toString();
  }
  return otp;
}

export function hashOtp(otp: string, pepper: string): string {
  return createHash('sha256').update(`${otp}.${pepper}`).digest('hex');
}

export function verifyOtp(otp: string, expectedHash: string, pepper: string): boolean {
  return matchesOtpHash(hashOtp(otp, pepper), expectedHash);
}

export type AccountOtpState = {
  id: string;
  email?: string | null;
  phone?: string | null;
  sessionVersion?: number;
  otpFactorVersion?: number;
};

export function hashAccountOtp(
  otp: string,
  pepper: string,
  account: AccountOtpState,
  factor: string,
): string {
  return createHmac('sha256', pepper)
    .update(
      JSON.stringify([
        'account-otp',
        account.id,
        account.sessionVersion ?? 0,
        account.otpFactorVersion ?? 0,
        account.email ?? null,
        account.phone ?? null,
        factor,
        otp,
      ]),
    )
    .digest('hex');
}

export function matchesOtpHash(actualHash: string, expectedHash: string): boolean {
  const actual = Buffer.from(actualHash, 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
