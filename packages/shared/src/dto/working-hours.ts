import { z } from 'zod';

import { dayOfWeekSchema } from './common';

const workingTimeInput = z.string().min(1, 'Enter a start and end time for each slot.');
const timeOfDayPattern = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
const endOfDayPattern = /^24:00(:00)?$/;

export const workingHoursInputSchema = z.object({
  day_of_week: dayOfWeekSchema,
  start_time: workingTimeInput,
  end_time: workingTimeInput,
  active: z.boolean().default(true),
});

type WorkingHoursWindow = z.infer<typeof workingHoursInputSchema> & {
  effective_from?: string | null | undefined;
  effective_to?: string | null | undefined;
};

export function validateWorkingHours(
  windows: WorkingHoursWindow[],
  context: z.RefinementCtx,
  options: { overlapMessage: string; allowEndOfDay?: boolean },
) {
  for (const [index, window] of windows.entries()) {
    const start = window.start_time.padEnd(8, ':00');
    const end = window.end_time.padEnd(8, ':00');
    const validEnd =
      timeOfDayPattern.test(window.end_time) ||
      (options.allowEndOfDay && endOfDayPattern.test(window.end_time));
    if (!timeOfDayPattern.test(window.start_time) || !validEnd || start >= end) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['windows', index],
        message: 'Choose valid working hours with the end time after the start time.',
      });
    }
    if (
      window.effective_from &&
      window.effective_to &&
      window.effective_from > window.effective_to
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['windows', index],
        message: 'The schedule end date must not be before its start date.',
      });
    }
    if (!window.active) continue;
    const overlaps = windows
      .slice(0, index)
      .some(
        (other) =>
          other.active &&
          other.day_of_week === window.day_of_week &&
          other.start_time.padEnd(8, ':00') < end &&
          other.end_time.padEnd(8, ':00') > start &&
          (other.effective_from ?? '0000-01-01') <= (window.effective_to ?? '9999-12-31') &&
          (window.effective_from ?? '0000-01-01') <= (other.effective_to ?? '9999-12-31'),
      );
    if (overlaps) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['windows', index],
        message: options.overlapMessage,
      });
    }
  }
}
