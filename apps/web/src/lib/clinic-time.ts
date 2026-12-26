import { CLINIC_LOCAL_TIMESTAMP_PATTERN } from '@vaidya/shared';

const DATE_TIME_OPTIONS = {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
} as const;

export function formatAppointmentDate(value: string): string {
  return value.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3/$2/$1');
}

export function formatClinicDateTime(
  value: string,
  timezone: string,
  options: Omit<Intl.DateTimeFormatOptions, 'timeZone' | 'timeZoneName'> = DATE_TIME_OPTIONS,
  locale = 'en-IN',
): string {
  const calendarOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const wallClock = CLINIC_LOCAL_TIMESTAMP_PATTERN.test(value);
  // Use UTC as a calendar anchor to preserve the fields of an offset-free value.
  const date = new Date(wallClock ? `${value.replace(' ', 'T')}Z` : value);
  if (Number.isNaN(date.getTime())) return value;

  return new Intl.DateTimeFormat(locale, {
    ...options,
    timeZone: calendarOnly || wallClock ? 'UTC' : timezone,
  }).format(date);
}
