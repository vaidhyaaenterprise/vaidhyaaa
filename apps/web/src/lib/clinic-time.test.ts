import { describe, expect, it } from 'vitest';

import { formatClinicDateTime } from './clinic-time';

describe('formatClinicDateTime', () => {
  const options = {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  } as const;

  it.each([
    '2026-12-02T18:40:00Z',
    '2026-12-03T00:10:00+05:30',
    '2026-12-03 00:10:00',
    '2026-12-03T00:10:00.123456',
  ])('shows %s as 12:10 am on the correct clinic day', (value) => {
    expect(formatClinicDateTime(value, 'Asia/Kolkata', options)).toBe('3 Dec 2026, 12:10 am');
  });

  it('respects the configured clinic timezone for instants and preserves local calendar dates', () => {
    expect(formatClinicDateTime('2026-12-02T18:40:00Z', 'Asia/Tokyo', options)).toBe(
      '3 Dec 2026, 3:40 am',
    );
    expect(
      formatClinicDateTime('2026-12-03', 'America/Los_Angeles', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
    ).toBe('3 Dec 2026');
  });
});
