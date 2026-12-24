import { describe, expect, it } from 'vitest';

import { parseCreatePlatformClinicBody, registerClinicAdminSchema } from './auth';

const validRegistration = {
  clinic_name: 'Vaidhyaa Health Centre',
  clinic_phone: '9876543210',
  address_line1: '1 Clinic Street',
  city: 'Chennai',
  state: 'Tamil Nadu',
  country: 'India',
  zip_code: '600001',
  admin_name: 'Clinic Admin',
  admin_email: 'admin@example.test',
  admin_phone: '9876543210',
  password: 'secret123',
  confirm_password: 'secret123',
};

describe('clinic name validation on creation', () => {
  it.each(['Care Clinic', 'care clinic', 'CARECLINIC', 'Care Hospital', 'care hospital', 'CareHoSpItAl'])(
    'rejects %s in registration and both platform payload formats',
    (name) => {
      const registration = registerClinicAdminSchema.safeParse({
        ...validRegistration,
        clinic_name: name,
      });

      expect(registration.success).toBe(false);
      if (!registration.success) {
        expect(registration.error.issues[0]).toMatchObject({
          path: ['clinic_name'],
          message: 'Remove "clinic" or "hospital" from the name.',
        });
      }

      const admin = { name: 'Clinic Admin' };
      expect(() => parseCreatePlatformClinicBody({ name, admin })).toThrow();
      expect(() => parseCreatePlatformClinicBody({ clinic: { name }, admin })).toThrow();
    },
  );
});

it('accepts a 200-character registration address and rejects a longer one', () => {
  const address = 'a'.repeat(200);
  expect(
    registerClinicAdminSchema.safeParse({ ...validRegistration, address_line1: address }).success,
  ).toBe(true);

  const result = registerClinicAdminSchema.safeParse({
    ...validRegistration,
    address_line1: `${address}a`,
  });
  expect(result.success).toBe(false);
  if (!result.success) {
    expect(result.error.issues[0]).toMatchObject({
      path: ['address_line1'],
      message: 'Hospital address must be 200 characters or fewer.',
    });
  }
});

describe('clinic registration phone validation', () => {
  it('accepts exactly ten digits', () => {
    expect(registerClinicAdminSchema.safeParse(validRegistration).success).toBe(true);
    expect(
      registerClinicAdminSchema.safeParse({
        ...validRegistration,
        clinic_phone: '0123456789',
        admin_phone: '0123456789',
      }).success,
    ).toBe(true);
  });

  it.each([
    ['too short', '987654321'],
    ['too long', '98765432101'],
    ['letters', '98765abcde'],
    ['spaces', '98765 43210'],
    ['country code', '+919876543210'],
  ])('rejects %s clinic phone values', (_case, clinicPhone) => {
    const result = registerClinicAdminSchema.safeParse({
      ...validRegistration,
      clinic_phone: clinicPhone,
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]).toMatchObject({
        path: ['clinic_phone'],
        message: 'Hospital phone number must contain exactly 10 digits.',
      });
    }
  });

  it.each([
    ['too short', '987654321'],
    ['too long', '98765432101'],
    ['letters', '98765abcde'],
    ['spaces', '98765 43210'],
    ['country code', '+919876543210'],
  ])('rejects %s mobile number values', (_case, adminPhone) => {
    const result = registerClinicAdminSchema.safeParse({
      ...validRegistration,
      admin_phone: adminPhone,
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]).toMatchObject({
        path: ['admin_phone'],
        message: 'Mobile number must contain exactly 10 digits.',
      });
    }
  });
});
