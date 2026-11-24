import { describe, expect, it } from 'vitest';

import { formatActivitySummary } from './activity-display';

describe('formatActivitySummary', () => {
  it.each([
    ['admin_create_doctor', 'Added a doctor: Merp.', 'Added a doctor: Dr. Merp.'],
    ['admin_update_doctor', 'Updated doctor details: Merp.', 'Updated doctor details: Dr. Merp.'],
    ['admin_link_doctor_login', 'Linked a doctor login: Merp.', 'Linked a doctor login: Dr. Merp.'],
  ])('formats %s without changing the saved summary', (action, summary, expected) => {
    const entry = { action, source: 'automatic' as const, summary };
    expect(formatActivitySummary(entry)).toBe(expected);
    expect(entry.summary).toBe(summary);
  });

  it.each(['Dr. Merp', 'Dr Merp', 'DR.Merp', 'Dr. Dr. Merp', 'கார்த்திக்'])(
    'preserves a single doctor title for %s',
    (name) => {
      const entry = {
        action: 'admin_create_doctor',
        source: 'automatic' as const,
        summary: `Added a doctor: ${name}.`,
      };
      const display = formatActivitySummary(entry);
      expect(display).toBe(`Added a doctor: Dr. ${name === 'கார்த்திக்' ? name : 'Merp'}.`);
      expect(formatActivitySummary({ ...entry, summary: display })).toBe(display);
    },
  );

  it.each([
    ['admin_create_login', 'Created a portal login: Merp.'],
    ['appointment_updated', 'Updated an appointment for Merp.'],
    ['admin_create_service', 'Added a clinic service: Merp.'],
    ['admin_create_manual_entry', 'Added a knowledge question: Merp.'],
    ['admin_create_login', 'Added a doctor: Merp.'],
    ['admin_create_doctor', 'Added a doctor.'],
    ['admin_create_doctor', 'Added a doctor: .'],
    ['admin_create_doctor', 'Added a doctor: Dr..'],
    ['admin_create_doctor', 'Added a doctor: Merp'],
    ['admin_create_doctor', 'Updated doctor details: Merp.'],
    ['admin_create_doctor', 'Added a doctor: Merp.\nA separate note.'],
  ])('leaves unrelated or unexpected %s text unchanged', (action, summary) => {
    expect(formatActivitySummary({ action, summary, source: 'automatic' })).toBe(summary);
  });

  it('preserves historical manual notes verbatim', () => {
    const entry = {
      action: 'admin_create_doctor',
      source: 'manual' as const,
      summary: 'Added a doctor: Merp.',
    };
    expect(formatActivitySummary(entry)).toBe(entry.summary);
  });
});
