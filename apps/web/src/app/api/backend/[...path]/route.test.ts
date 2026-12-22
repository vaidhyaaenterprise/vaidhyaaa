import { after, NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { GET, POST } from './route';

const { webLogger, logContext } = vi.hoisted(() => ({
  webLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
  logContext: vi.fn((_attributes: Record<string, unknown>, run: () => unknown) => run()),
}));
vi.mock('@/lib/observability/server-logger', () => ({
  webLogger,
  withLogContext: logContext,
  flushAllLogs: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: vi.fn(),
}));

describe('API proxy route', () => {
  it.each([undefined, 'caller-integration-token'])(
    'forwards only the caller integration credential and never injects a server token: %s',
    async (token) => {
      vi.stubEnv('API_BASE_URL', 'https://api.example.test');
      vi.stubEnv('INTEGRATION_API_TOKEN', 'must-never-be-injected-by-the-public-proxy');
      const fetchMock = vi
        .fn()
        .mockResolvedValue(Response.json({ error: { code: 'UNAUTHORIZED' } }, { status: 401 }));
      vi.stubGlobal('fetch', fetchMock);
      const response = await GET(
        new NextRequest('https://web.example.test/api/backend/v1/api/tools/patient-names', {
          headers: token ? { 'X-API-Key': token } : {},
        }),
        { params: Promise.resolve({ path: ['v1', 'api', 'tools', 'patient-names'] }) },
      );
      const headers = fetchMock.mock.calls[0]![1].headers as Headers;
      expect(headers.get('x-api-key')).toBe(token ?? null);
      expect(headers.get('authorization')).toBeNull();
      expect(response.status).toBe(401);
      expect(await response.text()).not.toContain('must-never-be-injected');
    },
  );

  afterEach(() => {
    Object.values(webLogger).forEach((log) => log.mockClear());
    logContext.mockClear();
    vi.mocked(after).mockClear();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('forwards the request to the server-only API base URL', async () => {
    vi.stubEnv('API_BASE_URL', 'https://api.example.test');
    const fetchMock = vi.fn(async () =>
      Response.json({ data: { ok: true }, meta: { request_id: 'req_test' } }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const request = new NextRequest('https://web.example.test/api/backend/v1/auth/login', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-request-id': 'req_client',
      },
      body: JSON.stringify({ username: 'admin', password: 'secret' }),
    });

    const response = await POST(request, {
      params: Promise.resolve({ path: ['v1', 'auth', 'login'] }),
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const calls = fetchMock.mock.calls as unknown as Array<[string | URL | Request, RequestInit]>;
    const [url, init] = calls[0]!;
    expect(String(url)).toBe('https://api.example.test/v1/auth/login');
    expect(init).toMatchObject({ method: 'POST', cache: 'no-store', redirect: 'manual' });
    expect(response.status).toBe(200);
    expect(logContext).toHaveBeenCalledWith(
      { request_id: 'req_client', endpoint: '/api/backend/v1/auth/login', method: 'POST' },
      expect.any(Function),
    );
    expect(webLogger.info).toHaveBeenCalledWith(
      'API proxy response completed',
      expect.objectContaining({ status_code: 200, execution_time: expect.any(Number) }),
    );
    expect(JSON.stringify(webLogger.info.mock.calls)).not.toContain('secret');
    expect(response.headers.get('cache-control')).toBe('no-store, private');
    await expect(response.json()).resolves.toMatchObject({ data: { ok: true } });
  });

  it('returns a successful save before running authenticated slot work after the response', async () => {
    vi.stubEnv('API_BASE_URL', 'https://api.example.test');
    const fetchMock = vi
      .fn()
      .mockImplementation(async () => Response.json({ data: { holidays: [], remaining: 0 } }));
    vi.stubGlobal('fetch', fetchMock);
    const response = await POST(
      new NextRequest('https://web.example.test/api/backend/v1/clinics/clinic-1/holidays', {
        method: 'POST',
        headers: { authorization: 'Bearer test-token' },
        body: '{}',
      }),
      { params: Promise.resolve({ path: ['v1', 'clinics', 'clinic-1', 'holidays'] }) },
    );
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledOnce();
    const callback = vi.mocked(after).mock.calls.at(-1)?.[0] as () => Promise<void>;
    expect(callback).toBeTypeOf('function');
    await callback();
    expect(fetchMock).toHaveBeenLastCalledWith(
      'https://api.example.test/v1/clinics/clinic-1/slot-reconciliation/run',
      expect.objectContaining({ method: 'POST', body: '{}' }),
    );
    const headers = fetchMock.mock.calls.at(-1)?.[1].headers as Headers;
    expect(headers.get('authorization')).toBe('Bearer test-token');
    expect(headers.get('content-type')).toBe('application/json');
  });

  it('runs a retried slot update after returning the response and logs terminal failures', async () => {
    vi.stubEnv('API_BASE_URL', 'https://api.example.test');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ data: { state: 'updating' } }))
      .mockResolvedValueOnce(Response.json({ data: { processed: 1, failed: 1, remaining: 0 } }));
    vi.stubGlobal('fetch', fetchMock);
    const response = await POST(
      new NextRequest(
        'https://web.example.test/api/backend/v1/clinics/clinic-1/slot-reconciliation/retry',
        { method: 'POST', body: '{}' },
      ),
      {
        params: Promise.resolve({
          path: ['v1', 'clinics', 'clinic-1', 'slot-reconciliation', 'retry'],
        }),
      },
    );
    expect(response.status).toBe(200);
    const callback = vi.mocked(after).mock.calls.at(-1)?.[0] as () => Promise<void>;
    await callback();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(webLogger.error).toHaveBeenCalledWith(
      expect.stringContaining('failed'),
      expect.objectContaining({ event: 'background_job_failure', failed: 1 }),
    );
  });

  it('forwards booking rule confirmation without starting slot reconciliation', async () => {
    vi.stubEnv('API_BASE_URL', 'https://api.example.test');
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ data: { booking_rules_confirmed: true } }));
    vi.stubGlobal('fetch', fetchMock);
    const path = ['v1', 'clinics', 'clinic-1', 'booking-rules', 'rule-1', 'confirm'];
    const response = await POST(
      new NextRequest(`https://web.example.test/api/backend/${path.join('/')}`, {
        method: 'POST',
        body: JSON.stringify({ slot_duration_minutes: 15, capacity_per_slot: 3 }),
      }),
      { params: Promise.resolve({ path }) },
    );
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(after).not.toHaveBeenCalled();
  });

  it('uses the same-server API default outside Vercel and returns structured failures', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('API_BASE_URL', '');
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('VERCEL_ENV', '');
    vi.stubEnv('VERCEL_URL', '');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('connection refused'));
    vi.stubGlobal('fetch', fetchMock);
    const request = new NextRequest('https://web.example.test/api/backend/v1/health');

    const response = await GET(request, {
      params: Promise.resolve({ path: ['v1', 'health'] }),
    });
    const payload = await response.json();

    expect(fetchMock).toHaveBeenCalledOnce();
    const calls = fetchMock.mock.calls as unknown as Array<[string | URL | Request, RequestInit]>;
    expect(String(calls[0]?.[0])).toBe('http://127.0.0.1:3000/v1/health');
    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBe('1');
    expect(payload).toMatchObject({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'The service is temporarily unavailable. Please try again shortly.',
      },
    });
  });

  it('fails fast on Vercel when the server-only API URL is missing', async () => {
    vi.stubEnv('API_BASE_URL', '');
    vi.stubEnv('NEXT_PUBLIC_API_BASE_URL', 'http://localhost:3000');
    vi.stubEnv('VERCEL', '1');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const request = new NextRequest('https://web.example.test/api/backend/v1/health');

    const response = await GET(request, {
      params: Promise.resolve({ path: ['v1', 'health'] }),
    });
    const payload = await response.json();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(response.status).toBe(503);
    expect(payload).toMatchObject({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'The service is temporarily unavailable. Please contact support.',
      },
    });
  });

  it('rejects a loopback API URL on Vercel', async () => {
    vi.stubEnv('API_BASE_URL', 'http://localhost:3000');
    vi.stubEnv('VERCEL', '1');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const request = new NextRequest('https://web.example.test/api/backend/v1/health');

    const response = await GET(request, {
      params: Promise.resolve({ path: ['v1', 'health'] }),
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(response.status).toBe(503);
  });

  it('rejects an upstream that points back to the web application', async () => {
    vi.stubEnv('API_BASE_URL', 'https://web.example.test');
    vi.stubEnv('VERCEL', '1');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const request = new NextRequest('https://web.example.test/api/backend/v1/health');

    const response = await GET(request, {
      params: Promise.resolve({ path: ['v1', 'health'] }),
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(response.status).toBe(503);
  });
});
