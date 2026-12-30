import { Inject, Injectable } from '@nestjs/common';
import { type ApiEnv } from '@vaidya/config';
import { AppError } from '@vaidya/shared';
import { z } from 'zod';
import { API_ENV } from '../../config/api-config.module';
import { getApiLogger } from '../logger/logger.service';

export type SarvamDeploymentFailureReason =
  | 'configuration_missing'
  | 'configuration_invalid'
  | 'invalid_input'
  | 'authentication_failed'
  | 'access_denied'
  | 'not_found'
  | 'conflict'
  | 'rate_limited'
  | 'request_rejected'
  | 'provider_unavailable'
  | 'timeout'
  | 'network_error'
  | 'invalid_response'
  | 'response_mismatch';
const MESSAGES: Record<SarvamDeploymentFailureReason, string> = {
  configuration_missing: 'Voice deployment is not configured.',
  configuration_invalid: 'Voice deployment configuration is invalid.',
  invalid_input: 'Voice deployment details are invalid.',
  authentication_failed: 'Voice deployment provider authentication failed.',
  access_denied: 'Voice deployment provider access was denied.',
  not_found: 'The voice deployment resource was not found.',
  conflict: 'The voice deployment request conflicts with the provider state.',
  rate_limited: 'Voice deployment requests are temporarily limited.',
  request_rejected: 'The voice deployment provider rejected the request.',
  provider_unavailable: 'The voice deployment provider is temporarily unavailable.',
  timeout: 'The voice deployment change could not be confirmed before timeout.',
  network_error: 'The voice deployment change could not be confirmed.',
  invalid_response: 'The provider did not confirm the voice deployment change.',
  response_mismatch: 'The provider response did not match the requested voice deployment change.',
};
export class SarvamDeploymentError extends AppError {
  constructor(
    readonly reason: SarvamDeploymentFailureReason,
    readonly outcomeUncertain = false,
    readonly retryable = false,
  ) {
    super('PROVIDER_FAILURE', MESSAGES[reason], {
      provider: 'sarvam_deployment',
      reason,
      outcomeUncertain,
      retryable,
    });
  }
}
export type SarvamDeploymentConfiguration = {
  orgId: string;
  workspaceId: string;
  appId: string;
  appVersion: number;
  connectionId: string;
};
export const SARVAM_DEPLOYMENT_TIMEOUT_MS = 10_000;
export const DEFAULT_SARVAM_CONNECTION_ID = '5bc23980-75-29d4b79e-28de';
const BASE_URL = 'https://apps.sarvam.ai/api/app-authoring/v1';
const ANALYTICS_URL = 'https://apps.sarvam.ai/api/analytics/v1';
const ANALYTICS_CACHE_MS = 60_000;
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const interactionUsagePageSchema = z.object({
  items: z.array(
    z.object({
      interaction_id: z.string().min(1),
      deployment_id: z.string(),
      duration_in_seconds: z.number().finite().nonnegative().nullish(),
    }),
  ),
  next_page_uri: z.string(),
});

function identifier(
  value: unknown,
  reason: 'configuration_missing' | 'configuration_invalid' | 'invalid_input' | 'invalid_response',
): string {
  if (typeof value !== 'string' || !value.trim())
    throw new SarvamDeploymentError(reason, reason === 'invalid_response');
  const result = value.trim();
  if (result.length > 256 || /[\p{Cc}\s]/u.test(result) || result === '.' || result === '..')
    throw new SarvamDeploymentError(
      reason === 'configuration_missing' ? 'configuration_invalid' : reason,
      reason === 'invalid_response',
    );
  return result;
}

