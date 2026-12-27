import { CLINIC_LOCAL_TIMESTAMP_PATTERN } from '@vaidya/shared';

const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const CLINIC_DATE_OPTIONS = {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
} as const;

const DATE_TIME_OPTIONS = {
  ...CLINIC_DATE_OPTIONS,
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
} as const;

export function parseCalendarDate(value: string): Date | null {
  if (!CALENDAR_DATE.test(value) || value.startsWith('0000-')) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
}

export function formatCalendarDate(value: string): string {
  return value.replace(CALENDAR_DATE, '$3/$2/$1');
}

export function formatClinicDate(value: string, timezone: string): string {
  if (CALENDAR_DATE.test(value)) return formatCalendarDate(value);
  return formatClinicDateTime(value, timezone, CLINIC_DATE_OPTIONS);
}

export function formatClinicDateTime(
  value: string,
  timezone: string,
  options: Omit<Intl.DateTimeFormatOptions, 'timeZone' | 'timeZoneName'> = DATE_TIME_OPTIONS,
): string {
  const calendarOnly = CALENDAR_DATE.test(value);
  const wallClock = CLINIC_LOCAL_TIMESTAMP_PATTERN.test(value);
  // Use UTC as a calendar anchor to preserve the fields of an offset-free value.
  const date = new Date(wallClock ? `${value.replace(' ', 'T')}Z` : value);
  if (Number.isNaN(date.getTime())) return value;

  return new Intl.DateTimeFormat('en-IN', {
    ...options,
    timeZone: calendarOnly || wallClock ? 'UTC' : timezone,
  }).format(date);
}
