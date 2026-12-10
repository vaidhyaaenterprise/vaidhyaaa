import {
  safeBrowserErrorName,
  safeBrowserStack,
  safeErrorDigest,
  safeTelemetryEndpoint,
  safeTelemetryRequestId,
  type BrowserErrorEvent,
  type BrowserErrorEventName,
} from './browser-event';

const MAX_EVENTS_PER_MINUTE = 10;
const DEDUPLICATION_MS = 10_000;
let periodStartedAt = 0;
let sentInPeriod = 0;
const recentlySent = new Map<string, number>();

export function reportBrowserError(
  event: BrowserErrorEventName,
  error: unknown,
  metadata: { endpoint?: string; requestId?: string; statusCode?: number; method?: string } = {},
): void {
  if (typeof window === 'undefined') return;
  try {
    const source =
      error && typeof error === 'object'
        ? (error as { name?: unknown; stack?: unknown; digest?: unknown })
        : null;
    if (source?.name === 'AbortError') return;
    const digest = source && 'digest' in source ? safeErrorDigest(source.digest) : undefined;
    const stack = safeBrowserStack(source?.stack);
    const requestId = safeTelemetryRequestId(metadata.requestId);
    const payload: BrowserErrorEvent = {
      event,
      endpoint: safeTelemetryEndpoint(metadata.endpoint ?? window.location.pathname),
      error_name: safeBrowserErrorName(source?.name),
      ...(stack ? { stack_trace: stack } : {}),
      ...(digest ? { digest } : {}),
      ...(requestId ? { request_id: requestId } : {}),
      ...(metadata.statusCode !== undefined ? { status_code: metadata.statusCode } : {}),
      ...(metadata.method && /^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)$/.test(metadata.method)
        ? { method: metadata.method }
        : {}),
    };
    const now = Date.now();
    if (now - periodStartedAt >= 60_000) {
      periodStartedAt = now;
      sentInPeriod = 0;
      recentlySent.clear();
    }
    const key = JSON.stringify(payload);
    if (
      sentInPeriod >= MAX_EVENTS_PER_MINUTE ||
      now - (recentlySent.get(key) ?? 0) < DEDUPLICATION_MS
    )
      return;
    recentlySent.set(key, now);
    sentInPeriod += 1;
    // Raw fetch intentionally bypasses the API client, avoiding recursive reports.
    void fetch('/api/telemetry/browser', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: key,
      credentials: 'omit',
      keepalive: true,
      signal: AbortSignal.timeout(3_000),
    }).catch(() => undefined);
  } catch {
    // Monitoring must never change the application's error handling.
  }
}

export function installBrowserErrorMonitoring(): () => void {
  const handleError = (event: ErrorEvent) => reportBrowserError('javascript_error', event.error);
  const handleRejection = (event: PromiseRejectionEvent) => {
    if (
      event.reason &&
      typeof event.reason === 'object' &&
      'name' in event.reason &&
      event.reason.name === 'AbortError'
    )
      return;
    reportBrowserError('unhandled_rejection', event.reason);
  };
  window.addEventListener('error', handleError);
  window.addEventListener('unhandledrejection', handleRejection);
  return () => {
    window.removeEventListener('error', handleError);
    window.removeEventListener('unhandledrejection', handleRejection);
  };
}
