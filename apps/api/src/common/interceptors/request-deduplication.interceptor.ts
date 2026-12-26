import {
  type CallHandler,
  type ExecutionContext,
  Inject,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createHmac } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { of, type Observable } from 'rxjs';
import { type ApiEnv } from '@vaidya/config';
import { DatabaseService } from '@vaidya/db';
import { AppError, type AuthContext } from '@vaidya/shared';

import { API_ENV } from '../../config/api-config.module';
import { SARVAM_TOOL_HEADER_PARAMETERS } from '../../modules/sarvam-tools/sarvam-tool-headers';
import {
  REQUEST_PREFLIGHT,
  type RequestPreflightHandler,
} from '../decorators/request-preflight.decorator';
import { AUTH_CONTEXT_KEY } from '../guards/auth.guard';
import { INTEGRATION_SURFACE, type IntegrationSurface } from '../guards/integration-token.guard';

function sortObjectKeys(_key: string, value: unknown): unknown {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;

  const fields = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(fields).sort().map((key) => [key, fields[key]]),
  );
}

@Injectable()
export class RequestDeduplicationInterceptor implements NestInterceptor {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(DatabaseService) private readonly db: DatabaseService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const http = context.switchToHttp();
    const request = http.getRequest<FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext }>();
    const validate = this.reflector.get<RequestPreflightHandler>(
      REQUEST_PREFLIGHT,
      context.getHandler(),
    );
    const invalidInput = validate?.(request);
    if (invalidInput) return of(invalidInput);
    const auth = request[AUTH_CONTEXT_KEY];
    const integration = this.reflector.getAllAndOverride<IntegrationSurface>(INTEGRATION_SURFACE, [
      context.getHandler(),
      context.getClass(),
    ]);

    // Nest runs authentication and ownership guards before interceptors.
    // Public routes and infrastructure health checks have no request window.
    if (!auth && (!integration || integration === 'health')) return next.handle();

    const caller = auth
      ? [
          'portal',
          auth.userId,
          auth.clinicId,
          auth.clinicRole,
          auth.doctorId,
          auth.platformRole,
          request.headers.authorization,
        ]
      : ['integration', integration];
    const toolHeaders =
      integration === 'tools'
        ? SARVAM_TOOL_HEADER_PARAMETERS.map((name) => [
            request.headers[name],
            request.headers[name.replaceAll('_', '-')],
          ])
        : undefined;

    let payload: string;
    try {
      payload = JSON.stringify([
        process.env.VERCEL_ENV ?? this.env.APP_ENV,
        caller,
        request.method,
        request.routeOptions.url,
        request.params,
        request.query,
        request.body,
        toolHeaders,
      ], sortObjectKeys);
    } catch {
      throw new AppError('VALIDATION_ERROR', 'Request data could not be processed.');
    }

    // Only the keyed digest and expiry are stored. Request data stays out of the table.
    const requestKey = createHmac('sha256', this.env.JWT_SECRET)
      .update('api-request-window:')
      .update(payload)
      .digest('hex');
    if (!(await this.db.claimApiRequest(requestKey))) {
      http.getResponse<FastifyReply>().header('Retry-After', '1').header('Cache-Control', 'no-store');
      throw new AppError(
        'RATE_LIMITED',
        'This request was already received. Check the first response.',
        { reason: 'duplicate_request', retry_after_seconds: 1 },
      );
    }

    return next.handle();
  }
}