function clinicPhone(raw: string): string {
  if (typeof raw !== 'string' || raw.length > 64 || !/^\+?[\d\s().-]+$/.test(raw.trim()))
    throw new SarvamDeploymentError('invalid_input');
  let digits = raw.trim().replace(/[\s().-]/g, '');
  const international = digits.startsWith('+') || digits.startsWith('00');
  digits = digits.replace(/^\+|^00/, '');
  if (!international && digits.length !== 10 && !(digits.length === 12 && digits.startsWith('91')))
    throw new SarvamDeploymentError('invalid_input');
  if (!international && digits.length === 10) digits = `91${digits}`;
  if (
    !/^[1-9]\d{7,14}$/.test(digits) ||
    (digits.startsWith('91') && !/^91[1-9]\d{9}$/.test(digits))
  )
    throw new SarvamDeploymentError('invalid_input');
  return `+${digits}`;
}

function responseFailure(status: number): SarvamDeploymentError {
  if (status === 401) return new SarvamDeploymentError('authentication_failed');
  if (status === 403) return new SarvamDeploymentError('access_denied');
  if (status === 404) return new SarvamDeploymentError('not_found');
  if (status === 409) return new SarvamDeploymentError('conflict');
  if (status === 408) return new SarvamDeploymentError('timeout', true);
  if (status === 429) return new SarvamDeploymentError('rate_limited', false, true);
  if (status >= 500) return new SarvamDeploymentError('provider_unavailable', true);
  return new SarvamDeploymentError('request_rejected');
}

@Injectable()
export class SarvamDeploymentProvider {
  private readonly usageCache = new Map<string, { expiresAt: number; result: Promise<number> }>();
  private analyticsRetryAt = 0;

  constructor(@Inject(API_ENV) private readonly env: ApiEnv) {}

  getScope(): { orgId: string; workspaceId: string } {
    const { orgId, workspaceId } = this.authoringConfiguration();
    return { orgId, workspaceId };
  }

  getConfiguration(): SarvamDeploymentConfiguration {
    const { orgId, workspaceId } = this.getScope();
    const appId = identifier(this.env.sarvam_app_id, 'configuration_missing');
    const rawVersion = this.env.sarvam_app_version;
    if (typeof rawVersion !== 'string' || !/^[1-9]\d*$/.test(rawVersion.trim()))
      throw new SarvamDeploymentError(
        rawVersion ? 'configuration_invalid' : 'configuration_missing',
      );
    const appVersion = Number(rawVersion.trim());
    if (!Number.isSafeInteger(appVersion)) throw new SarvamDeploymentError('configuration_invalid');
    return {
      orgId,
      workspaceId,
      appId,
      appVersion,
      connectionId: this.env.sarvam_connection_id
        ? identifier(this.env.sarvam_connection_id, 'configuration_invalid')
        : DEFAULT_SARVAM_CONNECTION_ID,
    };
  }

  async getInteractionDurationSeconds(input: {
    orgId: string;
    workspaceId: string;
    deploymentId: string;
    start: Date;
    end: Date;
  }): Promise<number> {
    const { orgId, workspaceId, apiKey } = this.authoringConfiguration();
    const appId = identifier(this.env.sarvam_app_id, 'configuration_missing');
    const deploymentId = identifier(input.deploymentId, 'invalid_input');
    if (input.orgId !== orgId || input.workspaceId !== workspaceId) {
      throw new AppError(
        'PROVIDER_FAILURE',
        'The clinic is linked to a different Sarvam workspace.',
      );
    }

    const path = [orgId, workspaceId, appId].map(encodeURIComponent).join('/');
    const url = new URL(`${ANALYTICS_URL}/${path}/interactions`);
    url.searchParams.set('start_datetime', input.start.toISOString());
    url.searchParams.set('end_datetime', input.end.toISOString());
    url.searchParams.set(
      'filter_conditions',
      JSON.stringify([{ field: 'deployment_id', operator: 'equals', value: deploymentId }]),
    );
    url.searchParams.set('limit', '1000');

    const key = url.href;
    const now = Date.now();
    const cached = this.usageCache.get(key);
    if (cached && cached.expiresAt > now) return cached.result;
    if (this.analyticsRetryAt > now) {
      throw new AppError('PROVIDER_FAILURE', 'Call usage is temporarily unavailable.');
    }

    for (const [cachedKey, entry] of this.usageCache) {
      if (entry.expiresAt <= now) this.usageCache.delete(cachedKey);
    }
    const result = this.sumInteractionPages(url, apiKey, deploymentId);
    this.usageCache.set(key, { expiresAt: now + ANALYTICS_CACHE_MS, result });
    return result;
  }

