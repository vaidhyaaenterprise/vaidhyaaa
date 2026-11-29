import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { parseApiEnv, type ApiEnv } from '@vaidya/config';
import { type DatabaseConnection } from '@vaidya/db';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IS_PUBLIC_KEY } from '../src/common/decorators/public.decorator';
import { EvolutionWebhookController } from '../src/modules/notification/evolution-webhook.controller';
import { EvolutionWebhookService } from '../src/modules/notification/evolution-webhook.service';

const receipt = vi.hoisted(() => vi.fn());
vi.mock('@vaidya/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vaidya/db')>()),
  createRepositories: () => ({ notification: { recordProviderReceipt: receipt } }),
}));
const apiKey = 'test-provider-key';
const webhookSecret = 'different-test-webhook-secret';
function environment(overrides: Partial<ApiEnv> = {}): ApiEnv {
  return {
    ...parseApiEnv({
      NODE_ENV: 'test',
      APP_ENV: 'local',
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5433/test',
      JWT_SECRET: 'test-secret',
      EVOLUTION_ENABLED: 'true',
      EVOLUTION_API_URL: 'https://evolution.example.test',
      EVOLUTION_API_KEY: apiKey,
      EVOLUTION_INSTANCE: 'clinic-instance',
    }),
    ...overrides,
  };
}
function service(env = environment()) {
  return new EvolutionWebhookService(env, { db: {} } as DatabaseConnection);
}
function payload(
  data: unknown = { keyId: 'PROVIDER_MESSAGE_ID', status: 'DELIVERY_ACK', fromMe: true },
) {
  return {
    event: 'messages.update',
    instance: 'clinic-instance',
    data,
    apikey: 'BODY_KEY_MUST_NOT_AUTHENTICATE',
    sender: '919876543210@s.whatsapp.net',
  };
}
beforeEach(() => {
  receipt.mockReset();
  receipt.mockResolvedValue({ id: 'event-1' });
});

