import {
  apiErrorBodySchema,
  createRequestId,
  REQUEST_ID_HEADER,
  toApiErrorBody,
} from '@vaidya/shared';
import {
  normalizeClientIp,
  REQUEST_SOURCE_HEADER,
  signRequestSource,
  VERCEL_CLIENT_IP_HEADER,
} from '@vaidya/shared/server/request-source';
import { after, type NextRequest } from 'next/server';
import { safeTelemetryEndpoint } from '@/lib/observability/browser-event';
import { flushAllLogs, webLogger, withLogContext } from '@/lib/observability/server-logger';
import { SESSION_ID_HEADER } from '@/lib/portal-session';
import { isPortalToken, portalCookies, portalSessionId } from '@/lib/server/portal-cookies';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

const LOCAL_API_BASE_URL = 'http://127.0.0.1:3000';
// Finish before the browser client's 20-second timeout so it receives a
// structured response instead of reporting a generic network failure.
const UPSTREAM_TIMEOUT_MS = 18_000;
const VERCEL_AUTOMATION_HEADER = 'x-vercel-protection-bypass';
const VERCEL_ACCESS_HEADERS = [VERCEL_AUTOMATION_HEADER, 'x-vercel-set-bypass-cookie'] as const;
const REQUEST_HEADERS_TO_REMOVE = [
  'connection',
  'content-length',
  'cookie',
  'host',
  'keep-alive',
  'transfer-encoding',
  ...VERCEL_ACCESS_HEADERS,
  REQUEST_SOURCE_HEADER,
  SESSION_ID_HEADER,
  'x-dev-user-id',
  'x-dev-user-role',
  'x-dev-clinic-id',
  'x-dev-doctor-id',
] as const;
const RESPONSE_HEADERS_TO_REMOVE = [
  'access-control-allow-credentials',
  'access-control-allow-origin',
  'connection',
  'content-encoding',
  'content-length',
  'keep-alive',
  ...VERCEL_ACCESS_HEADERS,
  REQUEST_SOURCE_HEADER,
  'set-cookie',
  'transfer-encoding',
] as const;

type RouteContext = {
  params: Promise<{ path: string[] }>;
};

function errorResponse(message: string, requestId: string, status = 503): Response {
  return Response.json(toApiErrorBody('INTERNAL_ERROR', message, requestId), {
    status,
    headers: {
      [REQUEST_ID_HEADER]: requestId,
      'cache-control': 'no-store, private',
      'retry-after': '1',
    },
  });
}

function authError(status: 401 | 403, requestId: string): Response {
  const code = status === 401 ? 'UNAUTHORIZED' : 'FORBIDDEN';
  const message =
    status === 401 ? 'Sign in to continue.' : 'This request must come from the Vaidhyaa portal.';
  return Response.json(toApiErrorBody(code, message, requestId), {
    status,
    headers: { [REQUEST_ID_HEADER]: requestId, 'cache-control': 'no-store, private' },
  });
}

async function isUpstreamAccessChallenge(
  response: Response,
  url: URL,
  isLogin: boolean,
): Promise<boolean> {
  if (response.status === 401) {
    const payload: unknown = await response
      .clone()
      .json()
      .catch(() => null);
    const protection = (payload as { protection?: { vercel_auth_enabled?: boolean } } | null)
      ?.protection;
    return (
      protection?.vercel_auth_enabled === true ||
      (isLogin && !apiErrorBodySchema.safeParse(payload).success)
    );
  }

  const location = response.headers.get('location');
  if (response.status < 300 || response.status >= 400 || !location) return false;
  try {
    const destination = new URL(location, url);
    return destination.origin === 'https://vercel.com' && destination.pathname === '/sso-api';
  } catch {
    return false;
  }
}

function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  const site = request.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') return false;
  if (!origin) return site === 'same-origin';
  // Next may use its internal listen port for nextUrl behind a reverse proxy.
  const host = request.headers.get('host') ?? request.nextUrl.host;
  const protocol = isVercelRuntime() ? 'https:' : request.nextUrl.protocol;
  try {
    return origin === new URL(`${protocol}//${host}`).origin;
  } catch {
    return false;
  }
}