  private async sumInteractionPages(
    url: URL,
    apiKey: string,
    deploymentId: string,
  ): Promise<number> {
    const signal = AbortSignal.timeout(SARVAM_DEPLOYMENT_TIMEOUT_MS);
    const seen = new Set<string>();
    let seconds = 0;
    let offset = 0;

    try {
      for (;;) {
        const response = await fetch(url.href, {
          redirect: 'error',
          signal,
          headers: { Accept: 'application/json', 'X-API-Key': apiKey },
        });
        if (!response.ok) {
          void response.body?.cancel().catch(() => undefined);
          if (response.status === 429) {
            const retryAfter = Number(response.headers.get('Retry-After'));
            const delay =
              Number.isSafeInteger(retryAfter) && retryAfter > 0
                ? retryAfter * 1000
                : ANALYTICS_CACHE_MS;
            this.analyticsRetryAt = Math.max(this.analyticsRetryAt, Date.now() + delay);
          }
          throw new Error('Analytics request failed');
        }

        const page = interactionUsagePageSchema.parse(await response.json());
        for (const item of page.items) {
          if (item.deployment_id !== deploymentId) throw new Error('Deployment mismatch');
          if (seen.has(item.interaction_id)) continue;
          seen.add(item.interaction_id);
          seconds += item.duration_in_seconds ?? 0;
        }
        if (!page.next_page_uri) return seconds;

        // Reuse only the next offset so pagination cannot change the requested clinic or date range.
        const next = Number(new URLSearchParams(page.next_page_uri).get('offset'));
        if (!page.next_page_uri.startsWith('?') || !Number.isSafeInteger(next) || next <= offset) {
          throw new Error('Invalid analytics pagination');
        }
        offset = next;
        url.searchParams.set('offset', String(offset));
      }
    } catch {
      throw new AppError('PROVIDER_FAILURE', 'Call usage is temporarily unavailable.');
    }
  }

  private authoringConfiguration() {
    const orgId = identifier(this.env.sarvam_org_id, 'configuration_missing');
    const workspaceId = identifier(this.env.sarvam_workspace_id, 'configuration_missing');
    const apiKey = this.env.sarvam_api_key;
    if (!apiKey?.trim()) throw new SarvamDeploymentError('configuration_missing');
    if (apiKey.length > 4096 || /\p{Cc}/u.test(apiKey))
      throw new SarvamDeploymentError('configuration_invalid');
    return { orgId, workspaceId, apiKey };
  }

