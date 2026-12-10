import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const captured = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }));
vi.hoisted(() => {
  console.log = captured.info;
  console.warn = captured.warn;
  console.error = captured.error;
});

import {
  addLogContext,
  getLogger,
  initializeProcessLogging,
  safeEndpoint,
  safeRequestId,
  sanitizeAttributes,
  sanitizeText,
  setLogFlushScheduler,
  withLogContext,
} from '../src';

let sequence = 0;
function logger() {
  return getLogger(`service-test-${sequence++}`);
}
function infoEntries() {
  return captured.info.mock.calls.map(([raw]) => JSON.parse(raw as string));
}
function warnings() {
  return captured.warn.mock.calls.map(([raw]) => JSON.parse(raw as string));
}

beforeEach(() => {
  captured.info.mockClear();
  captured.warn.mockClear();
  captured.error.mockClear();
  vi.stubEnv('NEW_RELIC_LICENSE_KEY', 'test-license-secret');
  vi.stubEnv('VERCEL', '1');
  vi.stubEnv('VERCEL_ENV', 'preview');
  vi.stubEnv('LOG_LEVEL', 'debug');
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 202 })));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('structured server logging', () => {
  it('emits stdout once and batches the three levels using the server key and US endpoint', async () => {
    const log = logger();
    log.info('Application initialized.', { endpoint: '/v1/clinics', method: 'GET' });
    log.warn('Rate limit approaching.');
    log.error('Operation failed.', { error: new TypeError('A test failure.') });
    expect(fetch).not.toHaveBeenCalled();
    const result = await log.flush();
    expect(result).toEqual({ sent: 3, failed: 0 });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, options] = vi.mocked(fetch).mock.calls[0]!;
    expect(url).toBe('https://log-api.newrelic.com/log/v1');
    expect(options?.headers).toEqual({
      'Content-Type': 'application/json',
      'Api-Key': 'test-license-secret',
    });
    const [{ logs }] = JSON.parse(options!.body as string);
    expect(logs).toHaveLength(3);
    expect(logs[0]).toMatchObject({
      message: 'Application initialized.',
      attributes: {
        application_name: 'Vaidhyaa',
        environment: 'preview',
        deployment_platform: 'vercel',
        level: 'INFO',
        endpoint: '/v1/clinics',
        method: 'GET',
      },
    });
    expect(logs[2].attributes).toMatchObject({
      error_name: 'TypeError',
      error_message: 'A test failure.',
    });
    expect(logs[2].attributes.stack_trace).toContain('TypeError: A test failure.');
    expect(captured.info).toHaveBeenCalledTimes(1);
    expect(captured.warn).toHaveBeenCalledTimes(1);
    expect(captured.error).toHaveBeenCalledTimes(1);
    expect(
      JSON.stringify([
        ...captured.info.mock.calls,
        ...captured.warn.mock.calls,
        ...captured.error.mock.calls,
      ]),
    ).not.toContain('test-license-secret');
  });

  it('does not crash or call New Relic when the key is absent and warns once', async () => {
    vi.stubEnv('NEW_RELIC_LICENSE_KEY', '');
    const log = logger();
    expect(() => {
      log.info('First');
      log.warn('Second');
    }).not.toThrow();
    expect(await log.flush()).toEqual({ sent: 0, failed: 0 });
    expect(fetch).not.toHaveBeenCalled();
    expect(
      warnings().filter((entry) => entry.event === 'logging.configuration_missing'),
    ).toHaveLength(1);
  });

  it('honors minimum levels and does not permit attributes to overwrite core fields', async () => {
    const log = getLogger(`minimum-${sequence++}`, { minimumLevel: 'warn' });
    log.debug('Ignored');
    log.info('Ignored');
    log.warn('Expected', { level: 'DEBUG', environment: 'forged', application_name: 'wrong' });
    await log.flush();
    expect(captured.info).not.toHaveBeenCalled();
    expect(warnings()[0]).toMatchObject({
      message: 'Expected',
      level: 'WARN',
      environment: 'preview',
      application_name: 'Vaidhyaa',
    });
  });

  it('keeps concurrent request contexts isolated across asynchronous work', async () => {
    const log = logger();
    await Promise.all([
      withLogContext({ request_id: 'req_first', endpoint: '/v1/first' }, async () => {
        await Promise.resolve();
        addLogContext({ user_id: 'user-first' });
        log.info('first');
      }),
      withLogContext({ request_id: 'req_second', endpoint: '/v1/second' }, async () => {
        await Promise.resolve();
        log.info('second');
      }),
    ]);
    log.info('outside');
    expect(infoEntries()).toMatchObject([
      { message: 'first', request_id: 'req_first', endpoint: '/v1/first', user_id: 'user-first' },
      { message: 'second', request_id: 'req_second', endpoint: '/v1/second' },
      { message: 'outside' },
    ]);
    expect(infoEntries()[1]).not.toHaveProperty('user_id');
    expect(infoEntries()[2]).not.toHaveProperty('request_id');
    await log.flush();
  });

  it('uses a lifecycle scheduler once for a batch and includes late entries', async () => {
    const service = `scheduled-${sequence++}`;
    const tasks: Array<() => Promise<void>> = [];
    setLogFlushScheduler(service, (flush) => {
      tasks.push(flush);
    });
    const log = getLogger(service);
    log.info('first');
    log.warn('second');
    expect(tasks).toHaveLength(1);
    expect(fetch).not.toHaveBeenCalled();
    await tasks[0]!();
    const [{ logs }] = JSON.parse(vi.mocked(fetch).mock.calls[0]![1]!.body as string);
    expect(logs.map((event: { message: string }) => event.message)).toEqual(['first', 'second']);
  });

  it('falls back safely when scheduling outside a request throws', async () => {
    const service = `scheduler-fallback-${sequence++}`;
    setLogFlushScheduler(service, () => {
      throw new Error('No request context');
    });
    const log = getLogger(service);
    expect(() => log.info('Startup outside a request')).not.toThrow();
    await log.flush();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('safe logging payloads', () => {
  it('replaces Postgres/Drizzle diagnostics with a safe message, SQLSTATE and stack frames', async () => {
    const log = logger();
    const postgresError = Object.assign(
      new Error('invalid input syntax for type uuid: "Private Person"'),
      { name: 'PostgresError', code: '22P02' },
    );
    const drizzleError = Object.assign(new Error('Failed query for Private Person'), {
      name: 'DrizzleQueryError',
      cause: postgresError,
    });
    log.error(postgresError);
    log.error('Database query failed', { error: postgresError });
    log.error(drizzleError);
    log.error('Nested database failure', { error: drizzleError });
    const invalidCode = Object.assign(
      new Error('invalid input syntax for type uuid: "Private Person"'),
      { name: 'PostgresError', code: 'Private Person' },
    );
    log.error(invalidCode);
    await log.flush();
    const stdout = JSON.stringify(captured.error.mock.calls);
    const remote = vi
      .mocked(fetch)
      .mock.calls.map(([, request]) => request?.body)
      .join('');
    for (const output of [stdout, remote]) {
      expect(output).not.toContain('Private Person');
      expect(output).not.toContain('invalid input syntax');
      expect(output).toContain('Database operation failed.');
      expect(output).toContain('22P02');
      expect(output).toContain('stack_trace');
      expect(output).toContain('at ');
    }
    const invalidEntry = JSON.parse(captured.error.mock.calls.at(-1)![0] as string);
    expect(invalidEntry).not.toHaveProperty('db_error_code');
  });

  it('sanitizes a request-prefixed JSON error and quoted SQL diagnostic text', async () => {
    const log = logger();
    log.error('[req_123] {"patientName":"Private Person","reason_for_visit":"Private Condition"}');
    log.warn('Database failure: invalid input syntax for type uuid: "Private Person"');
    await log.flush();
    const output =
      JSON.stringify([...captured.error.mock.calls, ...captured.warn.mock.calls]) +
      vi
        .mocked(fetch)
        .mock.calls.map(([, request]) => request?.body)
        .join('');
    expect(output).not.toMatch(/Private Person|Private Condition/);
    expect(output).toContain('[req_123]');
    expect(output).toContain('REDACTED_DATABASE_VALUE');
  });

  it('redacts OTPs, serialized error messages and SQL parameter diagnostics from all outputs', async () => {
    const log = logger();
    log.error('Failure', {
      error: new Error(
        JSON.stringify({ patientName: 'Jane Private', reason_for_visit: 'private condition' }),
      ),
      otp: '764822',
      verificationCode: '123789',
      resetCode: '234567',
      idToken: 'private-id-token',
    });
    log.error('Query failure', {
      error: new Error(
        'Failed query: SELECT * FROM patients WHERE name=$1\nparams: Jane Private,private condition',
      ),
    });
    log.error(new Error('{"patientName":"Jane Private","reason_for_visit":"private condition"}'));
    log.warn('otp=812634 verification_code=635421 reset_code=532146 id_token=private-id-token');
    await log.flush();
    const outputs =
      JSON.stringify([...captured.error.mock.calls, ...captured.warn.mock.calls]) +
      vi
        .mocked(fetch)
        .mock.calls.map(([, request]) => request?.body)
        .join('');
    expect(outputs).not.toMatch(
      /Jane Private|private condition|764822|123789|234567|812634|635421|532146|private-id-token|SELECT \*/,
    );
    expect(outputs).toContain('REDACTED_DATABASE_QUERY');
    expect(outputs).toContain('stack_trace');
    expect(outputs).toContain('at ');
  });
  it('sanitizes nested credentials, patient fields, serialized objects and circular values', async () => {
    const log = logger();
    const circular: Record<string, unknown> = { ok: true };
    circular.self = circular;
    log.info(
      JSON.stringify({
        event: 'audit',
        oldValues: { patient_name: 'Private Patient', password: 'Private Password' },
      }),
      {
        Authorization: 'Bearer Private Token',
        body: { medical: 'Private diagnosis' },
        nested: {
          api_key: 'Private API',
          email: 'private@example.com',
          phone: '9876543210',
          endpoint: '/safe',
        },
        circular,
      },
    );
    await log.flush();
    const serialized = JSON.stringify(vi.mocked(fetch).mock.calls[0]![1]!.body);
    expect(serialized).not.toMatch(
      /Private Patient|Private Password|Private Token|Private diagnosis|Private API|private@example.com|9876543210/,
    );
    expect(serialized).toContain('REDACTED');
    expect(serialized).toContain('Circular');
    expect(serialized).toContain('/safe');
  });

  it('redacts secrets and URL query parameters in free text and error stacks', async () => {
    vi.stubEnv('EXAMPLE_API_KEY', 'opaque-provider-secret');
    const log = logger();
    log.error('Failed opaque-provider-secret for private@example.com, +91 9876543210', {
      error: new Error(
        'postgresql://admin:database-password@db.example.com/app?sslmode=require at https://user:pass@example.com/path?token=private-token password=another-private',
      ),
    });
    await log.flush();
    const stdout = JSON.stringify(captured.error.mock.calls);
    const remote = vi.mocked(fetch).mock.calls[0]![1]!.body as string;
    for (const raw of [stdout, remote]) {
      expect(raw).not.toMatch(
        /opaque-provider-secret|private@example.com|9876543210|database-password|private-token|another-private|user:pass/,
      );
      expect(raw).toContain('stack_trace');
    }
  });

  it('bounds fields and validates request IDs and endpoints', () => {
    expect(safeRequestId('req_123-test')).toBe('req_123-test');
    expect(safeRequestId('Bearer private')).toMatch(/^req_[a-f0-9]+$/);
    expect(safeEndpoint('/v1/appointments?phone=9876543210#token')).toBe('/v1/appointments');
    expect(sanitizeText('x'.repeat(10_000))).toHaveLength(8_000);
    expect(
      Object.keys(
        sanitizeAttributes(
          Object.fromEntries(Array.from({ length: 100 }, (_, index) => [`field${index}`, index])),
        ),
      ),
    ).toHaveLength(45);
  });
});

describe('bounded delivery', () => {
  it('bounds UTF-8 payload bytes as well as event count', async () => {
    const log = logger();
    const attrs = Object.fromEntries(
      Array.from({ length: 40 }, (_, i) => [`field_${i}`, 'ந'.repeat(2_000)]),
    );
    for (let i = 0; i < 7; i += 1) log.info(`large-${i}`, attrs);
    expect(await log.flush()).toEqual({ sent: 7, failed: 0 });
    expect(vi.mocked(fetch).mock.calls.length).toBeGreaterThan(1);
    for (const [, request] of vi.mocked(fetch).mock.calls)
      expect(Buffer.byteLength(request!.body as string, 'utf8')).toBeLessThan(500_000);
  });

  it('bounds the queue and reports overflow while retaining stdout events', async () => {
    const log = logger();
    for (let i = 0; i < 501; i += 1) log.info(`queued-${i}`);
    expect(captured.info).toHaveBeenCalledTimes(501);
    expect(
      warnings().some(
        (entry) => entry.event === 'logging.buffer_full' && entry.unforwarded_count === 1,
      ),
    ).toBe(true);
    expect(await log.flush()).toEqual({ sent: 500, failed: 0 });
  });
  it('splits batches at fifty events without duplicating stdout', async () => {
    const log = logger();
    for (let i = 0; i < 101; i += 1) log.info(`event-${i}`);
    expect(await log.flush()).toEqual({ sent: 101, failed: 0 });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(captured.info).toHaveBeenCalledTimes(101);
    const counts = vi
      .mocked(fetch)
      .mock.calls.map(([, request]) => JSON.parse(request!.body as string)[0].logs.length);
    expect(counts).toEqual([50, 50, 1]);
  });

  it('retries temporary errors with backoff and uses the same event IDs', async () => {
    vi.useFakeTimers();
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'retry-after': '1' } }));
    const log = logger();
    log.info('Retry event');
    const pending = log.flush();
    await vi.advanceTimersByTimeAsync(99);
    expect(fetch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetch).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await pending).toEqual({ sent: 1, failed: 0 });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(new Set(vi.mocked(fetch).mock.calls.map(([, request]) => request?.body)).size).toBe(1);
  });

  it('does not retry authorization failures or expose provider response bodies', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response('PRIVATE PROVIDER DIAGNOSTICS', { status: 401 }),
    );
    const log = logger();
    log.warn('Expected failure');
    expect(await log.flush()).toEqual({ sent: 0, failed: 1 });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(captured.warn.mock.calls)).not.toContain('PRIVATE PROVIDER');
    expect(
      warnings().some(
        (event) =>
          event.event === 'logging.delivery_failed' &&
          event.unforwarded_count === 1 &&
          event.delivery_reason === 'authentication_failed' &&
          event.status_code === 401,
      ),
    ).toBe(true);
  });

  it('times out stalled requests, stops after three tries, and leaves visible fallback logs', async () => {
    vi.useFakeTimers();
    vi.mocked(fetch).mockImplementation(() => new Promise(() => undefined));
    const log = logger();
    log.info('Stalled event');
    const pending = log.flush();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await pending).toEqual({ sent: 0, failed: 1 });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(captured.info).toHaveBeenCalledTimes(1);
    expect(
      warnings().some(
        (event) =>
          event.event === 'logging.delivery_failed' &&
          event.delivery_reason === 'timeout' &&
          event.status_code === undefined,
      ),
    ).toBe(true);
    for (const [, request] of vi.mocked(fetch).mock.calls)
      expect(request?.signal?.aborted).toBe(true);
  });

  it.each([
    [429, 'rate_limited'],
    [503, 'provider_error'],
  ] as const)('reports safe status %s after bounded transient retries', async (status, reason) => {
    vi.useFakeTimers();
    vi.mocked(fetch).mockImplementation(
      async () => new Response('PRIVATE RESPONSE BODY', { status }),
    );
    const log = logger();
    log.info('Expected transient failure');
    const pending = log.flush();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await pending).toEqual({ sent: 0, failed: 1 });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(
      warnings().some(
        (event) =>
          event.event === 'logging.delivery_failed' &&
          event.delivery_reason === reason &&
          event.status_code === status,
      ),
    ).toBe(true);
    expect(JSON.stringify(captured.warn.mock.calls)).not.toContain('PRIVATE RESPONSE BODY');
  });

  it('reports a fixed network reason without exposing the thrown provider error', async () => {
    vi.useFakeTimers();
    vi.mocked(fetch).mockRejectedValue(new Error('PRIVATE NETWORK DIAGNOSTICS'));
    const log = logger();
    log.info('Expected network failure');
    const pending = log.flush();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await pending).toEqual({ sent: 0, failed: 1 });
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(
      warnings().some(
        (event) =>
          event.event === 'logging.delivery_failed' && event.delivery_reason === 'network_error',
      ),
    ).toBe(true);
    expect(JSON.stringify(captured.warn.mock.calls)).not.toContain('PRIVATE NETWORK DIAGNOSTICS');
  });

  it('coalesces concurrent flushes and drains arrivals during an in-flight send', async () => {
    let finish!: (response: Response) => void;
    vi.mocked(fetch).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const log = logger();
    log.info('first');
    const first = log.flush();
    expect(log.flush()).toBe(first);
    log.info('second');
    finish(new Response(null, { status: 202 }));
    expect(await first).toEqual({ sent: 2, failed: 0 });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('observes fatal errors without suppressing default process termination', () => {
    const monitors = process.listenerCount('uncaughtExceptionMonitor');
    const uncaught = process.listenerCount('uncaughtException');
    const rejections = process.listenerCount('unhandledRejection');
    initializeProcessLogging('test-process');
    initializeProcessLogging('test-process');
    expect(process.listenerCount('uncaughtExceptionMonitor')).toBe(monitors + 1);
    expect(process.listenerCount('uncaughtException')).toBe(uncaught);
    expect(process.listenerCount('unhandledRejection')).toBe(rejections);
  });
});
