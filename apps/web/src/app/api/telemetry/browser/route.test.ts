// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { log, logContext } = vi.hoisted(() => ({
  log: vi.fn(),
  logContext: vi.fn((_attributes: Record<string, unknown>, run: () => unknown) => run()),
}));
vi.mock('@/lib/observability/server-logger', () => ({
  browserLogger: { error: log },
  withLogContext: logContext,
}));

function request(body: unknown, extraHeaders: Record<string, string> = {}) {
  return new Request('https://app.test/api/telemetry/browser', {
    method: 'POST',
    headers: { origin: 'https://app.test', 'content-type': 'application/json', ...extraHeaders },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}
const event = {
  event: 'api_failure',
  endpoint: '/v1/patients/9876543210?token=secret',
  error_name: 'TypeError',
  status_code: 503,
  method: 'GET',
};

describe('browser error ingestion', () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => {
    log.mockClear();
    logContext.mockClear();
  });

  it('accepts allowlisted metadata and masks identifiers, messages and source paths', async () => {
    const { POST } = await import('./route');
    const response = await POST(
      request({
        ...event,
        request_id: 'req_1234567890abcdef',
        stack_trace: 'Error: password=secret\nat /_next/static/chunks/main.js:10:20',
      }),
    );
    expect(response.status).toBe(204);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(logContext).toHaveBeenCalledWith(
      { request_id: 'req_1234567890abcdef' },
      expect.any(Function),
    );
    expect(log).toHaveBeenCalledWith('Browser API request failed after retries', {
      event: 'api_failure',
      endpoint: '/v1/patients/:id',
      error_name: 'TypeError',
      status_code: 503,
      method: 'GET',
      stack_trace: 'at /_next/static/chunks/main.js:10:20',
    });
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/9876543210|secret|password/);
  });

  it.each([{ origin: 'https://foreign.test' }, { origin: '' }, { 'sec-fetch-site': 'cross-site' }])(
    'rejects cross-origin reports: %j',
    async (headers) => {
      const { POST } = await import('./route');
      expect((await POST(request(event, headers))).status).toBe(403);
      expect(log).not.toHaveBeenCalled();
    },
  );

  it('requires JSON and rejects oversized declared and streamed bodies', async () => {
    const { POST } = await import('./route');
    expect((await POST(request(event, { 'content-type': 'text/plain' }))).status).toBe(415);
    expect((await POST(request(event, { 'content-length': '9000' }))).status).toBe(413);
    expect((await POST(request('x'.repeat(9_000)))).status).toBe(413);
    expect(log).not.toHaveBeenCalled();
  });

  it.each([
    { ...event, event: 'arbitrary_event' },
    { ...event, message: 'patient details or credentials' },
    { ...event, headers: { authorization: 'secret' } },
    { ...event, status_code: 200 },
    { ...event, method: 'arbitrary private value' },
    [],
    'not JSON',
  ])('rejects arbitrary log payloads: %j', async (body) => {
    const { POST } = await import('./route');
    expect((await POST(request(body))).status).toBe(400);
    expect(log).not.toHaveBeenCalled();
  });

  it('bounds reports per address even when each event differs', async () => {
    const { POST } = await import('./route');
    for (let index = 0; index < 20; index += 1)
      expect((await POST(request(event))).status).toBe(204);
    expect((await POST(request(event))).status).toBe(429);
    expect(log).toHaveBeenCalledTimes(20);
  });
});
