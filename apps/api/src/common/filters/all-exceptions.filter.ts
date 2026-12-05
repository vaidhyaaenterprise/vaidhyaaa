import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { FastifyReply, FastifyRequest } from 'fastify';
import { addLogContext } from '@vaidya/logging';

import {
  AppError,
  type ApiErrorCode,
  getSafeEmailProviderError,
  getSafeSarvamDeploymentError,
  REQUEST_ID_HEADER,
  toApiErrorBody,
} from '@vaidya/shared';

import { REQUEST_ID_CONTEXT_KEY } from '../constants';
import { isTransientDatabaseError } from '../database/transient-database-error';
import { AppLogger } from '../logger/logger.service';
import { requestEndpoint } from '../logger/request-logging';

const SAFE_INTERNAL_ERROR_MESSAGE =
  'The service is temporarily unavailable. Please try again shortly.';

function getRequestId(request: FastifyRequest): string {
  const raw = request.raw as { [REQUEST_ID_CONTEXT_KEY]?: string };
  return raw[REQUEST_ID_CONTEXT_KEY] ?? 'req_unknown';
}

function databaseErrorCode(exception: unknown): string | undefined {
  let current = exception;
  for (let depth = 0; depth < 4 && current && typeof current === 'object'; depth += 1) {
    const error = current as { code?: unknown; name?: unknown; cause?: unknown };
    if (
      typeof error.code === 'string' &&
      /^[A-Z0-9_]{5,32}$/.test(error.code) &&
      (error.name === 'PostgresError' ||
        error.name === 'DrizzleQueryError' ||
        /^[0-9A-Z]{5}$/.test(error.code))
    )
      return error.code;
    current = error.cause;
  }
  return undefined;
}

@Injectable()
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: AppLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<FastifyRequest>();
    const response = ctx.getResponse<FastifyReply>();

    const requestId = getRequestId(request);
    const transientDatabaseError = isTransientDatabaseError(exception);

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code: ApiErrorCode = 'INTERNAL_ERROR';
    let message = 'An unexpected error occurred.';
    let details: Record<string, unknown> = {};

    if (exception instanceof AppError) {
      status = exception.statusCode;
      code = exception.code;
      message = exception.message;
      details = exception.details;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const responseBody = exception.getResponse();

      if (typeof responseBody === 'string') {
        message = responseBody;
      } else if (typeof responseBody === 'object' && responseBody !== null) {
        const body = responseBody as Record<string, unknown>;
        message = typeof body.message === 'string' ? body.message : message;
        if (Array.isArray(body.message)) {
          message = 'Validation failed.';
          details = { fields: body.message };
          code = 'VALIDATION_ERROR';
        }
      }

      if (status === HttpStatus.UNAUTHORIZED) {
        code = 'UNAUTHORIZED';
      } else if (status === HttpStatus.FORBIDDEN) {
        code = 'FORBIDDEN';
      } else if (status === HttpStatus.NOT_FOUND) {
        code = 'NOT_FOUND';
      } else if (status === HttpStatus.BAD_REQUEST && code === 'INTERNAL_ERROR') {
        code = 'VALIDATION_ERROR';
      }
    } else if (exception instanceof Error) {
      message = exception.message;
    }

    if (transientDatabaseError) {
      status = HttpStatus.SERVICE_UNAVAILABLE;
      code = 'INTERNAL_ERROR';
    }

    const dbCode = databaseErrorCode(exception);
    addLogContext({
      request_id: requestId,
      endpoint: requestEndpoint(request),
      method: request.method,
      status_code: status,
      error_name: exception instanceof Error ? exception.name : 'UnknownError',
      ...(dbCode ? { db_error_code: dbCode } : {}),
    });

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      // Reconstruct narrow provider contracts before logging or responding.
      // Provider exception messages and stacks may contain private diagnostics.
      const emailFailure =
        exception instanceof AppError && code === 'PROVIDER_FAILURE'
          ? getSafeEmailProviderError(details)
          : null;
      const deploymentFailure =
        exception instanceof AppError && code === 'PROVIDER_FAILURE'
          ? getSafeSarvamDeploymentError(details)
          : null;
      const safeFailure = emailFailure ?? deploymentFailure;
      const providerFailure =
        (exception instanceof AppError && code === 'PROVIDER_FAILURE') ||
        details?.provider === 'sarvam_deployment';
      const loggedError = providerFailure
        ? Object.assign(new Error(safeFailure?.message ?? SAFE_INTERNAL_ERROR_MESSAGE), {
            name: 'ProviderError',
          })
        : exception instanceof Error
          ? exception
          : new Error('An unexpected error occurred.');
      // Keep the original Error separate: its message may itself be structured
      // JSON that must be sanitized before any formatting or prefix is added.
      this.logger.error(
        'API request failed',
        {
          event: 'api_request_failed',
          request_id: requestId,
          endpoint: requestEndpoint(request),
          method: request.method,
          status_code: status,
          error_code: code,
          error: loggedError,
          ...(safeFailure ? safeFailure.details : {}),
        },
        'AllExceptionsFilter',
      );

      message = safeFailure?.message ?? SAFE_INTERNAL_ERROR_MESSAGE;
      details = safeFailure ? { ...safeFailure.details } : {};
    } else {
      this.logger.warn('API request rejected', {
        event:
          status === HttpStatus.UNAUTHORIZED
            ? 'authentication_failed'
            : status === HttpStatus.FORBIDDEN
              ? 'authorization_failed'
              : status === HttpStatus.TOO_MANY_REQUESTS
                ? 'rate_limit_exceeded'
                : 'request_rejected',
        request_id: requestId,
        endpoint: requestEndpoint(request),
        method: request.method,
        status_code: status,
        error_code: code,
        error_name: exception instanceof Error ? exception.name : 'UnknownError',
      });
    }

    const body = toApiErrorBody(code, message, requestId, details);

    const responseBuilder = response.status(status).header(REQUEST_ID_HEADER, requestId);
    if (transientDatabaseError) {
      responseBuilder.header('Retry-After', '1').header('Cache-Control', 'no-store');
    }

    void responseBuilder.send(body);
  }
}