  async create(input: {
    clinicName: string;
    clinicPhone: string;
    timezone?: string;
  }): Promise<{ deploymentId: string; status: 'active' }> {
    const configuration = this.getConfiguration();
    const phone = clinicPhone(input.clinicPhone);
    if (
      typeof input.clinicName !== 'string' ||
      !input.clinicName.trim() ||
      input.clinicName.length > 500
    )
      throw new SarvamDeploymentError('invalid_input');
    const suffix = `_${phone.slice(1)}`;
    const prefix =
      input.clinicName
        .normalize('NFKC')
        .replace(/[^\w -]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim() || 'Clinic';
    const name = `${prefix.slice(0, 50 - suffix.length).trim()}${suffix}`;
    if (input.timezone !== undefined && typeof input.timezone !== 'string')
      throw new SarvamDeploymentError('invalid_input');
    const timezone = input.timezone === undefined ? 'Asia/Kolkata' : input.timezone.trim();
    try {
      if (!timezone || timezone.length > 100) throw new Error('Invalid timezone');
      new Intl.DateTimeFormat('en', { timeZone: timezone }).format();
    } catch {
      throw new SarvamDeploymentError('invalid_input');
    }
    const webhookId = this.env.SARVAM_WEBHOOK_ID;
    const response = await this.request('POST', '', {
      name,
      description: 'Inbound support line',
      app_id: configuration.appId,
      app_version: configuration.appVersion,
      connection_configs: [{ connection_id: configuration.connectionId, phone_numbers: [phone] }],
      inbound_config: {
        start_time: '00:00:00',
        end_time: '23:59:59',
        allowed_days: [...DAYS],
        timezone,
      },
      ...(webhookId
        ? { webhook_config: { webhook_id: identifier(webhookId, 'configuration_invalid') } }
        : {}),
    });
    const deploymentId = identifier(response.deployment_id, 'invalid_response');
    if (
      response.status !== 'active' ||
      response.app_id !== configuration.appId ||
      response.app_version !== configuration.appVersion
    )
      throw new SarvamDeploymentError('response_mismatch', true);
    if (
      !Array.isArray(response.connection_configs) ||
      !response.connection_configs.some((item: unknown) => {
        if (!item || typeof item !== 'object') return false;
        const connection = item as Record<string, unknown>;
        return (
          connection.connection_id === configuration.connectionId &&
          Array.isArray(connection.phone_numbers) &&
          connection.phone_numbers.includes(phone)
        );
      })
    )
      throw new SarvamDeploymentError('response_mismatch', true);
    return { deploymentId, status: 'active' };
  }

  async setStatus(
    deploymentId: string,
    action: 'pause' | 'resume',
  ): Promise<{ deploymentId: string; status: 'active' | 'paused' }> {
    const id = identifier(deploymentId, 'invalid_input');
    if (action !== 'pause' && action !== 'resume') throw new SarvamDeploymentError('invalid_input');
    const response = await this.request('PUT', `/${encodeURIComponent(id)}/status`, { action });
    const responseId = identifier(response.deployment_id, 'invalid_response');
    const expectedStatus = action === 'pause' ? 'paused' : 'active';
    if (responseId !== id || response.status !== expectedStatus)
      throw new SarvamDeploymentError('response_mismatch', true);
    return { deploymentId: id, status: expectedStatus };
  }

  private async request(
    method: 'POST' | 'PUT',
    suffix: string,
    body: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const startedAt = performance.now();
    const action = method === 'POST' ? 'create' : body.action === 'pause' ? 'pause' : 'resume';
    let statusCode: number | undefined;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const { orgId, workspaceId, apiKey } = this.authoringConfiguration();
      const url = `${BASE_URL}/orgs/${encodeURIComponent(orgId)}/workspaces/${encodeURIComponent(workspaceId)}/deployments${suffix}`;
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new SarvamDeploymentError('timeout', true));
        }, SARVAM_DEPLOYMENT_TIMEOUT_MS);
      });
      const send = async () => {
        const response = await fetch(url, {
          method,
          redirect: 'error',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'X-API-Key': apiKey,
          },
          body: JSON.stringify(body),
        });
        statusCode = response.status;
        if (!response.ok) {
          void response.body?.cancel().catch(() => undefined);
          throw responseFailure(response.status);
        }
        const payload: unknown = await response.json().catch(() => null);
        if (!payload || typeof payload !== 'object' || Array.isArray(payload))
          throw new SarvamDeploymentError('invalid_response', true);
        return payload as Record<string, unknown>;
      };
      const result = await Promise.race([send(), timeout]);
      getApiLogger().info('Voice deployment provider request completed', {
        event: 'provider_request_completed',
        provider: 'sarvam_deployment',
        action,
        method,
        status_code: statusCode,
        execution_time: Math.max(0, performance.now() - startedAt),
      });
      return result;
    } catch (error) {
      const failure =
        error instanceof SarvamDeploymentError
          ? error
          : new SarvamDeploymentError('network_error', true);
      getApiLogger().warn('Voice deployment provider request failed', {
        event: 'provider_request_failed',
        provider: 'sarvam_deployment',
        action,
        method,
        status_code: statusCode,
        reason: failure.reason,
        execution_time: Math.max(0, performance.now() - startedAt),
      });
      throw failure;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
