import { apiErrorBodySchema, toApiErrorBody, toApiSuccessBody } from '@vaidya/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiRequestError, apiGet, apiPost, getApiBaseUrl } from '@/lib/api/client';
import { loginWithUsernamePassword } from '@/lib/api/auth';
import { reportBrowserError } from '@/lib/observability/browser-errors';

vi.mock('@/lib/observability/browser-errors', () => ({ reportBrowserError: vi.fn() }));
import {
  getPortalSessionId,
  publishPortalSessionChange,
  SESSION_ID_HEADER,
  setPortalSessionId,
} from '@/lib/portal-session';

describe('api client', () => {
  it('rejects a response from a logged-out session even if the next login has an identical session ID', async () => {
    publishPortalSessionChange('same-session');
    let finish!: (response: Response) => void;
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const result = apiGet('/v1/aba-session');
    const rejected = expect(result).rejects.toMatchObject({ name: 'AbortError' });
    await Promise.resolve();
    await Promise.resolve();
    expect(fetchMock).toHaveBeenCalledOnce();
    publishPortalSessionChange(null);
    publishPortalSessionChange('same-session');
    finish(new Response(JSON.stringify(toApiSuccessBody({ private: 'old-session' }, 'req_old'))));
    await rejected;
  });

  afterEach(() => {
    vi.mocked(reportBrowserError).mockClear();
    setPortalSessionId(null);
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('always uses the same-origin API proxy', () => {
    vi.stubEnv('NEXT_PUBLIC_API_BASE_URL', '');

    expect(getApiBaseUrl()).toBe('/api/backend');
  });

  it('sends cookies to the same-origin proxy with only a non-secret session ID header', async () => {
    setPortalSessionId('clinic-admin-session');
    window.sessionStorage.setItem('vaidya_dev_auth', '{"role":"clinic_admin"}');
    window.sessionStorage.setItem('vaidya_access_token', 'old-bearer-token');
    const fetchMock = vi.fn(async () =>
      Response.json(toApiSuccessBody({ ok: true }, 'req_session')),
    );
    vi.stubGlobal('fetch', fetchMock);

    await apiGet('/v1/me');

    const [url, options] = (fetchMock.mock.calls as unknown as Array<[string, RequestInit]>)[0]!;
    const headers = new Headers(options.headers);
    expect(url).toBe('/api/backend/v1/me');
    expect(options.cache).toBe('no-store');
    expect(options.credentials).toBe('include');
    expect(headers.get(SESSION_ID_HEADER)).toBe('clinic-admin-session');
    expect(headers.has('authorization')).toBe(false);
    expect(headers.has('x-dev-user-role')).toBe(false);
    expect(headers.has('x-dev-user-id')).toBe(false);
    expect(headers.has('x-dev-clinic-id')).toBe(false);
  });

  it('discards a response body if logout or a new login occurs while it is being decoded', async () => {
    setPortalSessionId('first-login');
    let finishBody!: (body: unknown) => void;
    let bodyStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      bodyStarted = resolve;
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () => {
          bodyStarted();
          return new Promise((resolve) => {
            finishBody = resolve;
          });
        },
      }),
    );
    const request = apiGet('/v1/old-account');
    await started;
    setPortalSessionId('replacement-login');
    finishBody(toApiSuccessBody({ private: 'first-account-data' }, 'req_old_account'));
    await expect(request).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('does not resend old credentials after the session changes during a retry delay', async () => {
    vi.useFakeTimers();
    setPortalSessionId('old-login');
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('temporary network failure'));
    vi.stubGlobal('fetch', fetchMock);
    const request = apiGet('/v1/retry-old-account');
    const rejected = expect(request).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(0);
    setPortalSessionId('new-login');
    await vi.advanceTimersByTimeAsync(200);
    await rejected;
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('ignores an old unauthorized response after a new login', async () => {
    setPortalSessionId('old-account');
    let finishResponse!: (response: Response) => void;
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          finishResponse = resolve;
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const request = apiGet('/v1/late-auth-error');
    await Promise.resolve();
    setPortalSessionId('new-account');
    finishResponse({
      ok: false,
      status: 401,
      json: async () => ({
        error: { code: 'UNAUTHORIZED', message: 'Expired', details: {}, request_id: 'req_expired' },
      }),
    } as Response);
    await expect(request).rejects.toMatchObject({ name: 'AbortError' });
    expect(getPortalSessionId()).toBe('new-account');
  });

  it('retries a transient GET network failure once', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('network failure'))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => toApiSuccessBody({ ok: true }, 'req_retry'),
      });
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiGet<{ ok: boolean }>('/v1/retry')).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not start a retry after the last GET consumer cancels', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('network failure'));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    const request = apiGet('/v1/cancel-before-retry', controller.signal);
    await Promise.resolve();
    controller.abort();

    await expect(request).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(500);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('retries a timed-out read once before reporting failure', async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockImplementationOnce((_url: string, init: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true },
          );
        });
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => toApiSuccessBody({ ok: true }, 'req_timeout_retry'),
      });
    vi.stubGlobal('fetch', fetchMock);

    const request = apiGet<{ ok: boolean }>('/v1/timeout-retry');
    await vi.advanceTimersByTimeAsync(20_150);

    await expect(request).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('deduplicates identical GET requests that are already in flight', async () => {
    let releaseResponse: (() => void) | undefined;
    const responseReady = new Promise<void>((resolve) => {
      releaseResponse = resolve;
    });
    const fetchMock = vi.fn(async () => {
      await responseReady;
      return {
        ok: true,
        status: 200,
        json: async () => toApiSuccessBody({ ok: true }, 'req_deduplicated'),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    const first = apiGet('/v1/shared');
    const second = apiGet('/v1/shared');
    releaseResponse?.();

    await expect(Promise.all([first, second])).resolves.toEqual([{ ok: true }, { ok: true }]);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('does not share an in-flight GET across different role or doctor contexts', async () => {
    let releaseResponses: (() => void) | undefined;
    const responsesReady = new Promise<void>((resolve) => {
      releaseResponses = resolve;
    });
    const fetchMock = vi.fn(async () => {
      await responsesReady;
      return {
        ok: true,
        status: 200,
        json: async () => toApiSuccessBody({ ok: true }, 'req_role_scoped'),
      } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);
    setPortalSessionId('clinic-admin-session');
    const adminRequest = apiGet('/v1/role-scoped');
    await Promise.resolve();

    setPortalSessionId('doctor-session');
    const doctorRequest = apiGet('/v1/role-scoped');
    releaseResponses?.();

    await expect(adminRequest).rejects.toMatchObject({ name: 'AbortError' });
    await expect(doctorRequest).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('cancels a GET when its only consumer aborts', async () => {
    let underlyingSignal: AbortSignal | undefined;
    const fetchMock = vi.fn((_url: string, init: RequestInit) => {
      underlyingSignal = init.signal ?? undefined;
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener(
          'abort',
          () => reject(new DOMException('Aborted', 'AbortError')),
          { once: true },
        );
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();

    const request = apiGet('/v1/cancel-single', controller.signal);
    await Promise.resolve();
    controller.abort();

    await expect(request).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(underlyingSignal?.aborted).toBe(true);
  });

  it('keeps a shared GET alive when only one consumer aborts', async () => {
    let releaseResponse: (() => void) | undefined;
    let underlyingSignal: AbortSignal | undefined;
    const responseReady = new Promise<void>((resolve) => {
      releaseResponse = resolve;
    });
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      underlyingSignal = init.signal ?? undefined;
      await responseReady;
      return {
        ok: true,
        status: 200,
        json: async () => toApiSuccessBody({ ok: true }, 'req_shared_partial_abort'),
      } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);
    const firstController = new AbortController();

    const first = apiGet('/v1/shared-cancel', firstController.signal);
    const second = apiGet<{ ok: boolean }>('/v1/shared-cancel');
    await Promise.resolve();
    firstController.abort();

    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    expect(underlyingSignal?.aborted).toBe(false);

    releaseResponse?.();
    await expect(second).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('aborts a shared GET after all consumers abort and lets the next caller start fresh', async () => {
    let firstUnderlyingSignal: AbortSignal | undefined;
    const fetchMock = vi
      .fn()
      .mockImplementationOnce((_url: string, init: RequestInit) => {
        firstUnderlyingSignal = init.signal ?? undefined;
        return new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true },
          );
        });
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => toApiSuccessBody({ version: 'fresh' }, 'req_after_all_abort'),
      });
    vi.stubGlobal('fetch', fetchMock);
    const firstController = new AbortController();
    const secondController = new AbortController();

    const first = apiGet('/v1/all-cancel', firstController.signal);
    const second = apiGet('/v1/all-cancel', secondController.signal);
    await Promise.resolve();
    firstController.abort();

    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    expect(firstUnderlyingSignal?.aborted).toBe(false);

    secondController.abort();
    await expect(second).rejects.toMatchObject({ name: 'AbortError' });
    expect(firstUnderlyingSignal?.aborted).toBe(true);

    await expect(apiGet('/v1/all-cancel')).resolves.toEqual({ version: 'fresh' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not let an older read discard a newer post-mutation in-flight read', async () => {
    let releaseFirstRead: (() => void) | undefined;
    let releaseSecondRead: (() => void) | undefined;
    const firstReadReady = new Promise<void>((resolve) => {
      releaseFirstRead = resolve;
    });
    const secondReadReady = new Promise<void>((resolve) => {
      releaseSecondRead = resolve;
    });
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(async () => {
        await firstReadReady;
        return {
          ok: true,
          status: 200,
          json: async () => toApiSuccessBody({ version: 'old' }, 'req_old_read'),
        };
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => toApiSuccessBody({ saved: true }, 'req_mutation'),
      })
      .mockImplementationOnce(async () => {
        await secondReadReady;
        return {
          ok: true,
          status: 200,
          json: async () => toApiSuccessBody({ version: 'new' }, 'req_new_read'),
        };
      });
    vi.stubGlobal('fetch', fetchMock);

    const oldRead = apiGet<{ version: string }>('/v1/resource');
    await apiPost('/v1/resource', { value: true });
    const newRead = apiGet<{ version: string }>('/v1/resource');

    releaseFirstRead?.();
    await expect(oldRead).resolves.toEqual({ version: 'old' });
    const deduplicatedRead = apiGet<{ version: string }>('/v1/resource');
    expect(fetchMock).toHaveBeenCalledTimes(3);

    releaseSecondRead?.();
    await expect(Promise.all([newRead, deduplicatedRead])).resolves.toEqual([
      { version: 'new' },
      { version: 'new' },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('does not retry a failed mutation that might already have been applied', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('network failure'));
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiPost('/v1/save', { value: true })).rejects.toBeInstanceOf(ApiRequestError);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(reportBrowserError).toHaveBeenCalledOnce();
    expect(reportBrowserError).toHaveBeenCalledWith(
      'api_failure',
      expect.any(TypeError),
      expect.objectContaining({ endpoint: '/v1/save', statusCode: 0, method: 'POST' }),
    );
  });

  it('retries an explicitly repeatable mutation after a transient service failure', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
        headers: new Headers({ 'retry-after': '0' }),
        json: async () => null,
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => toApiSuccessBody({ access_token: 'token' }, 'req_login_retry'),
      });
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      apiPost<{ access_token: string }>(
        '/v1/auth/login',
        { username: 'admin', password: 'secret' },
        { retryTransient: true },
      ),
    ).resolves.toEqual({ access_token: 'token' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('throws ApiRequestError with standard API error message', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      json: async () =>
        apiErrorBodySchema.parse({
          error: {
            code: 'UNAUTHORIZED',
            message: 'Authentication is required.',
            details: {},
            request_id: 'req_unauth',
          },
        }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiGet('/v1/me')).rejects.toBeInstanceOf(ApiRequestError);
    await expect(apiGet('/v1/me')).rejects.toMatchObject({
      apiError: {
        code: 'UNAUTHORIZED',
        message: 'Authentication is required.',
      },
    });
    expect(reportBrowserError).not.toHaveBeenCalled();
  });

  it('surfaces the password login wait time without retrying a 429', async () => {
    const message = 'Too many sign-in attempts. Try again in 42 seconds.';
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        Response.json(
          toApiErrorBody('RATE_LIMITED', message, 'req_limit', { retry_after_seconds: 42 }),
          { status: 429, headers: { 'retry-after': '42' } },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      loginWithUsernamePassword('admin', 'test-password', 'clinic_admin'),
    ).rejects.toMatchObject({
      apiError: { code: 'RATE_LIMITED', message, details: { retry_after_seconds: 42 } },
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('does not expose a structured server error message or details', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error',
      json: async () =>
        apiErrorBodySchema.parse({
          error: {
            code: 'INTERNAL_ERROR',
            message:
              '(EMAXCONNSESSION) max clients reached in session mode - max clients are limited to pool_size: 15',
            details: { database_host: 'private-database-host' },
            request_id: 'req_database_pool',
          },
        }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiPost('/v1/auth/login', {})).rejects.toMatchObject({
      apiError: {
        code: 'INTERNAL_ERROR',
        message: 'The service is temporarily unavailable. Please try again shortly.',
        requestId: 'req_database_pool',
        details: {},
      },
    });
  });

  it.each([
    {
      reason: 'sender_missing',
      message: 'Email sender is not configured. Please contact support.',
    },
    {
      reason: 'authentication_failed',
      message: 'Email service authentication failed. Please contact support.',
    },
  ])(
    'keeps the allowlisted email $reason actionable without trusting the upstream message',
    async ({ reason, message }) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(
              JSON.stringify({
                error: {
                  code: 'PROVIDER_FAILURE',
                  message: 'Unsafe upstream secret',
                  details: {
                    channel: 'email',
                    provider: 'brevo',
                    reason,
                    api_key: 'private-key',
                    provider_response: 'private diagnostic',
                  },
                  request_id: 'req_email_failure',
                },
              }),
              { status: 502 },
            ),
        ),
      );
      const failure = await apiPost('/v1/auth/send-verification-code', {}).catch(
        (error: unknown) => error,
      );
      expect(failure).toBeInstanceOf(ApiRequestError);
      expect((failure as ApiRequestError).apiError).toEqual({
        code: 'PROVIDER_FAILURE',
        message,
        requestId: 'req_email_failure',
        details: { channel: 'email', provider: 'brevo', reason },
      });
      expect(JSON.stringify(failure)).not.toContain('Unsafe upstream secret');
      expect(JSON.stringify(failure)).not.toContain('private-key');
      expect(JSON.stringify(failure)).not.toContain('private diagnostic');
    },
  );

  it('retains an allowlisted email provider status while stripping unrelated fields', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: {
                code: 'PROVIDER_FAILURE',
                message: 'Unsafe provider response',
                details: {
                  channel: 'email',
                  provider: 'brevo',
                  reason: 'authentication_failed',
                  httpStatus: 401,
                  url: 'private-url',
                },
                request_id: 'req_email_status',
              },
            }),
            { status: 502 },
          ),
      ),
    );
    await expect(apiPost('/v1/auth/send-verification-code', {})).rejects.toMatchObject({
      apiError: {
        code: 'PROVIDER_FAILURE',
        message: 'Email service authentication failed. Please contact support.',
        details: {
          channel: 'email',
          provider: 'brevo',
          reason: 'authentication_failed',
          httpStatus: 401,
        },
        requestId: 'req_email_status',
      },
    });
  });

  it.each([
    {
      reason: 'configuration_missing',
      uncertain: false,
      message: 'Voice agent deployment is not configured. Please contact support.',
    },
    {
      reason: 'timeout',
      uncertain: true,
      message:
        'The voice agent change could not be confirmed. Please check its status before retrying.',
    },
    {
      reason: 'persistence_failed',
      uncertain: true,
      message:
        'The voice agent change could not be fully saved. Please check its status before retrying.',
    },
  ])(
    'keeps a safe voice agent $reason actionable while discarding the Sarvam response',
    async ({ reason, uncertain, message }) => {
      const fetchMock = vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: {
                code: 'PROVIDER_FAILURE',
                message: 'PRIVATE_RESPONSE_MESSAGE',
                request_id: 'req_sarvam_safe',
                details: {
                  provider: 'sarvam_deployment',
                  reason,
                  outcomeUncertain: uncertain,
                  retryable: false,
                  created_by: 'api-key:PRIVATE_API_KEY',
                  updated_by: 'api-key:PRIVATE_API_KEY',
                  phone: 'PRIVATE_PHONE',
                  response: { deployment_id: 'PRIVATE_DEPLOYMENT_ID', api_key: 'PRIVATE_API_KEY' },
                },
              },
            }),
            { status: 502 },
          ),
      );
      vi.stubGlobal('fetch', fetchMock);
      const failure = await apiPost('/v1/clinics/clinic-1/settings', { agent_enabled: true }).catch(
        (error: unknown) => error,
      );
      expect(failure).toBeInstanceOf(ApiRequestError);
      expect((failure as ApiRequestError).apiError).toEqual({
        code: 'PROVIDER_FAILURE',
        message,
        requestId: 'req_sarvam_safe',
        details: {
          provider: 'sarvam_deployment',
          reason,
          outcomeUncertain: uncertain,
          retryable: false,
        },
      });
      expect(JSON.stringify(failure)).not.toContain('PRIVATE_');
      expect(fetchMock).toHaveBeenCalledOnce();
    },
  );

  it.each([
    { code: 'PROVIDER_FAILURE', provider: 'sarvam', reason: 'timeout', outcomeUncertain: true },
    {
      code: 'PROVIDER_FAILURE',
      provider: 'sarvam_deployment',
      reason: 'PRIVATE_UNKNOWN_REASON',
      outcomeUncertain: true,
    },
    {
      code: 'PROVIDER_FAILURE',
      provider: 'sarvam_deployment',
      reason: 'timeout',
      outcomeUncertain: 'true',
    },
    {
      code: 'INTERNAL_ERROR',
      provider: 'sarvam_deployment',
      reason: 'timeout',
      outcomeUncertain: true,
    },
  ])('keeps unsupported voice-agent diagnostics masked: %j', async ({ code, ...details }) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: {
                code,
                message: 'PRIVATE_RESPONSE_MESSAGE',
                details: { ...details, created_by: 'PRIVATE_API_KEY' },
                request_id: 'req_sarvam_masked',
              },
            }),
            { status: 502 },
          ),
      ),
    );
    await expect(
      apiPost('/v1/clinics/clinic-1/settings', { agent_enabled: true }),
    ).rejects.toMatchObject({
      apiError: {
        code,
        message: 'The service is temporarily unavailable. Please try again shortly.',
        details: {},
        requestId: 'req_sarvam_masked',
      },
    });
  });

  it.each([
    {
      code: 'PROVIDER_FAILURE',
      details: { channel: 'email', provider: 'brevo', reason: 'unknown_reason' },
    },
    {
      code: 'PROVIDER_FAILURE',
      details: { channel: 'database', provider: 'brevo', reason: 'sender_missing' },
    },
    {
      code: 'PROVIDER_FAILURE',
      details: { channel: 'email', provider: 'unknown', reason: 'sender_missing' },
    },
    { code: 'PROVIDER_FAILURE', details: { public: true, message: 'Unsafe secret' } },
    {
      code: 'INTERNAL_ERROR',
      details: { channel: 'email', provider: 'brevo', reason: 'sender_missing' },
    },
  ])(
    'continues masking unsupported or unrelated server failures: %j',
    async ({ code, details }) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(
              JSON.stringify({
                error: {
                  code,
                  message: 'Unsafe upstream secret',
                  details,
                  request_id: 'req_masked_email',
                },
              }),
              { status: 502 },
            ),
        ),
      );
      await expect(apiPost('/v1/auth/send-verification-code', {})).rejects.toMatchObject({
        apiError: {
          code,
          message: 'The service is temporarily unavailable. Please try again shortly.',
          details: {},
          requestId: 'req_masked_email',
        },
      });
    },
  );

  it('sanitizes malformed server errors while retaining available diagnostics', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: false,
      status: 500,
      statusText: '(EMAXCONNSESSION) max clients reached',
      headers: new Headers({ 'x-request-id': 'req_response_header' }),
      json: async () => ({
        error: {
          code: 'DATABASE_CONNECTION_EXHAUSTED',
          message: '(EMAXCONNSESSION) max clients reached',
          details: 'invalid-details-shape',
        },
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(apiPost('/v1/auth/login', {})).rejects.toMatchObject({
      apiError: {
        code: 'DATABASE_CONNECTION_EXHAUSTED',
        message: 'The service is temporarily unavailable. Please try again shortly.',
        requestId: 'req_response_header',
        details: {},
      },
    });
  });

  it('does not expose a configured upstream API URL to the browser', () => {
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        ...originalLocation,
        hostname: '172.31.19.151',
      },
    });

    expect(getApiBaseUrl()).toBe('/api/backend');

    Object.defineProperty(window, 'location', {
      configurable: true,
      value: originalLocation,
    });
  });
});
