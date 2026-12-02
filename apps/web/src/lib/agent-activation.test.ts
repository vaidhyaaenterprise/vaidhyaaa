import { describe, expect, it } from 'vitest';
import { ApiRequestError } from './api/client';
import { formatAgentActivationError } from './agent-activation';

describe('agent activation errors', () => {
  it('explains missing prerequisites and where the staff contact can be set', () => {
    expect(
      formatAgentActivationError(
        new ApiRequestError({
          code: 'CLINIC_SETUP_INCOMPLETE',
          message: 'Setup incomplete',
          details: {
            missing: ['fallback_phone', 'active_doctor', 'fallback_phone', 'unknown_key'],
          },
        }),
      ),
    ).toBe(
      'Before enabling the voice agent, configure a staff contact number in Settings → Agent settings, an active doctor.',
    );
  });
  it('handles a readiness error without a usable missing list', () => {
    expect(
      formatAgentActivationError(
        new ApiRequestError({
          code: 'CLINIC_SETUP_INCOMPLETE',
          message: 'Setup incomplete',
          details: { missing: 'invalid' },
        }),
      ),
    ).toBe('Complete your clinic setup before enabling the voice agent.');
  });
  it('preserves safe provider failures and handles an unknown error', () => {
    expect(formatAgentActivationError(new Error('Sarvam is not configured.'))).toBe(
      'Sarvam is not configured.',
    );
    expect(formatAgentActivationError(null)).toBe(
      'Failed to update the voice agent. Please try again.',
    );
  });
});
