import { describe, expect, it } from 'vitest';
import {
  getSafeSarvamDeploymentError,
  SARVAM_DEPLOYMENT_FAILURE_REASONS,
} from './sarvam-deployment-error';

describe('safe Sarvam deployment errors', () => {
  it.each(SARVAM_DEPLOYMENT_FAILURE_REASONS)('returns fixed public copy for %s', (reason) => {
    const result = getSafeSarvamDeploymentError({
      provider: 'sarvam_deployment',
      reason,
      outcomeUncertain: false,
      retryable: false,
    });
    expect(result?.message).toBeTruthy();
    expect(result?.details.reason).toBe(reason);
    expect(result?.details.provider).toBe('sarvam_deployment');
  });

  it('strips the provider response, credentials, identifiers and raw error content', () => {
    const result = getSafeSarvamDeploymentError({
      provider: 'sarvam_deployment',
      reason: 'authentication_failed',
      outcomeUncertain: false,
      retryable: false,
      message: 'PRIVATE_MESSAGE',
      api_key: 'PRIVATE_KEY',
      created_by: 'api-key:PRIVATE_KEY',
      org_id: 'PRIVATE_ORG',
      deployment_id: 'PRIVATE_DEPLOYMENT',
      phone: 'PRIVATE_PHONE',
      response: { updated_by: 'api-key:PRIVATE_KEY' },
    });
    expect(result).toEqual({
      message: 'The voice agent service could not authenticate. Please contact support.',
      details: {
        provider: 'sarvam_deployment',
        reason: 'authentication_failed',
        outcomeUncertain: false,
        retryable: false,
      },
    });
    expect(JSON.stringify(result)).not.toContain('PRIVATE_');
  });

  it.each([
    'timeout',
    'network_error',
    'provider_unavailable',
    'invalid_response',
    'response_mismatch',
    'persistence_failed',
    'outcome_uncertain',
  ])('never treats an ambiguous %s outcome as safely retryable', (reason) => {
    const result = getSafeSarvamDeploymentError({
      provider: 'sarvam_deployment',
      reason,
      outcomeUncertain: false,
      retryable: true,
    });
    expect(result?.details).toMatchObject({ outcomeUncertain: true, retryable: false });
    expect(result?.message).toMatch(/status before retrying/);
  });
  it('preserves the server uncertainty flag for an otherwise definite reason', () => {
    const result = getSafeSarvamDeploymentError({
      provider: 'sarvam_deployment',
      reason: 'request_rejected',
      outcomeUncertain: true,
      retryable: true,
    });
    expect(result?.details).toMatchObject({ outcomeUncertain: true, retryable: false });
    expect(result?.message).toBe(
      'The voice agent change could not be confirmed. Please check its status before retrying.',
    );
  });
  it('retains only a definite explicitly retryable rate limit', () => {
    expect(
      getSafeSarvamDeploymentError({
        provider: 'sarvam_deployment',
        reason: 'rate_limited',
        outcomeUncertain: false,
        retryable: true,
      })?.details.retryable,
    ).toBe(true);
    expect(
      getSafeSarvamDeploymentError({
        provider: 'sarvam_deployment',
        reason: 'authentication_failed',
        outcomeUncertain: false,
        retryable: true,
      })?.details.retryable,
    ).toBe(false);
  });

  it.each([
    null,
    undefined,
    [],
    '',
    {},
    { provider: 'sarvam', reason: 'timeout', outcomeUncertain: true },
    { provider: 'sarvam_deployment', reason: 'PRIVATE_REASON', outcomeUncertain: true },
    { provider: 'sarvam_deployment', reason: '__proto__', outcomeUncertain: true },
    { provider: 'sarvam_deployment', reason: 'timeout' },
    { provider: 'sarvam_deployment', reason: 'timeout', outcomeUncertain: 'true' },
    {
      provider: 'sarvam_deployment',
      reason: 'timeout',
      outcomeUncertain: true,
      retryable: 'false',
    },
  ])('fails closed for unrelated or invalid details: %j', (details) => {
    expect(getSafeSarvamDeploymentError(details)).toBeNull();
  });
});
