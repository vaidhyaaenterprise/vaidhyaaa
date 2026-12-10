import type { FastifyInstance, FastifyRequest } from 'fastify';
import { addLogContext, flushAllLogs, withLogContext } from '@vaidya/logging';
import { retainServerlessTask } from './serverless-lifecycle';
import { REQUEST_ID_HEADER, createRequestId, type AuthContext } from '@vaidya/shared';
import { AUTH_CONTEXT_KEY } from '../guards/auth.guard';
import { REQUEST_ID_CONTEXT_KEY } from '../constants';
import { getApiLogger } from './logger.service';

type LoggedRawRequest = FastifyRequest['raw'] & { [REQUEST_ID_CONTEXT_KEY]?: string };
const starts = new WeakMap<object, number>();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function safeRequestId(value: unknown): string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value)
    ? value
    : createRequestId();
}
export function requestEndpoint(request: FastifyRequest): string {
  // Never copy URLs containing patient searches, tokens, email or phone values.
  return request.routeOptions?.url ?? 'unmatched_route';
}
export function registerApiRequestLogging(fastify: FastifyInstance): void {
  fastify.addHook('onRequest', (request, reply, done) => {
    const raw = request.raw as LoggedRawRequest;
    const requestId = safeRequestId(request.headers[REQUEST_ID_HEADER]);
    raw[REQUEST_ID_CONTEXT_KEY] = requestId;
    reply.header(REQUEST_ID_HEADER, requestId);
    starts.set(raw, performance.now());
    withLogContext(
      { request_id: requestId, endpoint: requestEndpoint(request), method: request.method },
      done,
    );
  });
  fastify.addHook('onSend', async (request, reply, payload) => {
    const raw = request.raw as LoggedRawRequest;
    const auth = (request as FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext })[
      AUTH_CONTEXT_KEY
    ];
    const fields = {
      event: 'http_request_completed',
      request_id: raw[REQUEST_ID_CONTEXT_KEY],
      endpoint: requestEndpoint(request),
      method: request.method,
      status_code: reply.statusCode,
      execution_time: Math.max(0, performance.now() - (starts.get(raw) ?? performance.now())),
      ...(auth?.userId && UUID.test(auth.userId) ? { user_id: auth.userId } : {}),
    };
    addLogContext(fields);
    const logger = getApiLogger();
    if (reply.statusCode >= 500) logger.error('API request completed with an error', fields);
    else if (reply.statusCode >= 400) logger.warn('API request completed with an error', fields);
    else logger.info('API request completed', fields);
    starts.delete(raw);
    if (process.env.VERCEL || process.env.VERCEL_ENV) {
      const delivery = flushAllLogs();
      // A missing platform bridge falls back to bounded delivery before send.
      if (!retainServerlessTask(delivery)) await delivery;
    }
    return payload;
  });
}