describe('Evolution delivery status callback', () => {
  it.each([
    ['ERROR', 'failed'],
    ['PENDING', 'accepted'],
    ['SERVER_ACK', 'sent'],
    ['DELIVERY_ACK', 'delivered'],
    ['READ', 'read'],
    ['PLAYED', 'read'],
  ])('records only the safe %s receipt fields as %s', async (status, expected) => {
    const result = await service().handle(
      payload({
        keyId: 'PROVIDER_MESSAGE_ID',
        status,
        fromMe: true,
        remoteJid: '919876543210@s.whatsapp.net',
        message: { conversation: 'PRIVATE OTP 123456' },
        participant: 'PRIVATE PATIENT',
      }),
      apiKey,
    );
    expect(receipt).toHaveBeenCalledTimes(1);
    expect(receipt).toHaveBeenCalledWith({
      providerMessageId: 'PROVIDER_MESSAGE_ID',
      status: expected,
    });
    expect(result).toEqual({ received: true, updated: 1, ignored: 0 });
    expect(JSON.stringify(result)).not.toMatch(/919876|123456|PRIVATE|PROVIDER_MESSAGE_ID/);
  });

  it.each([undefined, '', 'wrong-key', ['test-provider-key'], 123, 'x'.repeat(4097)])(
    'rejects an invalid secret before processing any callback metadata',
    async (secret) => {
      await expect(service().handle(null, secret)).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
      expect(receipt).not.toHaveBeenCalled();
    },
  );

  it('requires the separate webhook secret when configured and never trusts the body key', async () => {
    const env = { ...environment(), EVOLUTION_WEBHOOK_SECRET: webhookSecret };
    const webhook = service(env);
    await expect(
      webhook.handle({ ...payload(), apikey: webhookSecret }, apiKey),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(webhook.handle(payload(), webhookSecret)).resolves.toMatchObject({ updated: 1 });
  });

  it('fails closed when disabled or no configured secret is available', async () => {
    await expect(
      service(environment({ EVOLUTION_ENABLED: false })).handle(payload(), apiKey),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    const noKey = { ...environment(), EVOLUTION_API_KEY: undefined } as ApiEnv;
    await expect(service(noKey).handle(payload(), apiKey)).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
    expect(receipt).not.toHaveBeenCalled();
  });

  it.each(['other-instance', undefined, { name: 'clinic-instance' }])(
    'rejects a mismatched instance without database access',
    async (instance) => {
      await expect(service().handle({ ...payload(), instance }, apiKey)).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
      expect(receipt).not.toHaveBeenCalled();
    },
  );

  it('acknowledges unrelated events and incoming messages without processing or replying', async () => {
    await expect(
      service().handle({ ...payload(), event: 'messages.upsert' }, apiKey),
    ).resolves.toEqual({ received: true, updated: 0, ignored: 1 });
    await expect(
      service().handle(payload({ fromMe: false, keyId: 'INBOUND', status: 'READ' }), apiKey),
    ).resolves.toEqual({ received: true, updated: 0, ignored: 1 });
    expect(receipt).not.toHaveBeenCalled();
  });

  it.each(['FUTURE_STATUS', 'DELETED', 'toString', '__proto__'])(
    'ignores unsupported %s status',
    async (status) => {
      await expect(
        service().handle(payload({ fromMe: true, keyId: 'ID', status }), apiKey),
      ).resolves.toEqual({ received: true, updated: 0, ignored: 1 });
      expect(receipt).not.toHaveBeenCalled();
    },
  );

  it('deduplicates repeated batch statuses and permits later progress for the same message', async () => {
    await expect(
      service().handle(
        payload([
          { fromMe: true, keyId: 'ID', status: 'DELIVERY_ACK' },
          { fromMe: true, keyId: 'ID', status: 'DELIVERY_ACK' },
          { fromMe: true, keyId: 'ID', status: 'READ' },
        ]),
        apiKey,
      ),
    ).resolves.toEqual({ received: true, updated: 2, ignored: 1 });
    expect(receipt.mock.calls).toEqual([
      [{ providerMessageId: 'ID', status: 'delivered' }],
      [{ providerMessageId: 'ID', status: 'read' }],
    ]);
  });

  it.each([
    undefined,
    null,
    123,
    'raw',
    { fromMe: true, keyId: '', status: 'READ' },
    { fromMe: true, keyId: 'bad\nID', status: 'READ' },
    { fromMe: true, keyId: 'x'.repeat(501), status: 'READ' },
    { fromMe: true, key: { id: 'INTERNAL_ID' }, update: { status: 4 } },
  ])('rejects malformed status data without partial writes', async (data) => {
    await expect(service().handle({ ...payload(), data }, apiKey)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    expect(receipt).not.toHaveBeenCalled();
  });

  it('bounds batches and validates the complete batch before writing receipts', async () => {
    const valid = { fromMe: true, keyId: 'ID', status: 'READ' };
    await expect(service().handle(payload(Array(101).fill(valid)), apiKey)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    await expect(service().handle(payload([valid, null]), apiKey)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    expect(receipt).not.toHaveBeenCalled();
  });

  it('acknowledges unknown or duplicate provider IDs without inventing notification events', async () => {
    receipt.mockResolvedValue(null);
    await expect(service().handle(payload(), apiKey)).resolves.toEqual({
      received: true,
      updated: 0,
      ignored: 1,
    });
  });

  it('masks database error details so provider content and credentials cannot reach request logs', async () => {
    receipt.mockRejectedValue(new Error('PRIVATE_PHONE_919876543210 OTP_123456 APIKEY_SECRET'));
    try {
      await service().handle(payload(), apiKey);
      expect.fail('Expected a database failure');
    } catch (error) {
      expect(error).toMatchObject({
        code: 'INTERNAL_ERROR',
        message: 'WhatsApp delivery status could not be saved.',
      });
      expect(String(error)).not.toMatch(/919876|123456|APIKEY/);
    }
  });

  it('exposes the public POST callback at /v1/webhooks/evolution while forwarding the secret header', async () => {
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, EvolutionWebhookController.prototype.receive)).toBe(
      true,
    );
    const module = await Test.createTestingModule({
      controllers: [EvolutionWebhookController],
      providers: [{ provide: EvolutionWebhookService, useValue: service() }],
    }).compile();
    const app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
      logger: false,
    });
    app.setGlobalPrefix('v1');
    try {
      await app.init();
      const result = await app.inject({
        method: 'POST',
        url: '/v1/webhooks/evolution',
        headers: { 'x-evolution-webhook-secret': apiKey },
        payload: payload(),
      });
      expect(result.statusCode).toBe(200);
      expect(result.json()).toEqual({ received: true, updated: 1, ignored: 0 });
      expect(receipt).toHaveBeenCalledTimes(1);
      expect(receipt).toHaveBeenCalledWith({
        providerMessageId: 'PROVIDER_MESSAGE_ID',
        status: 'delivered',
      });
    } finally {
      await app.close();
    }
  });
});