function signOutResponse(requestId: string) {
  return Response.json(
    { data: { ok: true }, meta: { request_id: requestId } },
    {
      headers: { [REQUEST_ID_HEADER]: requestId, 'cache-control': 'no-store, private' },
    },
  );
}

// Only use this for a credential the upstream already issued or authenticated.
// The browser gets the clinic scope needed for navigation, without the token.
function portalSessionData(data: Record<string, unknown>, token: string) {
  const { access_token: _credential, ...session } = data;
  try {
    const scope = JSON.parse(Buffer.from(token.split('.')[0]!, 'base64url').toString()) as {
      sub?: string;
      clinicId?: string;
      clinicRole?: string;
    };
    const user = session.user as { id?: unknown } | undefined;
    if (
      scope.sub === user?.id &&
      typeof scope.clinicId === 'string' &&
      (scope.clinicRole === 'clinic_admin' || scope.clinicRole === 'doctor')
    ) {
      session.session_clinic = { clinic_id: scope.clinicId, role: scope.clinicRole };
    }
  } catch {
    // Legacy unscoped sessions can still resolve an unambiguous membership.
  }
  return { ...session, session_id: portalSessionId(token) };
}

function isVercelRuntime(): boolean {
  return Boolean(process.env.VERCEL || process.env.VERCEL_ENV || process.env.VERCEL_URL);
}

function isLoopbackUrl(value: string): boolean {
  try {
    const parsedHostname = new URL(value).hostname.toLowerCase();
    const hostname = parsedHostname.endsWith('.') ? parsedHostname.slice(0, -1) : parsedHostname;
    return (
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      /^127(?:\.\d{1,3}){3}$/.test(hostname) ||
      hostname === '0.0.0.0' ||
      hostname === '[::]' ||
      hostname === '[::1]'
    );
  } catch {
    return false;
  }
}

function isSupportedHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password
    );
  } catch {
    return false;
  }
}

function getUpstreamBaseUrl(): string | null {
  const configured = process.env.API_BASE_URL?.trim();

  if (configured) {
    if (!isSupportedHttpUrl(configured) || (isVercelRuntime() && isLoopbackUrl(configured))) {
      return null;
    }
    return configured.replace(/\/+$/, '');
  }

  // A Vercel function's loopback interface is not the API running on a
  // developer's computer (or on another server). Failing before fetch keeps a
  // missing deployment setting from turning into a slow connection timeout.
  if (isVercelRuntime()) {
    return null;
  }

  // The repository runs the web and API processes on the same host by default.
  // This remains valid for `next start`, where NODE_ENV is always production.
  return LOCAL_API_BASE_URL;
}

