import { after, NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { toApiErrorBody } from '@vaidya/shared';
import { REQUEST_SOURCE_HEADER, verifyRequestSource } from '@vaidya/shared/server/request-source';

import { GET, POST } from './route';
import { SESSION_ID_HEADER } from '@/lib/portal-session';
import { portalSessionId } from '@/lib/server/portal-cookies';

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
      Response.json({
        data: { user: { id: 'user-1' }, clinics: [], access_token: 'test-token' },
        meta: { request_id: 'req_test' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const request = new NextRequest('https://web.example.test/api/backend/v1/auth/login', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://web.example.test',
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
    await expect(response.json()).resolves.toMatchObject({
      data: { session_id: portalSessionId('test-token') },
    });
  });

  const site = 'https://web.example.test';
  const credential = 'verified-portal-token';
  const credentialId = portalSessionId(credential);
  const selector = '__Host-vaidhyaa_portal';
  const cookie = `${selector}=${credentialId}; ${selector}_${credentialId}=${credential}`;
  const account = { user: { id: 'clinic-admin' }, clinics: [] };
  const reply = (data: unknown) => Response.json({ data, meta: { request_id: 'req_session' } });
  const contextFor = (path: string) => ({ params: Promise.resolve({ path: path.split('/') }) });
  const protectedDeployment = () =>
    Response.json(
      {
        error: { message: 'Protected deployment', code: '401' },
        protection: { vercel_auth_enabled: true },
      },
      { status: 401 },
    );

  it.each([
    [() => new Response('Authentication Required', { status: 401 }), 401, 502],
    [() => Response.redirect('https://vercel.com/sso-api?return=preview', 302), 302, 502],
    [protectedDeployment, 401, 502],
    [
      () =>
        Response.json(
          toApiErrorBody('UNAUTHORIZED', 'Invalid username or password.', 'req_login'),
          { status: 401 },
        ),
      401,
      401,
    ],
  ] as const)(
    'distinguishes deployment authentication from account rejection',
    async (upstream, upstreamStatus, expectedStatus) => {
      vi.stubEnv('API_BASE_URL', 'https://api.example.test');
      const fetchMock = vi.fn().mockResolvedValue(upstream());
      vi.stubGlobal('fetch', fetchMock);
      const response = await POST(
        new NextRequest(`${site}/api/backend/v1/auth/login`, {
          method: 'POST',
          headers: { origin: site },
          body: '{}',
        }),
        contextFor('v1/auth/login'),
      );
      expect(response.status).toBe(expectedStatus);
      expect(response.headers.get('location')).toBeNull();
      expect(fetchMock).toHaveBeenCalledOnce();
      if (expectedStatus === 502) {
        expect(await response.json()).toMatchObject({ error: { code: 'INTERNAL_ERROR' } });
        expect(webLogger.error).toHaveBeenCalledWith(
          expect.any(String),
          expect.objectContaining({
            event: 'upstream_access_denied',
            upstream_host: 'api.example.test',
            status_code: upstreamStatus,
          }),
        );
      } else {
        expect(await response.json()).toMatchObject({ error: { code: 'UNAUTHORIZED' } });
      }
    },
  );

  it.each([
    ['preview', 'api-automation-test-credential'],
    ['production', null],
  ] as const)(
    'uses the server credential for the API deployment from %s',
    async (environment, expectedCredential) => {
      vi.stubEnv('VERCEL_ENV', environment);
      vi.stubEnv('API_BASE_URL', 'https://api.example.test');
      vi.stubEnv('PORTAL_LOGIN_PROXY_SECRET', 'portal-login-proxy-secret-for-tests');
      vi.stubEnv('API_VERCEL_AUTOMATION_SECRET', 'api-automation-test-credential');

      const fetchMock = vi.fn(async (_url: URL, options: RequestInit) => {
        const access = new Headers(options.headers).get('x-vercel-protection-bypass');
        if (access !== expectedCredential) return protectedDeployment();
        return Response.json(
          { data: { ...account, access_token: credential } },
          {
            headers: access ? { 'x-vercel-protection-bypass': access } : {},
          },
        );
      });
      vi.stubGlobal('fetch', fetchMock);
      const response = await POST(
        new NextRequest(
          `${site}/api/backend/v1/auth/login?source=portal&x-vercel-protection-bypass=caller&x-vercel-set-bypass-cookie=true`,
          {
            method: 'POST',
            headers: {
              origin: site,
              'x-vercel-forwarded-for': '192.0.2.10',
              'x-vercel-protection-bypass': 'caller',
              'x-vercel-set-bypass-cookie': 'true',
            },
            body: '{}',
          },
        ),
        contextFor('v1/auth/login'),
      );

      const [url, init] = fetchMock.mock.calls[0]!;
      expect(String(url)).toBe('https://api.example.test/v1/auth/login?source=portal');
      expect(init.redirect).toBe('manual');
      const forwarded = new Headers(init.headers);
      expect(forwarded.get('x-vercel-protection-bypass')).toBe(expectedCredential);
      expect(forwarded.get('x-vercel-set-bypass-cookie')).toBeNull();
      expect(response.status).toBe(200);
      expect(response.headers.getSetCookie()).toHaveLength(2);
      expect(response.headers.get('x-vercel-protection-bypass')).toBeNull();
    },
  );

  it('identifies Vercel Protection on the upstream health check', async () => {
    vi.stubEnv('API_BASE_URL', 'https://api.example.test');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(protectedDeployment()));
    const response = await GET(
      new NextRequest(`${site}/api/backend/v1/health`),
      contextFor('v1/health'),
    );
    expect(response.status).toBe(502);
    expect(webLogger.error).toHaveBeenCalledWith(expect.any(String), {
      event: 'upstream_access_denied',
      upstream_host: 'api.example.test',
      status_code: 401,
      automation_access_configured: false,
    });
  });

  it.each([
    ['POST', 'v1/auth/login', '42', 'Too many sign-in attempts. Try again in 42 seconds.'],
    ['GET', 'v1/clinics/clinic-1/appointments', '1', 'Too many requests. Try again in 1 second.'],
  ] as const)(
    'signs the client IP and forwards rate-limit errors for %s %s',
    async (method, route, retryAfter, message) => {
      const secret = 'portal-login-proxy-secret-for-tests';
      vi.stubEnv('VERCEL', '1');
      vi.stubEnv('API_BASE_URL', 'https://api.example.test');
      vi.stubEnv('PORTAL_LOGIN_PROXY_SECRET', secret);
      const error = toApiErrorBody('RATE_LIMITED', message, 'req_limit');
      const fetchMock = vi.fn().mockResolvedValue(
        Response.json(error, {
          status: 429,
          headers: { 'retry-after': retryAfter },
        }),
      );
      vi.stubGlobal('fetch', fetchMock);

      const handler = method === 'POST' ? POST : GET;
      const response = await handler(
        new NextRequest(`${site}/api/backend/${route}`, {
          method,
          headers: {
            origin: site,
            'x-request-id': 'req_limit',
            'x-vercel-forwarded-for': '192.0.2.11',
            'x-forwarded-for': '192.0.2.12',
            [REQUEST_SOURCE_HEADER]: 'untrusted-browser-value',
          },
          body: method === 'POST' ? '{}' : null,
        }),
        contextFor(route),
      );

      const forwarded = fetchMock.mock.calls[0]?.[1].headers as Headers;
      expect(verifyRequestSource(forwarded.get(REQUEST_SOURCE_HEADER)!, 'req_limit', secret)).toBe(
        '192.0.2.11',
      );
      expect(response.status).toBe(429);
      expect(response.headers.get('retry-after')).toBe(retryAfter);
      expect(response.headers.get('set-cookie')).toBeNull();
      await expect(response.json()).resolves.toEqual(error);
    },
  );

  it.each(['login', 'verify-otp', 'change-temporary-password'])(
    'puts the %s credential only in secure host-bound cookies',
    async (route) => {
      vi.stubEnv('API_BASE_URL', 'https://api.example.test');
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(reply({ ...account, access_token: credential })),
      );
      const response = await POST(
        new NextRequest(`${site}/api/backend/v1/auth/${route}`, {
          method: 'POST',
          headers: { origin: site },
          body: '{}',
        }),
        contextFor(`v1/auth/${route}`),
      );
      const headers = response.headers.getSetCookie();
      expect(headers).toHaveLength(2);
      expect(headers).toEqual(
        expect.arrayContaining([
          expect.stringContaining(`${selector}_${credentialId}=${credential};`),
        ]),
      );
      for (const header of headers) {
        expect(header).toMatch(/Path=\/;/);
        expect(header).toContain('HttpOnly; SameSite=Lax; Secure');
        expect(header).not.toContain('Domain=');
      }
      const body = await response.json();
      expect(body.data).toEqual({ ...account, session_id: credentialId });
      expect(JSON.stringify(body)).not.toContain(credential);
    },
  );

  it('restores a protected session from the cookie and drops the browser-only headers upstream', async () => {
    vi.stubEnv('API_BASE_URL', 'https://api.example.test');
    const fetchMock = vi.fn().mockResolvedValue(reply(account));
    vi.stubGlobal('fetch', fetchMock);
    const response = await GET(
      new NextRequest(`${site}/api/backend/v1/me`, {
        headers: {
          cookie,
          authorization: 'Bearer old-token',
          'x-dev-user-role': 'doctor',
          'x-dev-clinic-id': 'other-clinic',
        },
      }),
      contextFor('v1/me'),
    );
    const upstreamHeaders = fetchMock.mock.calls[0]![1].headers as Headers;
    expect(upstreamHeaders.get('authorization')).toBe(`Bearer ${credential}`);
    for (const name of ['cookie', 'x-dev-user-role', 'x-dev-clinic-id']) {
      expect(upstreamHeaders.has(name)).toBe(false);
    }
    await expect(response.json()).resolves.toMatchObject({ data: { session_id: credentialId } });
  });

  it('receives no session from development headers alone', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const response = await GET(
      new NextRequest(`${site}/api/backend/v1/me`, {
        headers: { 'x-dev-user-role': 'clinic_admin', 'x-dev-user-id': 'test-user' },
      }),
      contextFor('v1/me'),
    );
    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('requires the portal origin for login and cookie-authenticated writes', async () => {
    vi.stubEnv('API_BASE_URL', 'https://api.example.test');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    for (const [path, cookies] of [
      ['v1/auth/login', ''],
      ['v1/auth/session/activity', cookie],
    ]) {
      const response = await POST(
        new NextRequest(`${site}/api/backend/${path}`, {
          method: 'POST',
          headers: { origin: 'https://different.example.test', cookie: cookies! },
          body: '{}',
        }),
        contextFor(path!),
      );
      expect(response.status).toBe(403);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('accepts the browser origin when Next has an internal reverse proxy address', async () => {
    vi.stubEnv('API_BASE_URL', 'https://api.example.test');
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(reply({ ...account, access_token: credential })),
    );
    const response = await POST(
      new NextRequest('https://localhost:31892/api/backend/v1/auth/login', {
        method: 'POST',
        headers: { host: 'web.example.test:443', origin: site, 'sec-fetch-site': 'same-origin' },
        body: '{}',
      }),
      contextFor('v1/auth/login'),
    );
    expect(response.ok).toBe(true);
    expect(response.headers.getSetCookie()).toHaveLength(2);
  });

  it('rejects a pending write from a tab that still displays the previous account', async () => {
    vi.stubEnv('API_BASE_URL', 'https://api.example.test');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const response = await POST(
      new NextRequest(`${site}/api/backend/v1/auth/session/activity`, {
        method: 'POST',
        headers: { origin: site, cookie, [SESSION_ID_HEADER]: 'previous-session' },
      }),
      contextFor('v1/auth/session/activity'),
    );
    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('exchanges a legacy credential only after the backend authenticates it', async () => {
    vi.stubEnv('API_BASE_URL', 'https://api.example.test');
    const fetchMock = vi.fn().mockResolvedValue(reply(account));
    vi.stubGlobal('fetch', fetchMock);
    const migrate = (priorCookie?: string) =>
      POST(
        new NextRequest(`${site}/api/backend/v1/auth/session/migrate`, {
          method: 'POST',
          headers: {
            origin: site,
            authorization: `Bearer ${credential}`,
            ...(priorCookie ? { cookie: priorCookie } : {}),
          },
        }),
        contextFor('v1/auth/session/migrate'),
      );
    const success = await migrate();
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe('https://api.example.test/v1/me');
    expect(init.method).toBe('GET');
    expect(init.headers.get('authorization')).toBe(`Bearer ${credential}`);
    expect(success.headers.getSetCookie()).toHaveLength(2);
    expect((await migrate(`${selector}=${credentialId}`)).status).toBe(401);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('expires only the selected credential on logout and revokes it at the backend', async () => {
    vi.stubEnv('API_BASE_URL', 'https://api.example.test');
    const fetchMock = vi.fn().mockResolvedValue(reply({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    const response = await POST(
      new NextRequest(`${site}/api/backend/v1/auth/logout`, {
        method: 'POST',
        headers: { origin: site, cookie, [SESSION_ID_HEADER]: credentialId },
      }),
      contextFor('v1/auth/logout'),
    );
    expect(response.headers.getSetCookie()).toEqual([
      expect.stringContaining(`${selector}_${credentialId}=; Path=/; Max-Age=0`),
    ]);
    expect(fetchMock).not.toHaveBeenCalled();
    await (vi.mocked(after).mock.calls[0]![0] as () => Promise<void>)();
    expect(fetchMock.mock.calls[0]![1].headers.get('authorization')).toBe(`Bearer ${credential}`);
  });

  it('returns a successful save before running authenticated slot work after the response', async () => {
    const secret = 'portal-login-proxy-secret-for-tests';
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    vi.stubEnv('API_BASE_URL', 'https://api.example.test');
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('PORTAL_LOGIN_PROXY_SECRET', secret);
    const fetchMock = vi
      .fn()
      .mockImplementation(async () => Response.json({ data: { holidays: [], remaining: 0 } }));
    vi.stubGlobal('fetch', fetchMock);
    const response = await POST(
      new NextRequest('https://web.example.test/api/backend/v1/clinics/clinic-1/holidays', {
        method: 'POST',
        headers: {
          authorization: 'Bearer test-token',
          'x-request-id': 'req_slots',
          'x-vercel-forwarded-for': '192.0.2.11',
        },
        body: '{}',
      }),
      { params: Promise.resolve({ path: ['v1', 'clinics', 'clinic-1', 'holidays'] }) },
    );
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledOnce();
    const callback = vi.mocked(after).mock.calls.at(-1)?.[0] as () => Promise<void>;
    expect(callback).toBeTypeOf('function');
    clock.mockReturnValue(1_800_000_061_000);
    await callback();
    expect(fetchMock).toHaveBeenLastCalledWith(
      'https://api.example.test/v1/clinics/clinic-1/slot-reconciliation/run',
      expect.objectContaining({ method: 'POST', body: '{}' }),
    );
    const headers = fetchMock.mock.calls.at(-1)?.[1].headers as Headers;
    expect(headers.get('authorization')).toBe('Bearer test-token');
    expect(headers.get('content-type')).toBe('application/json');
    expect(verifyRequestSource(headers.get(REQUEST_SOURCE_HEADER)!, 'req_slots', secret)).toBe(
      '192.0.2.11',
    );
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
    const fetchMock = vi
      .fn()
      .mockResolvedValue(Response.json({ data: { booking_rules_confirmed: true } }));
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
