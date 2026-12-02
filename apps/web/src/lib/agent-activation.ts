import { ApiRequestError } from '@/lib/api/client';

const SETUP_LABELS: Record<string, string> = {
  fallback_phone: 'a staff contact number in Settings → Agent settings',
  active_doctor: 'an active doctor',
  active_clinic_service: 'an active clinic service',
  doctor_service_mapping: 'a service assigned to a doctor',
  booking_rule: 'doctor booking rules',
  clinic_hours_or_doctor_schedules: 'clinic hours or a doctor schedule',
  future_slots_or_slot_generation_ready: 'a doctor schedule and booking rules for slots',
};

export function formatAgentActivationError(error: unknown): string {
  if (error instanceof ApiRequestError && error.apiError.code === 'CLINIC_SETUP_INCOMPLETE') {
    const missing = error.apiError.details?.missing;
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
