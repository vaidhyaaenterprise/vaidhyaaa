import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseApiEnv } from '@vaidya/config';
import { ADAPTER_TOKENS } from '@vaidya/shared';
import {
  EvolutionDeliveryError,
  EvolutionMessagingProvider,
  createMessagingProvider,
} from '../src/common/adapters/evolution-messaging.provider';
import { MessagingNotificationProviderAdapter } from '../src/common/adapters/messaging-notification.adapter';
import { ConfigurableMockMessagingProvider } from '../src/common/adapters/mock-messaging.provider';
import { AdaptersModule } from '../src/common/adapters/adapters.module';

function environment(overrides: Record<string, string | undefined> = {}) {
  return parseApiEnv({
    NODE_ENV: 'test',
    APP_ENV: 'local',
    DATABASE_URL: 'postgresql://postgres:postgres@localhost:5433/test',
    JWT_SECRET: 'test-secret',
    EVOLUTION_ENABLED: 'true',
    EVOLUTION_API_URL: 'https://evolution.example.test/base/',
    EVOLUTION_API_KEY: 'test-evolution-key',
    EVOLUTION_INSTANCE: 'clinic / west',
    EVOLUTION_TIMEOUT_MS: '50',
    ...overrides,
  });
}
const otp = { recipient: '9876543210', templateKey: 'whatsapp.otp', payload: { otp: '123456' } };
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  ConfigurableMockMessagingProvider.reset();
  fetchMock = vi.fn().mockImplementation(
    async () =>
      new Response(JSON.stringify({ key: { id: 'MESSAGE_ID' }, status: 'PENDING' }), {
        status: 201,
      }),
  );
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Evolution WhatsApp provider', () => {
  it('keeps hosted API keys and messages off plain HTTP', async () => {
    const provider = new EvolutionMessagingProvider({
      ...environment({ EVOLUTION_API_URL: 'http://evolution.example.test/' }),
      APP_ENV: 'production',
    });
    await expect(provider.sendWhatsApp(otp)).rejects.toMatchObject({
      reason: 'insecure_transport',
      deliveryUncertain: false,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('posts only the documented 2.3.8 number/text body and apikey header to the encoded instance', async () => {
    const provider = new EvolutionMessagingProvider(environment());
    await expect(provider.sendWhatsApp(otp)).resolves.toEqual({ providerMessageId: 'MESSAGE_ID' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://evolution.example.test/base/message/sendText/clinic%20%2F%20west',
      {
        method: 'POST',
        redirect: 'error',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          apikey: 'test-evolution-key',
        },
        body: JSON.stringify({
          number: '919876543210',
          text: 'Your Vaidhyaa verification code is 123456. Do not share this code with anyone.',
        }),
        signal: expect.any(AbortSignal),
      },
    );
    expect(Logger.prototype.error).not.toHaveBeenCalled();
    expect(JSON.parse(vi.mocked(Logger.prototype.log).mock.calls[0]![0] as string)).toEqual({
      event: 'provider_request_completed',
      provider: 'evolution',
      operation: 'send_whatsapp',
      execution_time: expect.any(Number),
    });
    expect(JSON.stringify(vi.mocked(Logger.prototype.log).mock.calls)).not.toMatch(
      /9876543210|123456|test-evolution-key|MESSAGE_ID/,
    );
  });

  it('rejects a configured disabled provider without fake success or HTTP calls', async () => {
    await expect(
      new EvolutionMessagingProvider(environment({ EVOLUTION_ENABLED: 'false' })).sendWhatsApp(otp),
    ).rejects.toMatchObject({
      code: 'PROVIDER_FAILURE',
      reason: 'provider_disabled',
      deliveryUncertain: false,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fails closed if enabled provider credentials are unavailable at runtime', async () => {
    await expect(
      new EvolutionMessagingProvider({
        ...environment(),
        EVOLUTION_API_KEY: undefined,
      }).sendWhatsApp(otp),
    ).rejects.toMatchObject({
      code: 'PROVIDER_FAILURE',
      reason: 'configuration_missing',
      deliveryUncertain: false,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [400, 'request_rejected', false],
    [401, 'authentication_failed', false],
    [403, 'authentication_failed', false],
    [404, 'instance_unavailable', false],
    [408, 'timeout', true],
    [409, 'instance_unavailable', false],
    [429, 'rate_limited', false],
    [500, 'provider_unavailable', true],
    [503, 'provider_unavailable', true],
  ])(
    'classifies HTTP %s without copying its response body',
    async (httpStatus, reason, deliveryUncertain) => {
      fetchMock.mockResolvedValue(
        new Response(
          JSON.stringify({
            response: {
              message: 'Private provider payload test-evolution-key 123456 919876543210',
            },
          }),
          { status: httpStatus as number },
        ),
      );
      await expect(
        new EvolutionMessagingProvider(environment()).sendWhatsApp(otp),
      ).rejects.toMatchObject({ code: 'PROVIDER_FAILURE', reason, httpStatus, deliveryUncertain });
      expect(Logger.prototype.error).toHaveBeenCalledWith({
        provider: 'evolution',
        reason,
        httpStatus,
      });
      expect(JSON.stringify(vi.mocked(Logger.prototype.error).mock.calls)).not.toMatch(
        /Private|test-evolution-key|123456|919876543210/,
      );
    },
  );

  it('exports typed uncertain delivery errors for outbox retry decisions', async () => {
    fetchMock.mockRejectedValue(new Error('Private network error test-evolution-key 123456'));
    const error = await new EvolutionMessagingProvider(environment())
      .sendWhatsApp(otp)
      .catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(EvolutionDeliveryError);
    expect(error).toMatchObject({ reason: 'network_error', deliveryUncertain: true });
    expect(JSON.stringify(error)).not.toMatch(/Private|test-evolution-key|123456/);
  });

  it('aborts a stalled request within the configured timeout and marks acceptance uncertain', async () => {
    fetchMock.mockReturnValue(new Promise(() => undefined));
    await expect(
      new EvolutionMessagingProvider(environment({ EVOLUTION_TIMEOUT_MS: '5' })).sendWhatsApp(otp),
    ).rejects.toMatchObject({ reason: 'timeout', deliveryUncertain: true });
    const request = fetchMock.mock.calls[0]![1] as RequestInit;
    expect(request.signal?.aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    null,
    {},
    { key: {} },
    { key: { id: '' } },
    { key: { id: 123 } },
    { id: 'wrong-top-level-id' },
    { key: { id: 'id' }, status: 'FAILED' },
  ])('rejects ambiguous success without a usable provider key ID: %j', async (payload) => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify(payload), { status: 201 }));
    await expect(
      new EvolutionMessagingProvider(environment()).sendWhatsApp(otp),
    ).rejects.toMatchObject({ reason: 'invalid_response', deliveryUncertain: true });
  });

  it('rejects invalid recipients and unsupported message types before sending', async () => {
    const provider = new EvolutionMessagingProvider(environment());
    await expect(
      provider.sendWhatsApp({ ...otp, recipient: '120363012345678@g.us' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    await expect(
      provider.sendWhatsApp({ ...otp, templateKey: 'whatsapp.marketing' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('messaging dependency selection and notification routing', () => {
  it('binds the generic notification adapter to the selected real messaging provider', async () => {
    const env = environment();
    const real = new EvolutionMessagingProvider(env);
    const mock = new ConfigurableMockMessagingProvider();
    const selected = createMessagingProvider().useFactory(env, real, mock);
    expect(selected).toBe(real);
    const notifications = new MessagingNotificationProviderAdapter(selected);
    await expect(notifications.send({ ...otp, channel: 'whatsapp' })).resolves.toEqual({
      providerMessageId: 'MESSAGE_ID',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(ConfigurableMockMessagingProvider.sendAttempts).toBe(0);
    const bindings = Reflect.getMetadata('providers', AdaptersModule) as Array<{
      provide?: unknown;
      useExisting?: unknown;
      inject?: unknown[];
    }>;
    expect(
      bindings.find((binding) => binding.provide === ADAPTER_TOKENS.MessagingProvider)?.inject,
    ).toContain(EvolutionMessagingProvider);
    expect(
      bindings.find((binding) => binding.provide === ADAPTER_TOKENS.NotificationProvider)
        ?.useExisting,
    ).toBe(MessagingNotificationProviderAdapter);
  });

  it('allows the existing mock only in explicit local tests without Evolution configuration', async () => {
    const env = environment({
      EVOLUTION_ENABLED: 'false',
      EVOLUTION_API_URL: undefined,
      EVOLUTION_API_KEY: undefined,
      EVOLUTION_INSTANCE: undefined,
    });
    const real = new EvolutionMessagingProvider(env),
      mock = new ConfigurableMockMessagingProvider();
    expect(createMessagingProvider().useFactory(env, real, mock)).toBe(mock);
    expect(
      createMessagingProvider().useFactory({ ...env, NODE_ENV: 'production' }, real, mock),
    ).toBe(real);
    expect(
      createMessagingProvider().useFactory(
        { ...env, EVOLUTION_API_KEY: 'test-configured-key' },
        real,
        mock,
      ),
    ).toBe(real);
    await expect(
      new MessagingNotificationProviderAdapter(real).send({ ...otp, channel: 'whatsapp' }),
    ).rejects.toMatchObject({ reason: 'provider_disabled', deliveryUncertain: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not falsely confirm SMS or email delivery through the Evolution adapter', async () => {
    const provider = new EvolutionMessagingProvider(environment());
    await expect(provider.sendSms(otp)).rejects.toMatchObject({ code: 'PROVIDER_FAILURE' });
    await expect(
      new MessagingNotificationProviderAdapter(provider).send({ ...otp, channel: 'email' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
