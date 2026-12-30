import { createHash } from 'node:crypto';
import { createRequestId, REQUEST_ID_HEADER, toApiErrorBody } from '@vaidya/shared';
import { normalizeClientIp, VERCEL_CLIENT_IP_HEADER } from '@vaidya/shared/server/request-source';
import {
  BROWSER_ERROR_EVENTS,
  safeBrowserErrorName,
  safeBrowserStack,
  safeErrorDigest,
  safeTelemetryEndpoint,
  safeTelemetryRequestId,
  type BrowserErrorEventName,
} from '@/lib/observability/browser-event';
import { browserLogger, withLogContext } from '@/lib/observability/server-logger';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 15;

const MAX_BODY_BYTES = 8_192;
const MAX_BUCKETS = 1_000;
const MAX_EVENTS_PER_SECOND = 2;
const MAX_EVENTS_PER_ADDRESS = 20;
const MAX_EVENTS_PER_INSTANCE = 500;
const buckets = new Map<
  string,
  {
    minuteStartedAt: number;
    minuteCount: number;
    secondStartedAt: number;
    secondCount: number;
  }
>();
let totalPeriod = 0;
let totalCount = 0;

const MESSAGES: Record<BrowserErrorEventName, string> = {
  javascript_error: 'Unhandled browser JavaScript exception',
  unhandled_rejection: 'Unhandled browser promise rejection',
  api_failure: 'Browser API request failed after retries',
  render_error: 'Browser rendering failed',
};

function response(status: number, requestId: string) {
  return new Response(null, {
    status,
    headers: { 'cache-control': 'no-store', [REQUEST_ID_HEADER]: requestId },
  });
}

function claimEvent(request: Request): number {
  const now = Date.now();
  if (now - totalPeriod >= 60_000) {
    totalPeriod = now;
    totalCount = 0;
    for (const [key, bucket] of buckets) {
      if (now - Math.max(bucket.minuteStartedAt, bucket.secondStartedAt) >= 60_000) {
        buckets.delete(key);
      }
    }
  }
  const secondsUntil = (end: number) => Math.max(1, Math.ceil((end - now) / 1_000));
  if (totalCount >= MAX_EVENTS_PER_INSTANCE) return secondsUntil(totalPeriod + 60_000);

  const onVercel = process.env.VERCEL || process.env.VERCEL_ENV || process.env.VERCEL_URL;
  const address =
    (onVercel &&
      normalizeClientIp(
        request.headers.get(VERCEL_CLIENT_IP_HEADER) ?? request.headers.get('x-forwarded-for'),
      )) ||
    'unknown';
  const key = createHash('sha256').update(address).digest('hex').slice(0, 24);
  const current = buckets.get(key);
  if (!current && buckets.size >= MAX_BUCKETS) return secondsUntil(totalPeriod + 60_000);
  const bucket = current ?? {
    minuteStartedAt: now,
    minuteCount: 0,
    secondStartedAt: now,
    secondCount: 0,
  };
  if (now - bucket.minuteStartedAt >= 60_000) {
    bucket.minuteStartedAt = now;
    bucket.minuteCount = 0;
  }
  if (now - bucket.secondStartedAt >= 1_000) {
    bucket.secondStartedAt = now;
    bucket.secondCount = 0;
  }
  if (bucket.minuteCount >= MAX_EVENTS_PER_ADDRESS) {
    return secondsUntil(bucket.minuteStartedAt + 60_000);
  }
  if (bucket.secondCount >= MAX_EVENTS_PER_SECOND) return 1;
  bucket.minuteCount += 1;
  bucket.secondCount += 1;
  totalCount += 1;
  buckets.set(key, bucket);
  return 0;
}

async function readBoundedJson(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) throw new Error('invalid_body');
  let size = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new Error('body_too_large');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export async function POST(request: Request): Promise<Response> {
  const requestId = createRequestId();
  const fetchSite = request.headers.get('sec-fetch-site');
  if (
    request.headers.get('origin') !== new URL(request.url).origin ||
    (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none')
  )
    return response(403, requestId);
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json'))
    return response(415, requestId);
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES)
    return response(413, requestId);
  const retryAfter = claimEvent(request);
  if (retryAfter) {
    return Response.json(
      toApiErrorBody(
        'RATE_LIMITED',
        `Too many requests. Try again in ${retryAfter} ${retryAfter === 1 ? 'second' : 'seconds'}.`,
        requestId,
        {
          reason: 'ip_rate_limit',
          retry_after_seconds: retryAfter,
        },
      ),
      {
        status: 429,
        headers: {
          'cache-control': 'no-store',
          'retry-after': String(retryAfter),
          [REQUEST_ID_HEADER]: requestId,
        },
      },
    );
  }

  let payload: unknown;
  try {
    payload = await readBoundedJson(request);
  } catch (error) {
    return response(
      error instanceof Error && error.message === 'body_too_large' ? 413 : 400,
      requestId,
    );
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload))
    return response(400, requestId);
  const body = payload as Record<string, unknown>;
  const allowed = new Set([
    'event',
    'endpoint',
    'error_name',
    'request_id',
    'status_code',
    'method',
    'digest',
    'stack_trace',
  ]);
  if (
    Object.keys(body).some((key) => !allowed.has(key)) ||
    !BROWSER_ERROR_EVENTS.includes(body.event as BrowserErrorEventName) ||
    typeof body.endpoint !== 'string' ||
    body.endpoint.length > 300 ||
    typeof body.error_name !== 'string' ||
    body.error_name.length > 100 ||
    (body.status_code !== undefined &&
      (!Number.isInteger(body.status_code) ||
        (body.status_code !== 0 &&
          body.status_code !== 408 &&
          body.status_code !== 429 &&
          !(Number(body.status_code) >= 500 && Number(body.status_code) <= 599)))) ||
    (body.method !== undefined &&
      (typeof body.method !== 'string' ||
        !/^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)$/.test(body.method))) ||
    (body.stack_trace !== undefined &&
      (typeof body.stack_trace !== 'string' || body.stack_trace.length > 2_000))
  )
    return response(400, requestId);

  const event = body.event as BrowserErrorEventName;
  const relatedRequestId = safeTelemetryRequestId(body.request_id);
  const digest = safeErrorDigest(body.digest);
  const stack = safeBrowserStack(body.stack_trace);
  await withLogContext({ request_id: relatedRequestId ?? requestId }, async () => {
    browserLogger.error(MESSAGES[event], {
      event,
      endpoint: safeTelemetryEndpoint(body.endpoint),
      error_name: safeBrowserErrorName(body.error_name),
      ...(typeof body.status_code === 'number' ? { status_code: body.status_code } : {}),
      ...(body.method ? { method: body.method } : {}),
      ...(digest ? { digest } : {}),
      ...(stack ? { stack_trace: stack } : {}),
    });
  });
  return response(204, requestId);
}
