export const PHONE_VERIFICATION_VALIDATION_MESSAGE =
  'Enter a valid WhatsApp phone number with 10 digits, plus an optional country code.';

// E.164 uses one digit for +1 and +7. The other assigned calling codes have
// either two digits from this list or three digits.
const TWO_DIGIT_CALLING_CODES = new Set([
  '20',
  '27',
  '30',
  '31',
  '32',
  '33',
  '34',
  '36',
  '39',
  '40',
  '41',
  '43',
  '44',
  '45',
  '46',
  '47',
  '48',
  '49',
  '51',
  '52',
  '53',
  '54',
  '55',
  '56',
  '57',
  '58',
  '60',
  '61',
  '62',
  '63',
  '64',
  '65',
  '66',
  '81',
  '82',
  '84',
  '86',
  '90',
  '91',
  '92',
  '93',
  '94',
  '95',
  '98',
]);

export function isValidPhoneVerificationNumber(value: string, defaultCountryCode = '91'): boolean {
  const phone = value.trim();
  if (phone.length > 64 || !/^\+?[\d\s().-]+$/.test(phone)) return false;

  const digits = phone.replace(/[\s().-]/g, '');
  if (digits.startsWith('+') || digits.startsWith('00')) {
    const international = digits.startsWith('+') ? digits.slice(1) : digits.slice(2);
    if (!/^[1-9]\d{10,12}$/.test(international)) return false;
    if (/^[17]/.test(international)) return international.length === 11;
    if (TWO_DIGIT_CALLING_CODES.has(international.slice(0, 2))) return international.length === 12;
    return international.length === 13;
  }

  return (
    /^0?\d{10}$/.test(digits) ||
    (/^[1-9]\d{0,2}$/.test(defaultCountryCode) &&
      digits.startsWith(defaultCountryCode) &&
      digits.length === defaultCountryCode.length + 10)
  );
}
