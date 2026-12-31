import { z } from 'zod';

export const PORTAL_ACTIVITY_RETENTION_DAYS = 60;
export const CLINIC_SUBSCRIPTION_PLANS = {
  basic: {
    name: 'Basic',
    doctor_login_limit: 2,
    daily_agent_minutes_limit: 30,
    activity_log_visible_days: 30,
  },
  pro: {
    name: 'Pro',
    doctor_login_limit: 5,
    daily_agent_minutes_limit: 60,
    activity_log_visible_days: 60,
  },
  custom: { name: 'Custom' },
} as const;

export const clinicSubscriptionPlanSchema = z.enum(['basic', 'pro', 'custom']);
export const clinicPlanLimitsSchema = z.object({
  doctor_login_limit: z.number().int().min(0).max(2_147_483_647),
  daily_agent_minutes_limit: z.number().int().min(0).max(2_147_483_647),
  activity_log_visible_days: z.number().int().min(1).max(PORTAL_ACTIVITY_RETENTION_DAYS),
});

export const clinicLanguageItemSchema = z.object({
  language_code: z.string().min(1),
  enabled: z.boolean(),
  is_default: z.boolean(),
});

export const clinicLanguagesResponseSchema = z.object({
  default_language_code: z.string(),
  languages: z.array(clinicLanguageItemSchema),
});

export const replaceClinicLanguagesSchema = z.object({
  default_language_code: z.string().min(1),
  languages: z.array(clinicLanguageItemSchema),
});

export const supportedLanguageResponseSchema = z.object({
  language_code: z.string(),
  display_name: z.string(),
  enabled_platform_wide: z.boolean(),
});

export const clinicSubscriptionResponseSchema = z.object({
  plan_key: z.string(),
  plan_name: z.string(),
  status: z.string(),
  included_voice_minutes: z.number().int(),
  subscription_plan: clinicSubscriptionPlanSchema.nullable().optional(),
  limits: clinicPlanLimitsSchema.nullable().optional(),
  max_concurrent_calls: z.number().int(),
  recording_retention_days: z.number().int(),
  transcript_retention_days: z.number().int(),
  trial_end: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
});

export const clinicUsageResponseSchema = z.object({
  month: z.string(),
  plan_name: z.string().optional(),
  subscription_status: z.string().optional(),
  used_voice_minutes: z.number().int(),
  included_voice_minutes: z.number().int(),
  remaining_voice_seconds: z.number().int().nonnegative().optional(),
  voice_call_count: z.number().int(),
});

export const CLINIC_SUBSCRIPTION_UPGRADE_EVENT = 'clinic.subscription_upgrade_requested';
export const CLINIC_REQUESTED_PLAN_MAX_LENGTH = 500;

export const clinicSubscriptionUpgradeRequestSchema = z
  .object({
    request_id: z.string().uuid(),
    requested_plan: z
      .string()
      .trim()
      .min(1)
      .max(CLINIC_REQUESTED_PLAN_MAX_LENGTH)
      .refine((value) => !value.includes('\0')),
  })
  .strict();

export function formatClinicUpgradeRequestSubject(planName?: string): string {
  const name = planName?.replace(/\s+/gu, ' ').trim().slice(0, 100);
  return name
    ? `AI Voice Agent quota upgrade request — ${name}`
    : 'AI Voice Agent quota upgrade request';
}

export const clinicDailyVoiceUsageResponseSchema = z.object({
  date: z.string().date(),
  reset_at: z.string().datetime(),
  plan_name: z.string(),
  included_voice_minutes: z.number().int().nonnegative(),
  used_voice_seconds: z.number().finite().nonnegative(),
  call_count: z.number().int().nonnegative().nullable().optional(),
  synced_at: z.string().datetime().nullable().optional(),
  agent_limit_reached: z.boolean().optional(),
});

export const platformSubscriptionChangeSchema = z
  .object({
    plan_key: z.string().min(1),
    status: z.string().min(1),
    trial_end: z.string().nullable().optional(),
    notes: z.string().nullable().optional(),
    limits: clinicPlanLimitsSchema.optional(),
  })
  .refine((input) => input.plan_key !== 'custom' || input.limits !== undefined, {
    message: 'Enter the doctor login, agent minute and activity log limits for a custom plan.',
    path: ['limits'],
  });

export type ClinicLanguagesResponse = z.infer<typeof clinicLanguagesResponseSchema>;
export type ReplaceClinicLanguagesInput = z.infer<typeof replaceClinicLanguagesSchema>;
export type ClinicSubscriptionResponse = z.infer<typeof clinicSubscriptionResponseSchema>;
export type ClinicSubscriptionUpgradeRequest = z.infer<
  typeof clinicSubscriptionUpgradeRequestSchema
>;
export type ClinicSubscriptionPlan = z.infer<typeof clinicSubscriptionPlanSchema>;
export type ClinicPlanLimits = z.infer<typeof clinicPlanLimitsSchema>;
export type ClinicUsageResponse = z.infer<typeof clinicUsageResponseSchema>;
export type ClinicDailyVoiceUsageResponse = z.infer<typeof clinicDailyVoiceUsageResponseSchema>;
export type PlatformSubscriptionChangeInput = z.infer<typeof platformSubscriptionChangeSchema>;
