import { setTimeout as delay } from 'node:timers/promises';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { type ApiEnv } from '@vaidya/config';
import {
  ADAPTER_TOKENS,
  AppError,
  type MessagingProvider,
  type MessagingSendInput,
} from '@vaidya/shared';
import { API_ENV } from '../../config/api-config.module';
import { ConfigurableMockMessagingProvider } from './mock-messaging.provider';
import { normalizeWhatsAppRecipient, renderWhatsAppMessage } from './whatsapp-message-templates';
export { normalizeWhatsAppRecipient } from './whatsapp-message-templates';

export type EvolutionFailureReason =
  | 'provider_disabled'
  | 'configuration_missing'
  | 'insecure_transport'
  | 'authentication_failed'
  | 'instance_unavailable'
  | 'rate_limited'
  | 'provider_unavailable'
  | 'request_rejected'
  | 'recipient_invalid'
  | 'timeout'
  | 'network_error'
  | 'invalid_response';
type FailureReason = EvolutionFailureReason;
class EvolutionFailure extends Error {
  constructor(
    readonly reason: FailureReason,
    readonly httpStatus?: number,
  ) {
    super(reason);
  }
}
const MESSAGES: Record<FailureReason, string> = {
  provider_disabled: 'WhatsApp messaging is not enabled.',
  configuration_missing: 'WhatsApp messaging is not configured correctly.',
  insecure_transport: 'The WhatsApp provider requires an HTTPS URL in this environment.',
  authentication_failed: 'WhatsApp provider authentication failed.',
  instance_unavailable: 'The WhatsApp instance is unavailable.',
  rate_limited: 'WhatsApp sending is temporarily limited.',
  provider_unavailable: 'The WhatsApp provider is temporarily unavailable.',
  request_rejected: 'The WhatsApp provider rejected the message.',
  recipient_invalid: 'The WhatsApp provider rejected the recipient phone number.',
  timeout: 'WhatsApp delivery could not be confirmed because the provider timed out.',
  network_error:
    'WhatsApp delivery could not be confirmed because the provider could not be reached.',
  invalid_response: 'The WhatsApp provider did not confirm message acceptance.',
};
const PHONE_VERIFICATION_RETRY_DELAY_MS = 200;
const PHONE_VERIFICATION_MAX_RETRY_DELAY_MS = 1000;
const PRE_SEND_CONNECTION_FAILURES = new Set([
  'ECONNREFUSED',
  'EAI_AGAIN',
  'UND_ERR_CONNECT_TIMEOUT',
]);
const PRE_ACCEPTANCE_FALLBACK_STATUSES = new Set([401, 403, 404, 429]);
type EvolutionSender = { endpoint: string; apiKey: string };

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function retryAfterMs(header: string | null): number | null {
  if (header === null) return PHONE_VERIFICATION_RETRY_DELAY_MS;
  const milliseconds = /^\d+$/.test(header)
    ? Number(header) * 1000
    : Math.max(0, Date.parse(header) - Date.now());
  return milliseconds <= PHONE_VERIFICATION_MAX_RETRY_DELAY_MS ? milliseconds : null;
}

function failedToConnect(error: unknown): boolean {
  const { code } = asRecord(asRecord(error).cause);
  return typeof code === 'string' && PRE_SEND_CONNECTION_FAILURES.has(code);
}

async function retryPhoneVerification(
  request: () => Promise<Response>,
  signal: AbortSignal,
  deadline: number,
): Promise<Response> {
  const canRetry = (wait: number) => !signal.aborted && performance.now() + wait < deadline;
  let response: Response;
  try {
    response = await request();
  } catch (error) {
    if (!failedToConnect(error) || !canRetry(PHONE_VERIFICATION_RETRY_DELAY_MS)) throw error;
    await delay(PHONE_VERIFICATION_RETRY_DELAY_MS, undefined, { signal });
    return request();
  }

  // Evolution has no idempotency key for sendText. Retry only when the first
  // request could not connect or was explicitly rate-limited before acceptance.
  if (response.status !== 429) return response;
  const wait = retryAfterMs(response.headers.get('retry-after'));
  if (wait === null || !canRetry(wait)) return response;
  await response.body?.cancel().catch(() => undefined);
  await delay(wait, undefined, { signal });
  return request();
}

