import { PORTAL_ACTIVITY_RETENTION_DAYS } from '@vaidya/shared';

export function doctorActivityCutoff(now: Date, days = PORTAL_ACTIVITY_RETENTION_DAYS): Date {
  return new Date(now.getTime() - days * 86_400_000);
}

function dateFormatter(timezone: string) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
  });
}

function formattedActivityDate(instant: Date, formatter: Intl.DateTimeFormat): string {
  const parts = formatter.formatToParts(instant);
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)!.value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}

export function activityDateInTimezone(instant: Date, timezone: string): string {
  return formattedActivityDate(instant, dateFormatter(timezone));
}

export function nextActivityDate(day: string): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

/** First instant of a clinic-local date, including days with a daylight-saving transition. */
export function activityDateStart(day: string, timezone: string): Date {
  const anchor = Date.parse(`${day}T00:00:00.000Z`);
  const formatter = dateFormatter(timezone);
  let low = anchor - 36 * 60 * 60 * 1000;
  let high = anchor + 36 * 60 * 60 * 1000;
  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    if (formattedActivityDate(new Date(middle), formatter) < day) low = middle + 1;
    else high = middle;
  }
  return new Date(low);
}
