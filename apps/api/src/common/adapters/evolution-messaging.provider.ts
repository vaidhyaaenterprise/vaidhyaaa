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
  timeout: 'WhatsApp delivery could not be confirmed because the provider timed out.',
  network_error:
    'WhatsApp delivery could not be confirmed because the provider could not be reached.',
  invalid_response: 'The WhatsApp provider did not confirm message acceptance.',
};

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

  private endpoint(): string {
    if (
      !this.env.EVOLUTION_API_URL?.trim() ||
      !this.env.EVOLUTION_API_KEY?.trim() ||
      !this.env.EVOLUTION_INSTANCE?.trim()
    )
      throw new EvolutionFailure('configuration_missing');
    try {
      const url = new URL(this.env.EVOLUTION_API_URL);
      if (url.protocol === 'http:' && this.env.APP_ENV !== 'local') {
        throw new EvolutionFailure('insecure_transport');
      }
      const instance = this.env.EVOLUTION_INSTANCE.trim();
      if (
        !['http:', 'https:'].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        /[\r\n]/.test(this.env.EVOLUTION_API_KEY) ||
        /\p{Cc}/u.test(instance) ||
        ['.', '..'].includes(instance)
      )
        throw new Error('Invalid configuration');
      return `${url.href.replace(/\/+$/, '')}/message/sendText/${encodeURIComponent(instance)}`;
    } catch (error) {
      if (error instanceof EvolutionFailure) throw error;
      throw new EvolutionFailure('configuration_missing');
    }
  }

  async sendWhatsApp(input: MessagingSendInput): Promise<{ providerMessageId: string }> {
    const startedAt = performance.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (!this.env.EVOLUTION_ENABLED) throw new EvolutionFailure('provider_disabled');
      const endpoint = this.endpoint();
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
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new EvolutionFailure('timeout'));
        }, timeoutMs);
      });
      const send = async () => {
        const response = await fetch(endpoint, {
          method: 'POST',
          redirect: 'error',
          headers: {
            accept: 'application/json',
            'content-type': 'application/json',
            apikey: this.env.EVOLUTION_API_KEY!,
          },
          body: JSON.stringify({ number, text }),
          signal: controller.signal,
        });
        if (!response.ok) {
          await response.body?.cancel().catch(() => undefined);
          throw httpFailure(response.status);
        }
        const payload: unknown = await response.json().catch(() => null);
        const record =
          payload && typeof payload === 'object' && !Array.isArray(payload)
            ? (payload as Record<string, unknown>)
            : {};
        const key =
          record.key && typeof record.key === 'object'
            ? (record.key as Record<string, unknown>)
            : {};
        const id = key.id;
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
