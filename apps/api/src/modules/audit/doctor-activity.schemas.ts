import { z } from 'zod';
import { AppError } from '@vaidya/shared';

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !value.startsWith('0000') && !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, 'Enter a valid date in YYYY-MM-DD format.');

export const doctorActivityQuerySchema = z.object({
  from: calendarDate.optional(),
  to: calendarDate.optional(),
  order: z.enum(['asc', 'desc']).default('desc'),
  cursor: z.string().min(1).max(2048).optional(),
}).strict();
export type DoctorActivityQuery = z.infer<typeof doctorActivityQuerySchema>;

export const doctorManualActivitySchema = z.object({
  summary: z.string().trim().min(1, 'Enter an activity.').max(1000, 'Use 1,000 characters or fewer.'),
}).strict();

export const doctorActivityEventSchema = z.discriminatedUnion('event', [
  z.object({ event: z.literal('consultation_started'), target_id: z.string().uuid() }).strict(),
  z.object({ event: z.literal('consultation_skipped'), target_id: z.string().uuid() }).strict(),
  z.object({ event: z.literal('consultation_draft_saved'), target_id: z.string().uuid() }).strict(),
  z.object({ event: z.literal('appointment_viewed'), target_id: z.string().uuid() }).strict(),
  z.object({ event: z.literal('patient_history_viewed'), target_id: z.string().uuid() }).strict(),
  z.object({ event: z.literal('portal_page_viewed'), page: z.enum(['today', 'activity', 'analytics', 'history', 'settings']) }).strict(),
  z.object({ event: z.literal('portal_signed_out') }).strict(),
]);
export type DoctorActivityEvent = z.infer<typeof doctorActivityEventSchema>;

export function parseDoctorActivityInput<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new AppError('VALIDATION_ERROR', parsed.error.issues[0]?.message ?? 'Invalid activity request.');
  }
  return parsed.data;
}
