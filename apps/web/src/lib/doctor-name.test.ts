import { describe, expect, it } from 'vitest';

import { formatDoctorName, stripDoctorPrefix } from './doctor-name';

describe('doctor names', () => {
  it('adds a display-only title and preserves the original value', () => {
    const doctor = { name: '  Merp  ' };
    expect(formatDoctorName(doctor.name)).toBe('Dr. Merp');
    expect(doctor.name).toBe('  Merp  ');
    expect(formatDoctorName('கார்த்திக்')).toBe('Dr. கார்த்திக்');
  });

  it.each(['Dr. Merp', 'Dr Merp', 'DR.Merp', 'dr. Dr. Merp'])(
    'avoids duplicate prefixes for %s',
    (name) => {
      expect(formatDoctorName(name)).toBe('Dr. Merp');
      expect(stripDoctorPrefix(name)).toBe('Merp');
    },
  );

  it('does not strip letters from names beginning with Dr', () => {
    expect(formatDoctorName('Dravid')).toBe('Dr. Dravid');
    expect(stripDoctorPrefix('Drishti')).toBe('Drishti');
  });

  it('uses a placeholder when a name is unavailable or consists only of a title', () => {
    expect(formatDoctorName(null)).toBe('Doctor');
    expect(formatDoctorName(undefined, '—')).toBe('—');
    expect(formatDoctorName(' Dr. ')).toBe('Doctor');
    expect(stripDoctorPrefix('Dr')).toBe('');
  });
});
