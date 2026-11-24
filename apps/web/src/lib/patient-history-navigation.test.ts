import { describe, expect, it } from 'vitest';

import { buildPatientHistoryHref, parsePatientHistoryLookup } from './patient-history-navigation';

describe('patient history navigation', () => {
  it.each(['admin', 'doctor'] as const)(
    'keeps appointment identity in the %s history route',
    (role) => {
      const href = buildPatientHistoryHref({
        role,
        phone: ' 9876543210 ',
        appointmentId: ' appointment-1 ',
        clinicId: ' clinic-1 ',
      });
      const url = new URL(href, 'https://clinic.example');
      expect(url.pathname).toBe(role === 'doctor' ? '/doctor/patient-history' : '/patient-history');
      expect([...url.searchParams]).toEqual([
        ['phone', '9876543210'],
        ['appointment_id', 'appointment-1'],
        ['clinic_id', 'clinic-1'],
      ]);
      expect(parsePatientHistoryLookup(Object.fromEntries(url.searchParams))).toEqual({
        phone: '9876543210',
        appointmentId: 'appointment-1',
        clinicId: 'clinic-1',
      });
    },
  );

  it('encodes supplied phone punctuation without inventing a country prefix', () => {
    const url = new URL(
      buildPatientHistoryHref({ role: 'admin', phone: '+91 98765&43210' }),
      'https://clinic.example',
    );
    expect(url.searchParams.get('phone')).toBe('+91 98765&43210');
    expect(url.searchParams.size).toBe(1);
  });

  it('omits blank optional values and returns a bare route for blank phone', () => {
    expect(
      parsePatientHistoryLookup({ phone: ' 9876543210 ', appointment_id: ' ', clinic_id: '' }),
    ).toEqual({ phone: '9876543210' });
    expect(parsePatientHistoryLookup({ appointment_id: 'appointment-1' })).toBeUndefined();
    expect(parsePatientHistoryLookup({ phone: ' ' })).toBeUndefined();
    expect(
      buildPatientHistoryHref({ role: 'doctor', phone: ' ', appointmentId: 'appointment-1' }),
    ).toBe('/doctor/patient-history');
  });

  it.each(['phone', 'appointment_id', 'clinic_id'])(
    'rejects repeated %s query parameters as an ambiguous lookup',
    (key) => {
      expect(
        parsePatientHistoryLookup({
          phone: '9876543210',
          appointment_id: 'appointment-1',
          clinic_id: 'clinic-1',
          [key]: ['first', 'second'],
        }),
      ).toBeUndefined();
    },
  );
});
