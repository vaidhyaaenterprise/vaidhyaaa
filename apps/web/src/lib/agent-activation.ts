import { ApiRequestError } from '@/lib/api/client';

const SETUP_LABELS: Record<string, string> = {
  active_doctor: 'an active doctor',
  active_clinic_service: 'an active clinic service',
  doctor_service_mapping: 'a service assigned to a doctor',
  booking_rule: 'doctor booking rules',
  booking_rules_confirmation: 'doctor booking rules',
  clinic_hours: 'clinic working hours',
  doctor_schedules: 'a doctor schedule',
  clinic_hours_or_doctor_schedules: 'clinic hours or a doctor schedule',
  future_slots_or_slot_generation_ready: 'a doctor schedule and booking rules for slots',
};

export function formatAgentActivationError(error: unknown): string {
  if (error instanceof ApiRequestError && error.apiError.code === 'CLINIC_SETUP_INCOMPLETE') {
    const missing = error.apiError.details?.missing;
    if (Array.isArray(missing) && missing.length === 1 && missing[0] === 'booking_rules_confirmation') {
      return 'Review and save booking rules in Clinic setup before enabling the voice agent.';
    }
    const labels = Array.isArray(missing)
      ? [
          ...new Set(
            missing.flatMap((key) =>
              typeof key === 'string' && Object.hasOwn(SETUP_LABELS, key)
                ? [SETUP_LABELS[key]!]
                : [],
            ),
          ),
        ]
      : [];
    return labels.length
      ? `Before enabling the voice agent, configure ${labels.join(', ')}.`
      : 'Complete your clinic setup before enabling the voice agent.';
  }
  return error instanceof Error
    ? error.message
    : 'Failed to update the voice agent. Please try again.';
}
