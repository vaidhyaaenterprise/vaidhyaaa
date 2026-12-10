import {
  type CallHandler,
  type ExecutionContext,
  Inject,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { concatMap, type Observable } from 'rxjs';
import type { AuthContext } from '@vaidya/shared';

import { REQUEST_ID_CONTEXT_KEY } from '../../common/constants';
import { AUTH_CONTEXT_KEY } from '../../common/guards/auth.guard';
import { AppLogger } from '../../common/logger/logger.service';
import { PortalMajorUpdateService, portalMajorUpdateSummary } from './portal-major-update.service';

type PortalRequest = FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext };

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function isSuccessfulResult(value: unknown): boolean {
  const envelope = record(value);
  if (envelope.error || envelope.success === false) return false;
  if (envelope.data && (envelope.meta || envelope.success === true)) {
    const data = record(envelope.data);
    if (data.error || data.success === false) return false;
  }
  return true;
}

@Injectable()
export class PortalMajorUpdateInterceptor implements NestInterceptor {
  constructor(
    @Inject(PortalMajorUpdateService) private readonly updates: PortalMajorUpdateService,
    @Inject(AppLogger) private readonly logger: AppLogger,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const request = context.switchToHttp().getRequest<PortalRequest>();
    if (!['POST', 'PATCH', 'PUT', 'DELETE'].includes(request.method)) return next.handle();
    const auth = request[AUTH_CONTEXT_KEY];
    const clinicId = record(request.params).clinicId;
    const controller = context.getClass().name;
    const handler = context.getHandler().name;
    if (
      !auth?.userId ||
      !auth.clinicId ||
      auth.clinicId !== clinicId ||
      !['clinic_admin', 'doctor'].includes(auth.clinicRole ?? '') ||
      !portalMajorUpdateSummary(controller, handler)
    )
      return next.handle();

    const raw = request.raw as { [REQUEST_ID_CONTEXT_KEY]?: string } | undefined;
    const requestId = raw?.[REQUEST_ID_CONTEXT_KEY] ?? request.id;
    if (typeof requestId !== 'string' || !requestId.trim()) return next.handle();

    return next.handle().pipe(
      concatMap(async (result: unknown) => {
        const response = context.switchToHttp().getResponse<FastifyReply>();
        if (!isSuccessfulResult(result) || response.statusCode >= 400) return result;
        try {
          await this.updates.enqueue({
            auth,
            clinicId: auth.clinicId!,
            requestId,
            controller,
            handler,
          });
        } catch {
          // Do not expose provider responses or make an already committed save fail.
          this.logger.error(
            'Clinic update email enqueue failed.',
            undefined,
            'PortalMajorUpdateInterceptor',
          );
        }
        return result;
      }),
    );
  }
}
