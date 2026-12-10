import { z } from 'zod';

export const SARVAM_DEPLOYMENT_FAILURE_REASONS = [
  'configuration_missing',
  'configuration_invalid',
  'invalid_input',
  'authentication_failed',
  'access_denied',
  'not_found',
  'conflict',
  'rate_limited',
  'request_rejected',
  'provider_unavailable',
  'timeout',
  'network_error',
  'invalid_response',
  'response_mismatch',
  'persistence_failed',
  'outcome_uncertain',
] as const;

export type SarvamDeploymentPublicFailureReason =
  (typeof SARVAM_DEPLOYMENT_FAILURE_REASONS)[number];
export type SafeSarvamDeploymentErrorDetails = {
  provider: 'sarvam_deployment';
  reason: SarvamDeploymentPublicFailureReason;
  outcomeUncertain: boolean;
  retryable: boolean;
};

const safeDetailsSchema = z.object({
  provider: z.literal('sarvam_deployment'),
  reason: z.enum(SARVAM_DEPLOYMENT_FAILURE_REASONS),
  outcomeUncertain: z.boolean(),
  retryable: z.boolean().optional(),
});

const UNCERTAIN_MESSAGE =
  'The voice agent change could not be confirmed. Please check its status before retrying.';
const UNCERTAIN_REASONS = new Set<SarvamDeploymentPublicFailureReason>([
  'provider_unavailable',
  'timeout',
  'network_error',
  'invalid_response',
  'response_mismatch',
  'persistence_failed',
  'outcome_uncertain',
]);
const SAFE_MESSAGES: Record<SarvamDeploymentPublicFailureReason, string> = {
  configuration_missing: 'Voice agent deployment is not configured. Please contact support.',
  configuration_invalid: 'Voice agent deployment configuration is invalid. Please contact support.',
  invalid_input: 'The voice agent deployment details are invalid. Please review the clinic setup.',
  authentication_failed: 'The voice agent service could not authenticate. Please contact support.',
  access_denied: 'The voice agent service denied access. Please contact support.',
  not_found: 'The linked voice agent deployment could not be found. Please contact support.',
  conflict:
    'The voice agent request conflicts with its current deployment state. Please check its status.',
  rate_limited: 'Voice agent updates are temporarily limited. Please try again later.',
  request_rejected: 'The voice agent service rejected this change. Please contact support.',
  provider_unavailable:
    'The voice agent service is temporarily unavailable. Please check the agent status before retrying.',
  timeout: UNCERTAIN_MESSAGE,
  network_error: UNCERTAIN_MESSAGE,
  invalid_response: UNCERTAIN_MESSAGE,
  response_mismatch: UNCERTAIN_MESSAGE,
  persistence_failed:
    'The voice agent change could not be fully saved. Please check its status before retrying.',
  outcome_uncertain: UNCERTAIN_MESSAGE,
};

/** Only fixed deployment error tags are public; upstream payloads can contain API keys. */
export function getSafeSarvamDeploymentError(details: unknown): {
  message: string;
  details: SafeSarvamDeploymentErrorDetails;
} | null {
  const parsed = safeDetailsSchema.safeParse(details);
  if (!parsed.success) return null;
  const { reason } = parsed.data;
  const outcomeUncertain = parsed.data.outcomeUncertain || UNCERTAIN_REASONS.has(reason);
  return {
    message:
      outcomeUncertain && !UNCERTAIN_REASONS.has(reason)
        ? UNCERTAIN_MESSAGE
        : SAFE_MESSAGES[reason],
    details: {
      provider: 'sarvam_deployment',
      reason,
      outcomeUncertain,
      retryable: !outcomeUncertain && reason === 'rate_limited' && parsed.data.retryable === true,
    },
  };
}
