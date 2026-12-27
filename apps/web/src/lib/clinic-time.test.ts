import { describe, expect, it } from 'vitest';

import { formatClinicDate, formatClinicDateTime } from './clinic-time';

describe('formatClinicDateTime', () => {
  it.each([
    '2026-12-02T18:40:00Z',
    '2026-12-03T00:10:00+05:30',
    '2026-12-03 00:10:00',
    '2026-12-03T00:10:00.123456',
  ])('shows %s as 12:10 am on the correct clinic day', (value) => {
    expect(formatClinicDateTime(value, 'Asia/Kolkata')).toBe('03/12/2026, 12:10 am');
  });

  it('respects the configured clinic timezone for instants and preserves local calendar dates', () => {
    expect(formatClinicDateTime('2026-12-02T18:40:00Z', 'Asia/Tokyo')).toBe(
      '03/12/2026, 3:40 am',
    );
    expect(formatClinicDate('2026-12-03', 'America/Los_Angeles')).toBe('03/12/2026');
  });
});