async function forwardRequest(
  request: NextRequest,
  context: RouteContext,
  requestId: string,
): Promise<Response> {
  const { path } = await context.params;
  if (path.some((segment) => segment === '.' || segment === '..' || /[\\/]/.test(segment))) {
    return errorResponse('Invalid API path.', requestId, 400);
  }
  const route = path.join('/').replace(/\/+$/, '');
  const isMe = request.method === 'GET' && route === 'v1/me';
  const isPost = request.method === 'POST';
  const isLogin =
    isPost &&
    (route === 'v1/auth/login' ||
      route === 'v1/auth/verify-otp' ||
      route === 'v1/auth/change-temporary-password');
  const isMigration = isPost && route === 'v1/auth/session/migrate';
  const isLogout = isPost && route === 'v1/auth/logout';
  const canHaveBody = request.method !== 'GET' && request.method !== 'HEAD';
  const onVercel = isVercelRuntime();
  const secure = request.nextUrl.protocol === 'https:' || onVercel || !isLoopbackUrl(request.url);
  const cookies = portalCookies(request, secure);
  const cookieSession = cookies.current;
  const callerAuthorization = request.headers.get('authorization');
  const expectedSession = request.headers.get(SESSION_ID_HEADER);

  if (
    (isLogin ||
      isMigration ||
      (canHaveBody && cookieSession) ||
      (isLogout && !callerAuthorization)) &&
    !isSameOrigin(request)
  ) {
    return authError(403, requestId);
  }
  if (isLogout && !cookieSession && !callerAuthorization) return signOutResponse(requestId);
  if (
    (!isMe &&
      !isLogin &&
      !isMigration &&
      expectedSession &&
      expectedSession !== cookieSession?.id) ||
    (isMe && !cookieSession && !callerAuthorization)
  ) {
    return authError(401, requestId);
  }
  const migrationToken = isMigration ? callerAuthorization?.slice('Bearer '.length) : undefined;
  if (
    isMigration &&
    (cookies.hasSelection ||
      !callerAuthorization?.startsWith('Bearer ') ||
      !isPortalToken(migrationToken))
  ) {
    return authError(401, requestId);
  }

  const browserLogout = isLogout && cookieSession ? signOutResponse(requestId) : null;
  if (browserLogout) cookies.expire(browserLogout.headers);
  const upstreamBaseUrl = getUpstreamBaseUrl();

  if (!upstreamBaseUrl) {
    webLogger.error('API proxy has no usable server-only API_BASE_URL setting.', {
      event: 'configuration_error',
    });
    return (
      browserLogout ??
      errorResponse('The service is temporarily unavailable. Please contact support.', requestId)
    );
  }

  const encodedPath = isMigration
    ? 'v1/me'
    : path.map((segment) => encodeURIComponent(segment)).join('/');
  let upstreamUrl: URL;

  try {
    upstreamUrl = new URL(`${upstreamBaseUrl}/${encodedPath}${request.nextUrl.search}`);
  } catch {
    webLogger.error('API proxy received an invalid API_BASE_URL.', {
      event: 'configuration_error',
    });
    return (
      browserLogout ??
      errorResponse('The service is temporarily unavailable. Please contact support.', requestId)
    );
  }

  if (upstreamUrl.origin === request.nextUrl.origin) {
    webLogger.error('API proxy rejected an upstream URL that points back to the web application.', {
      event: 'configuration_error',
    });
    return (
      browserLogout ??
      errorResponse('The service is temporarily unavailable. Please contact support.', requestId)
    );
  }

  const headers = new Headers(request.headers);
  for (const header of REQUEST_HEADERS_TO_REMOVE) {
    headers.delete(header);
  }
  headers.set(REQUEST_ID_HEADER, requestId);
  headers.set('x-forwarded-host', request.nextUrl.host);
  headers.set('x-forwarded-proto', request.nextUrl.protocol.replace(':', ''));
  if (isLogin) headers.delete('authorization');
  else if (cookieSession) headers.set('authorization', `Bearer ${cookieSession.token}`);

  const proxySecret = process.env.PORTAL_LOGIN_PROXY_SECRET?.trim();
  const clientIp = onVercel
    ? normalizeClientIp(
        request.headers.get(VERCEL_CLIENT_IP_HEADER) ?? request.headers.get('x-forwarded-for'),
      )
    : null;
  if (
    onVercel &&
    (!clientIp || !proxySecret || proxySecret.length < 32 || upstreamUrl.protocol !== 'https:')
  ) {
    webLogger.error('API proxy requires a trusted client IP and HTTPS configuration.', {
      event: 'configuration_error',
    });
    return (
      browserLogout ??
      errorResponse('The service is temporarily unavailable. Please try again shortly.', requestId)
    );
  }

  for (const name of VERCEL_ACCESS_HEADERS) {
    if (upstreamUrl.searchParams.has(name)) upstreamUrl.searchParams.delete(name);
  }
  if (process.env.VERCEL_ENV === 'preview' && /^\/(?:v1|internal)\//.test(upstreamUrl.pathname)) {
    const secret = process.env.API_VERCEL_AUTOMATION_SECRET?.trim();
    if (secret && !/^[!-~]+$/.test(secret)) {
      webLogger.error('API_VERCEL_AUTOMATION_SECRET is invalid.', { event: 'configuration_error' });
      return (
        browserLogout ??
        errorResponse('The service is temporarily unavailable. Please contact support.', requestId)
      );
    }
    if (secret) headers.set(VERCEL_AUTOMATION_HEADER, secret);
  }

  const setRequestSource = (outgoing: Headers) => {
    if (clientIp && proxySecret) {
      outgoing.set(REQUEST_SOURCE_HEADER, signRequestSource(clientIp, requestId, proxySecret));
    }
  };

  if (browserLogout) {
    after(async () => {
      try {
        setRequestSource(headers);
        const result = await fetch(upstreamUrl, {
          method: 'POST',
          headers,
          cache: 'no-store',
          redirect: 'manual',
          signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        });
        if (!result.ok && result.status !== 401) {
          webLogger.warn('Portal session revocation failed.', { status_code: result.status });
        }
      } catch {
        webLogger.warn('Portal session revocation could not reach the API.');
      } finally {
        await flushAllLogs();
      }
    });
    return browserLogout;
  }

  try {
    const upstreamRequest: RequestInit = {
      method: isMigration ? 'GET' : request.method,
      headers,
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    };
    if (canHaveBody && !isMigration) {
      upstreamRequest.body = await request.arrayBuffer();
    }

    setRequestSource(headers);
    const upstreamResponse = await fetch(upstreamUrl, upstreamRequest);
    if (await isUpstreamAccessChallenge(upstreamResponse, upstreamUrl, isLogin)) {
      webLogger.error('API deployment rejected the web proxy before it returned an API response.', {
        event: 'upstream_access_denied',
        upstream_host: upstreamUrl.hostname,
        status_code: upstreamResponse.status,
        automation_access_configured: headers.has(VERCEL_AUTOMATION_HEADER),
      });
      await upstreamResponse.body?.cancel().catch(() => undefined);
      return errorResponse('The portal could not access the API deployment.', requestId, 502);
    }
    // The settings write commits a durable job. Run it after returning the save response,
    // using Next's request-lifetime support instead of an untracked fire-and-forget promise.
    const clinicIndex = path.indexOf('clinics');
    const clinicId = clinicIndex >= 0 ? path[clinicIndex + 1] : undefined;
    const resource = clinicIndex >= 0 ? path[clinicIndex + 2] : undefined;
    if (
      upstreamResponse.ok &&
      canHaveBody &&
      clinicId &&
      [
        'hours',
        'holidays',
        'doctor-schedules',
        'doctors',
        'doctor-services',
        'booking-rules',
        'slot-reconciliation',
      ].includes(resource ?? '') &&
      !path.includes('preview') &&
      !(resource === 'booking-rules' && path.at(-1) === 'confirm')
    ) {
      after(async () => {
        try {
          const deadline = Date.now() + 260_000;
          const jobHeaders = new Headers(headers);
          jobHeaders.set('content-type', 'application/json');
          do {
            setRequestSource(jobHeaders);
            const jobResponse = await fetch(
              `${upstreamBaseUrl}/v1/clinics/${encodeURIComponent(clinicId)}/slot-reconciliation/run`,
              {
                method: 'POST',
                headers: jobHeaders,
                body: '{}',
                cache: 'no-store',
                redirect: 'manual',
                signal: AbortSignal.timeout(Math.max(1_000, deadline - Date.now())),
              },
            );
            if (!jobResponse.ok)
              webLogger.error('Slot background runner failed.', {
                event: 'background_job_failure',
                status_code: jobResponse.status,
              });
            if (!jobResponse.ok) break;
            const result = (await jobResponse.json()) as {
              data?: { remaining?: number; failed?: number };
            };
            if (result.data?.failed) {
              webLogger.error(
                'Slot background update failed. Retry is available in Booking rules.',
                {
                  event: 'background_job_failure',
                  failed: result.data.failed,
                },
              );
              break;
            }
            if (!result.data?.remaining || Date.now() + 10_000 >= deadline) break;
            await new Promise((resolve) => setTimeout(resolve, 10_000));
          } while (Date.now() < deadline);
        } catch (error) {
          // The committed outbox job remains pending and is recovered by the worker/cron.
          webLogger.error('Slot background runner interrupted; durable job retained.', {
            event: 'background_job_failure',
            error,
          });
        } finally {
          await flushAllLogs();
        }
      });
    }
    const responseHeaders = new Headers(upstreamResponse.headers);
    for (const header of RESPONSE_HEADERS_TO_REMOVE) {
      responseHeaders.delete(header);
    }
    responseHeaders.set(REQUEST_ID_HEADER, requestId);
    responseHeaders.set('cache-control', 'no-store, private');
    if (upstreamResponse.ok && (isLogin || isMigration || (isMe && cookieSession))) {
      const envelope = (await upstreamResponse.json()) as {
        data?: Record<string, unknown>;
        meta?: unknown;
      };
      const token = isLogin
        ? envelope.data?.access_token
        : (migrationToken ?? cookieSession?.token);
      if (!envelope.data?.user || !isPortalToken(token)) {
        return errorResponse('Sign-in could not be completed. Please try again.', requestId);
      }
      if (isLogin || isMigration) cookies.establish(responseHeaders, token);
      return Response.json(
        { data: portalSessionData(envelope.data, token), meta: envelope.meta },
        { status: upstreamResponse.status, headers: responseHeaders },
      );
    }
    if (
      upstreamResponse.ok &&
      request.method === 'DELETE' &&
      /^v1\/clinics\/[^/]+\/settings\/account$/.test(route)
    ) {
      cookies.expire(responseHeaders);
    }
    if (
      (upstreamResponse.status === 408 ||
        upstreamResponse.status === 425 ||
        upstreamResponse.status === 429 ||
        upstreamResponse.status >= 500) &&
      !responseHeaders.has('retry-after')
    ) {
      responseHeaders.set('retry-after', '1');
    }

    return new Response(await upstreamResponse.arrayBuffer(), {
      status: upstreamResponse.status,
      statusText: upstreamResponse.statusText,
      headers: responseHeaders,
    });
  } catch (error) {
    webLogger.error('API proxy could not reach the upstream service.', {
      event: 'upstream_request_failure',
      error,
    });
    return errorResponse(
      'The service is temporarily unavailable. Please try again shortly.',
      requestId,
    );
  }
}

