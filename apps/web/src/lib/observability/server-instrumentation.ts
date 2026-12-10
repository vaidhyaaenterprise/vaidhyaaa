import type { Instrumentation } from 'next';
import { createRequestId } from '@vaidya/shared';
import { initializeProcessLogging } from '@vaidya/logging';
import { safeErrorDigest, safeTelemetryEndpoint, safeTelemetryRequestId } from './browser-event';
import { flushAllLogs, webLogger, withLogContext } from './server-logger';

export async function registerServerLogging(): Promise<void> {
  initializeProcessLogging('vaidhyaa-web');
  webLogger.info('Web server initialized', { event: 'application_startup' });
  await flushAllLogs();
}

export const reportServerRequestError: Instrumentation.onRequestError = async (
  error,
  request,
  context,
) => {
  const requestId = safeTelemetryRequestId(request.headers['x-request-id']) ?? createRequestId();
  const digest =
    error && typeof error === 'object' && 'digest' in error
      ? safeErrorDigest(error.digest)
      : undefined;
  await withLogContext(
    {
      request_id: requestId,
      endpoint: safeTelemetryEndpoint(request.path),
      method: request.method,
    },
    async () => {
      webLogger.error('Next.js server request failed', {
        event: 'server_render_failure',
        error,
        ...(digest ? { digest } : {}),
        route_type: context.routeType,
        route_template: safeTelemetryEndpoint(context.routePath),
      });
      await flushAllLogs();
    },
  );
};