async function fetchPhoneVerification(
  primary: () => Promise<Response>,
  fallback: (() => Promise<Response>) | undefined,
  signal: AbortSignal,
  deadline: number,
): Promise<Response> {
  let response: Response;
  try {
    response = await retryPhoneVerification(primary, signal, deadline);
  } catch (error) {
    if (!fallback || signal.aborted || !failedToConnect(error)) throw error;
    return fallback();
  }
  if (!fallback || signal.aborted || !PRE_ACCEPTANCE_FALLBACK_STATUSES.has(response.status))
    return response;

  await response.body?.cancel().catch(() => undefined);
  return fallback();
}

async function rejectedRecipient(response: Response, number: string): Promise<boolean> {
  const payload = asRecord(await response.json().catch(() => null));
  const message = asRecord(payload.response).message ?? payload.message;
  const errors = Array.isArray(message) ? message : [message];
  return errors.some((error: unknown) => {
    const item = asRecord(error);
    if (item.exists === false && item.number === number) return true;
    return (
      typeof error === 'string' &&
      /^(?:invalid (?:(?:phone|whatsapp) )?number|number (?:is )?not registered on whatsapp)\.?$/i.test(
        error.trim(),
      )
    );
  });
}

export class EvolutionDeliveryError extends AppError {
  readonly deliveryUncertain: boolean;
  constructor(
    readonly reason: EvolutionFailureReason,
    readonly httpStatus?: number,
  ) {
    const deliveryUncertain = [
      'timeout',
      'network_error',
      'invalid_response',
      'provider_unavailable',
    ].includes(reason);
    super('PROVIDER_FAILURE', MESSAGES[reason], {
      channel: 'whatsapp',
      provider: 'evolution',
      reason,
      deliveryUncertain,
      ...(httpStatus !== undefined ? { httpStatus } : {}),
    });
    this.deliveryUncertain = deliveryUncertain;
  }
}

function httpFailure(status: number): EvolutionFailure {
  const reason: FailureReason =
    status === 401 || status === 403
      ? 'authentication_failed'
      : status === 408
        ? 'timeout'
        : status === 404 || status === 409
          ? 'instance_unavailable'
          : status === 429
            ? 'rate_limited'
            : status >= 500
              ? 'provider_unavailable'
              : 'request_rejected';
  return new EvolutionFailure(reason, status >= 400 && status <= 599 ? status : undefined);
}

@Injectable()
export class EvolutionMessagingProvider implements MessagingProvider {
  private readonly logger = new Logger(EvolutionMessagingProvider.name);
  constructor(@Inject(API_ENV) private readonly env: ApiEnv) {}