async function proxyRequest(request: NextRequest, context: RouteContext): Promise<Response> {
  const suppliedId = request.headers.get(REQUEST_ID_HEADER);
  const requestId =
    suppliedId && /^[a-zA-Z0-9_-]{1,100}$/.test(suppliedId) ? suppliedId : createRequestId();
  const startedAt = performance.now();
  return withLogContext(
    {
      request_id: requestId,
      endpoint: safeTelemetryEndpoint(request.nextUrl.pathname),
      method: request.method,
    },
    async () => {
      const response = await forwardRequest(request, context, requestId);
      const attributes = {
        event: 'api_proxy_response',
        status_code: response.status,
        execution_time: Math.round(performance.now() - startedAt),
      };
      // Backend failures are logged there with their cause; this record describes
      // the separate proxy response and keeps the same request ID for correlation.
      if (response.status >= 500) webLogger.error('API proxy response completed', attributes);
      else if (response.status >= 400) webLogger.warn('API proxy response completed', attributes);
      else webLogger.info('API proxy response completed', attributes);
      return response;
    },
  );
}

export const GET = proxyRequest;
export const HEAD = proxyRequest;
export const POST = proxyRequest;
export const PUT = proxyRequest;
export const PATCH = proxyRequest;
export const DELETE = proxyRequest;
