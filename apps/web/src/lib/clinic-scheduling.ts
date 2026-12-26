import { replaceClinicHoursSchema } from '@vaidya/shared';

export const DAY_OF_WEEK_LABELS: Record<number, string> = {
  0: 'Sunday',
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
};

export const LABEL_TO_DAY_OF_WEEK: Record<string, number> = {
  Sunday: 0,
  Monday: 1,
  Tuesday: 2,
  Wednesday: 3,
  Thursday: 4,
  Friday: 5,
  Saturday: 6,
};

export function dayLabel(dayOfWeek: number): string {
  return DAY_OF_WEEK_LABELS[dayOfWeek] ?? `Day ${dayOfWeek}`;
}

export function dayNumber(label: string): number {
  return LABEL_TO_DAY_OF_WEEK[label] ?? 1;
}

type EditableWorkingHours = {
  day: string;
  startTime: string;
  endTime: string;
  active: boolean;
};

export function toWorkingHoursWindows(slots: EditableWorkingHours[]) {
  return slots.filter((slot) => slot.active).map((slot) => ({
    day_of_week: dayNumber(slot.day),
    start_time: slot.startTime,
    end_time: slot.endTime,
    active: true,
  }));
}

export function getNewWorkingHoursTimes(day: string, slots: EditableWorkingHours[]) {
  const defaults = { startTime: '09:00', endTime: '13:00' };
  const daySlots = slots.filter((slot) => slot.day === day && slot.startTime && slot.endTime);
  const windows = toWorkingHoursWindows([...daySlots, { ...defaults, day, active: true }]);
  return replaceClinicHoursSchema.safeParse({ windows }).success
    ? defaults
    : { startTime: '', endTime: '' };
}