  private sender(apiUrl?: string, apiKey?: string, instanceName?: string): EvolutionSender {
    if (!apiUrl?.trim() || !apiKey?.trim() || !instanceName?.trim())
      throw new EvolutionFailure('configuration_missing');
    try {
      const url = new URL(apiUrl);
      if (url.protocol === 'http:' && this.env.APP_ENV !== 'local') {
        throw new EvolutionFailure('insecure_transport');
      }
      const instance = instanceName.trim();
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        /[\r\n]/.test(apiKey) ||
        /\p{Cc}/u.test(instance) ||
        ['.', '..'].includes(instance)
      )
        throw new Error('Invalid configuration');
      const endpoint = `${url.href.replace(/\/+$/, '')}/message/sendText/${encodeURIComponent(instance)}`;
      return { endpoint, apiKey };
    } catch (error) {
      if (error instanceof EvolutionFailure) throw error;
      throw new EvolutionFailure('configuration_missing');
    }
  }

  private fallbackSender(primary: EvolutionSender): EvolutionSender | undefined {
    const {
      EVOLUTION_PHONE_VERIFICATION_FALLBACK_API_URL: url,
      EVOLUTION_PHONE_VERIFICATION_FALLBACK_API_KEY: key,
      EVOLUTION_PHONE_VERIFICATION_FALLBACK_INSTANCE: instance,
    } = this.env;
    if (!url || !key || !instance) return;
    try {
      const fallback = this.sender(url, key, instance);
      if (fallback.endpoint !== primary.endpoint) return fallback;
    } catch (error) {
      if (!(error instanceof EvolutionFailure)) throw error;
    }
  }

  async sendWhatsApp(input: MessagingSendInput): Promise<{ providerMessageId: string }> {
    const startedAt = performance.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (!this.env.EVOLUTION_ENABLED) throw new EvolutionFailure('provider_disabled');
      const primary = this.sender(
        this.env.EVOLUTION_API_URL,
        this.env.EVOLUTION_API_KEY,
        this.env.EVOLUTION_INSTANCE,
      );
      const number = normalizeWhatsAppRecipient(
        input.recipient,
        this.env.WHATSAPP_DEFAULT_COUNTRY_CODE,
      );
      const text = renderWhatsAppMessage(input.templateKey, input.payload);
      const controller = new AbortController();
      const configuredTimeout = this.env.EVOLUTION_TIMEOUT_MS;
      const timeoutMs =
        Number.isFinite(configuredTimeout) && configuredTimeout > 0
          ? Math.min(configuredTimeout, 30000)
          : 10000;
      const deadline = performance.now() + timeoutMs;
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new EvolutionFailure('timeout'));
        }, timeoutMs);
      });
      const send = async () => {
        const request = ({ endpoint, apiKey }: EvolutionSender) =>
          fetch(endpoint, {
            method: 'POST',
            redirect: 'error',
            headers: {
              accept: 'application/json',
              'content-type': 'application/json',
              apikey: apiKey,
            },
            body: JSON.stringify({ number, text }),
            signal: controller.signal,
          });
        const phoneVerification =
          input.templateKey === 'whatsapp.otp' && input.payload.purpose === 'phone verification';
        const fallback = phoneVerification ? this.fallbackSender(primary) : undefined;
        const response = await (phoneVerification
          ? fetchPhoneVerification(
              () => request(primary),
              fallback && (() => request(fallback)),
              controller.signal,
              deadline,
            )
          : request(primary));
        if (!response.ok) {
          if (phoneVerification && (response.status === 400 || response.status === 422)) {
            if (await rejectedRecipient(response, number))
              throw new EvolutionFailure('recipient_invalid', response.status);
          } else {
            await response.body?.cancel().catch(() => undefined);
          }
          throw httpFailure(response.status);
        }
        const payload: unknown = await response.json().catch(() => null);
        const record = asRecord(payload);
        const id = asRecord(record.key).id;
        if (
          typeof id !== 'string' ||
          !id.trim() ||
          id.length > 500 ||
          /[\r\n]/.test(id) ||
          record.status === 'ERROR' ||
          record.status === 'FAILED'
        )
          throw new EvolutionFailure('invalid_response');
        return { providerMessageId: id };
      };
      const result = await Promise.race([send(), timeout]);
      this.logger.log(
        JSON.stringify({
          event: 'provider_request_completed',
          provider: 'evolution',
          operation: 'send_whatsapp',
          execution_time: Math.max(0, performance.now() - startedAt),
        }),
      );
      return result;
    } catch (error) {
      if (error instanceof AppError && error.code === 'VALIDATION_ERROR') throw error;
      const failure =
        error instanceof EvolutionFailure ? error : new EvolutionFailure('network_error');
      this.logger.error({
        provider: 'evolution',
        reason: failure.reason,
        ...(failure.httpStatus !== undefined ? { httpStatus: failure.httpStatus } : {}),
      });
      throw new EvolutionDeliveryError(failure.reason, failure.httpStatus);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async sendSms(_input: MessagingSendInput): Promise<{ providerMessageId: string }> {
    throw new AppError('PROVIDER_FAILURE', 'SMS messaging is not configured.');
  }
}

export function createMessagingProvider() {
  return {
    provide: ADAPTER_TOKENS.MessagingProvider,
    inject: [API_ENV, EvolutionMessagingProvider, ConfigurableMockMessagingProvider],
    useFactory: (
      env: ApiEnv,
      evolution: EvolutionMessagingProvider,
      mock: ConfigurableMockMessagingProvider,
    ): MessagingProvider => {
      const configured = Boolean(
        env.EVOLUTION_API_URL || env.EVOLUTION_API_KEY || env.EVOLUTION_INSTANCE,
      );
      return !env.EVOLUTION_ENABLED &&
        !configured &&
        env.NODE_ENV === 'test' &&
        env.APP_ENV === 'local'
        ? mock
        : evolution;
    },
  };
}
