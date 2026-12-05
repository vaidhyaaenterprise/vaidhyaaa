import { describe, expect, it } from 'vitest';
import { callInboxOutcomeSchema, normalizeCallInboxOutcome } from './call-inbox';

describe('call inbox outcome normalization', () => {
  it.each([
    ['Appointment Booked', 'appointment_booked'],
    ['appointment-created', 'appointment_booked'],
    ['cancelled_appointment', 'appointment_cancelled'],
    ['Appointment Canceled', 'appointment_cancelled'],
    ['rescheduled appointment', 'appointment_rescheduled'],
    ['GENERAL ENQUIRY', 'general_inquiry'],
    ['callback-needed', 'callback_requested'],
    ['Emergency Case', 'emergency'],
  ])('normalizes %s to %s', (raw, expected) => {
    expect(normalizeCallInboxOutcome(raw)).toBe(expected);
  });
  it.each([
    null,
    undefined,
    '',
    'completed',
    'answered',
    'unknown',
    '__proto__',
    'constructor',
    123,
    {},
  ])('preserves unclassified summaries with Other for %s', (raw) => {
    expect(normalizeCallInboxOutcome(raw)).toBe('other');
  });
  it('accepts the fallback as a filter without accepting arbitrary labels', () => {
    expect(callInboxOutcomeSchema.safeParse('other').success).toBe(true);
    expect(callInboxOutcomeSchema.safeParse('completed').success).toBe(false);
  });
});
