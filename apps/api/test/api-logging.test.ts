import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushAllLogs, withLogContext } from '@vaidya/logging';
import type { ArgumentsHost } from '@nestjs/common';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import type { ApiEnv } from '@vaidya/config';
import { AppLogger, getApiLogger } from '../src/common/logger/logger.service';
import { registerApiRequestLogging, safeRequestId } from '../src/common/logger/request-logging';
import { retainServerlessTask } from '../src/common/logger/serverless-lifecycle';
import { RequestIdMiddleware } from '../src/common/middleware/request-id.middleware';
import { REQUEST_ID_CONTEXT_KEY } from '../src/common/constants';
import { AUTH_CONTEXT_KEY } from '../src/common/guards/auth.guard';

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
  await flushAllLogs();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function collectLogs(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.flatMap(([, init]) => {
    const batches = JSON.parse(init.body as string) as Array<{
      logs: Array<{ message: string; attributes: Record<string, unknown> }>;
    }>;
    return batches.flatMap((batch) => batch.logs);
  });
}

describe('API structured logging integration', () => {
  it('keeps concurrent request context separate and logs route templates without credentials or queries', async () => {
    vi.stubEnv('NEW_RELIC_LICENSE_KEY', 'synthetic-test-ingest-key');
    vi.stubEnv('VERCEL', '');
    const send = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', send);
    new AppLogger({ LOG_LEVEL: 'info' } as ApiEnv);
    app = Fastify();
    registerApiRequestLogging(app);
    app.get('/patients/:patientId', async (request) => {
      await new Promise((resolve) =>
        setTimeout(resolve, request.headers['x-request-id'] === 'req_first' ? 5 : 0),
      );
      (request as typeof request & { [AUTH_CONTEXT_KEY]?: { userId: string } })[AUTH_CONTEXT_KEY] =
        { userId: '00000000-0000-4000-8000-000000000001' };
      getApiLogger().info('Business operation completed', { event: 'business.completed' });
      return { ok: true };
    });
    const responses = await Promise.all([
      app.inject({
        url: '/patients/private-patient?phone=9876543210&password=private-password',
        headers: {
          'x-request-id': 'req_first',
          authorization: 'Bearer private-token',
          cookie: 'session=private-cookie',
        },
      }),
      app.inject({
        url: '/patients/another-patient?email=private@example.test',
        headers: { 'x-request-id': 'req_second' },
      }),
    ]);
    expect(responses.map((response) => response.statusCode)).toEqual([200, 200]);
    expect(responses[0]?.headers['x-request-id']).toBe('req_first');
    await flushAllLogs();
    const logs = collectLogs(send);
    const business = logs.filter((entry) => entry.attributes.event === 'business.completed');
    expect(business.map((entry) => entry.attributes.request_id).sort()).toEqual([
      'req_first',
      'req_second',
    ]);
    const requests = logs.filter((entry) => entry.attributes.event === 'http_request_completed');
    expect(requests).toHaveLength(2);
    expect(
      requests.every(
        (entry) =>
          entry.attributes.endpoint === '/patients/:patientId' &&
          entry.attributes.status_code === 200 &&
          typeof entry.attributes.execution_time === 'number',
      ),
    ).toBe(true);
    const output = JSON.stringify(logs);
    for (const secret of [
      'private-patient',
      'another-patient',
      '9876543210',
      'private-password',
      'private-token',
      'private-cookie',
      'private@example.test',
    ])
      expect(output).not.toContain(secret);
  });

  it('records a rejected request and still returns it when New Relic is not configured', async () => {
    vi.stubEnv('NEW_RELIC_LICENSE_KEY', '');
    const send = vi.fn();
    vi.stubGlobal('fetch', send);
    const warning = vi.spyOn(getApiLogger(), 'warn');
    app = Fastify();
    registerApiRequestLogging(app);
    app.get('/protected', async (_request, reply) =>
      reply.code(401).send({ error: 'Authentication required' }),
    );
    const response = await app.inject('/protected');
    expect(response.statusCode).toBe(401);
    expect(warning).toHaveBeenCalledWith(
      'API request completed with an error',
      expect.objectContaining({
        status_code: 401,
        endpoint: '/protected',
        request_id: expect.stringMatching(/^req_/),
      }),
    );
    expect(send).not.toHaveBeenCalled();
  });

  it('sanitizes structured exception messages before adding request metadata', async () => {
    vi.stubEnv('NEW_RELIC_LICENSE_KEY', 'synthetic-test-ingest-key');
    vi.stubEnv('VERCEL', '');
    const send = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', send);
    const logger = new AppLogger({ LOG_LEVEL: 'info' } as ApiEnv);
    const reply = { status: vi.fn(), header: vi.fn(), send: vi.fn() };
    reply.status.mockReturnValue(reply);
    reply.header.mockReturnValue(reply);
    const request = {
      raw: { [REQUEST_ID_CONTEXT_KEY]: 'req_error' },
      method: 'POST',
      routeOptions: { url: '/appointments' },
    };
    const host = {
      switchToHttp: () => ({ getRequest: () => request, getResponse: () => reply }),
    } as unknown as ArgumentsHost;
    const error = new Error(
      '{"patientName":"Private Person","reason_for_visit":"private condition"}',
    );
    withLogContext({ request_id: 'req_error' }, () =>
      new AllExceptionsFilter(logger).catch(error, host),
    );
    await flushAllLogs();
    const logs = collectLogs(send);
    const failure = logs.find((entry) => entry.attributes.event === 'api_request_failed');
    expect(failure).toMatchObject({
      message: 'API request failed',
      attributes: {
        request_id: 'req_error',
        status_code: 500,
        error_name: 'Error',
        stack_trace: expect.any(String),
      },
    });
    expect(JSON.stringify(logs)).not.toMatch(/Private Person|private condition/);
  });

  it('keeps error stacks separate from the message while supporting Nest signatures', () => {
    const error = vi.spyOn(getApiLogger(), 'error').mockImplementation(() => undefined);
    const logger = new AppLogger({ LOG_LEVEL: 'info' } as ApiEnv);
    logger.error(
      'Database operation failed',
      'PostgresError: connection failed\n    at repository.ts:10',
      'DatabaseService',
    );
    expect(error).toHaveBeenCalledWith(
      'Database operation failed',
      expect.objectContaining({
        context: 'DatabaseService',
        error: expect.objectContaining({
          name: 'PostgresError',
          message: 'Database operation failed',
          stack: expect.stringContaining('repository.ts:10'),
        }),
      }),
    );
  });

  it('rejects unsafe request IDs and carries a valid ID into the next middleware', () => {
    for (const unsafe of [
      'a'.repeat(101),
      'Bearer private-token',
      ['req_array'],
      'req_bad\nheader',
      '',
    ])
      expect(safeRequestId(unsafe)).toMatch(/^req_/);
    expect(safeRequestId('req_valid-123')).toBe('req_valid-123');
    const req = {
      headers: { 'x-request-id': 'req_valid-123' },
      method: 'POST',
    } as unknown as IncomingMessage & { [REQUEST_ID_CONTEXT_KEY]?: string };
    const setHeader = vi.fn();
    const next = vi.fn();
    new RequestIdMiddleware().use(req, { setHeader } as unknown as ServerResponse, next);
    expect(req[REQUEST_ID_CONTEXT_KEY]).toBe('req_valid-123');
    expect(setHeader).toHaveBeenCalledWith('x-request-id', 'req_valid-123');
    expect(next).toHaveBeenCalledOnce();
  });
});

describe('serverless log lifecycle', () => {
  it('retains the flush task when Vercel exposes its request context', async () => {
    const symbol = Symbol.for('@vercel/request-context');
    const globals = globalThis as typeof globalThis & { [key: symbol]: unknown };
    const previous = globals[symbol];
    const waitUntil = vi.fn();
    try {
      globals[symbol] = { get: () => ({ waitUntil }) };
      const task = Promise.resolve();
      expect(retainServerlessTask(task)).toBe(true);
      expect(waitUntil).toHaveBeenCalledWith(task);
      globals[symbol] = undefined;
      expect(retainServerlessTask(task)).toBe(false);
      globals[symbol] = {
        get: () => {
          throw new Error('No request context');
        },
      };
      expect(retainServerlessTask(task)).toBe(false);
      await task;
    } finally {
      globals[symbol] = previous;
    }
  });
});
