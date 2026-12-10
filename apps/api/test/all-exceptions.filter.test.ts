import { ArgumentsHost, HttpException, HttpStatus } from '@nestjs/common';
import { FastifyReply, FastifyRequest } from 'fastify';
import { describe, expect, it, vi } from 'vitest';

import { ApiErrorBody, AppError, REQUEST_ID_HEADER } from '@vaidya/shared';

import { REQUEST_ID_CONTEXT_KEY } from '../src/common/constants';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { AppLogger } from '../src/common/logger/logger.service';

const SAFE_INTERNAL_ERROR_MESSAGE =
  'The service is temporarily unavailable. Please try again shortly.';

type ReplyMock = {
  status: ReturnType<typeof vi.fn>;
  header: ReturnType<typeof vi.fn>;
  send: ReturnType<typeof vi.fn>;
};

function createHost(requestId = 'req_filter_test'): {
  host: ArgumentsHost;
  reply: ReplyMock;
} {
  const reply: ReplyMock = {
    status: vi.fn(),
    header: vi.fn(),
    send: vi.fn(),
  };
  reply.status.mockReturnValue(reply);
  reply.header.mockReturnValue(reply);
  reply.send.mockReturnValue(reply);

  const request = {
    raw: {
      [REQUEST_ID_CONTEXT_KEY]: requestId,
    },
  } as unknown as FastifyRequest;

  const host = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => reply as unknown as FastifyReply,
    }),
  } as unknown as ArgumentsHost;

  return { host, reply };
}

function createFilter(): {
  filter: AllExceptionsFilter;
  logError: ReturnType<typeof vi.fn>;
  logWarn: ReturnType<typeof vi.fn>;
} {
  const logError = vi.fn();
  const logWarn = vi.fn();
  const logger = { error: logError, warn: logWarn } as unknown as AppLogger;
  return {
    filter: new AllExceptionsFilter(logger),
    logError,
    logWarn,
  };
}

function getSentBody(reply: ReplyMock): ApiErrorBody {
  return reply.send.mock.calls[0]?.[0] as ApiErrorBody;
}

describe('AllExceptionsFilter', () => {
  it.each([
    [401, 'authentication_failed'],
    [403, 'authorization_failed'],
    [429, 'rate_limit_exceeded'],
    [400, 'request_rejected'],
  ])('logs a safe warning for HTTP %s without copying submitted data', (status, event) => {
    const { filter, logError, logWarn } = createFilter();
    const { host } = createHost();
    filter.catch(new HttpException('Private user input 9876543210', status as number), host);
    expect(logError).not.toHaveBeenCalled();
    expect(logWarn).toHaveBeenCalledWith(
      'API request rejected',
      expect.objectContaining({ event, status_code: status, request_id: 'req_filter_test' }),
    );
    expect(JSON.stringify(logWarn.mock.calls)).not.toMatch(/Private user input|9876543210/);
  });

  it('maps Supavisor pool exhaustion to a retryable 503 without exposing details', () => {
    const { filter, logError } = createFilter();
    const { host, reply } = createHost('req_db_pool_exhausted');
    const sensitiveMessage =
      '(EMAXCONNSESSION) max clients reached in session mode - max clients are limited to pool_size: 15';

    filter.catch(new Error(sensitiveMessage), host);

    expect(reply.status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(reply.header).toHaveBeenCalledWith(REQUEST_ID_HEADER, 'req_db_pool_exhausted');
    expect(reply.header).toHaveBeenCalledWith('Retry-After', '1');
    expect(reply.header).toHaveBeenCalledWith('Cache-Control', 'no-store');
    expect(getSentBody(reply)).toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        message: SAFE_INTERNAL_ERROR_MESSAGE,
        details: {},
        request_id: 'req_db_pool_exhausted',
      },
    });
    expect(JSON.stringify(getSentBody(reply))).not.toContain(sensitiveMessage);
    expect(logError).toHaveBeenCalledWith(
      'API request failed',
      expect.objectContaining({
        request_id: 'req_db_pool_exhausted',
        error: expect.objectContaining({ message: sensitiveMessage }),
      }),
      'AllExceptionsFilter',
    );
  });

  it('maps PostgreSQL connection codes to a retryable 503', () => {
    const { filter } = createFilter();
    const { host, reply } = createHost('req_db_starting');
    const postgresError = Object.assign(new Error('the database is temporarily unavailable'), {
      code: '57P03',
    });

    filter.catch(postgresError, host);

    expect(reply.status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(reply.header).toHaveBeenCalledWith('Retry-After', '1');
    expect(getSentBody(reply).error.message).toBe(SAFE_INTERNAL_ERROR_MESSAGE);
  });

  it('maps postgres.js socket errors only when SQL context is present', () => {
    const { filter } = createFilter();
    const { host, reply } = createHost('req_db_reset');
    const postgresError = Object.assign(new Error('read ECONNRESET'), {
      code: 'ECONNRESET',
      query: 'select id from users where email = $1',
    });

    filter.catch(postgresError, host);

    expect(reply.status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(reply.header).toHaveBeenCalledWith('Retry-After', '1');
  });

  it('does not mark unrelated errors as retryable database failures', () => {
    const { filter } = createFilter();
    const { host, reply } = createHost('req_unrelated_reset');

    filter.catch(Object.assign(new Error('upstream ECONNRESET'), { code: 'ECONNRESET' }), host);

    expect(reply.status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(reply.header).not.toHaveBeenCalledWith('Retry-After', expect.anything());
  });

  it('sanitizes 5xx HttpException messages', () => {
    const { filter, logError } = createFilter();
    const { host, reply } = createHost('req_http_503');
    const sensitiveMessage = 'upstream database host and password were rejected';

    filter.catch(
      new HttpException({ message: sensitiveMessage }, HttpStatus.SERVICE_UNAVAILABLE),
      host,
    );

    expect(reply.status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(getSentBody(reply)).toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        message: SAFE_INTERNAL_ERROR_MESSAGE,
        details: {},
        request_id: 'req_http_503',
      },
    });
    expect(JSON.stringify(getSentBody(reply))).not.toContain(sensitiveMessage);
    expect(logError).toHaveBeenCalledWith(
      'API request failed',
      expect.objectContaining({ error: expect.objectContaining({ message: sensitiveMessage }) }),
      'AllExceptionsFilter',
    );
  });

  it('sanitizes 5xx AppError messages and details while preserving its code', () => {
    const { filter, logError } = createFilter();
    const { host, reply } = createHost('req_provider_failure');
    const sensitiveMessage = 'Provider returned secret diagnostic output';

    filter.catch(
      new AppError('PROVIDER_FAILURE', sensitiveMessage, {
        provider_response: 'private provider response',
      }),
      host,
    );

    expect(reply.status).toHaveBeenCalledWith(HttpStatus.BAD_GATEWAY);
    expect(getSentBody(reply)).toEqual({
      error: {
        code: 'PROVIDER_FAILURE',
        message: SAFE_INTERNAL_ERROR_MESSAGE,
        details: {},
        request_id: 'req_provider_failure',
      },
    });
    expect(JSON.stringify(getSentBody(reply))).not.toContain('private provider response');
    expect(logError).toHaveBeenCalledWith(
      'API request failed',
      expect.objectContaining({
        error: expect.objectContaining({ message: SAFE_INTERNAL_ERROR_MESSAGE }),
      }),
      'AllExceptionsFilter',
    );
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
    'reconstructs an actionable email failure for $reason without forwarding provider content',
    ({ reason, message }) => {
      const { filter, logError } = createFilter();
      const { host, reply } = createHost('req_safe_email');
      filter.catch(
        new AppError('PROVIDER_FAILURE', 'Unsafe upstream secret', {
          channel: 'email',
          provider: 'brevo',
          reason,
          provider_response: 'private provider response',
          api_key: 'private-key',
        }),
        host,
      );
      expect(reply.status).toHaveBeenCalledWith(HttpStatus.BAD_GATEWAY);
      expect(reply.header).toHaveBeenCalledWith(REQUEST_ID_HEADER, 'req_safe_email');
      expect(getSentBody(reply)).toEqual({
        error: {
          code: 'PROVIDER_FAILURE',
          message,
          details: { channel: 'email', provider: 'brevo', reason },
          request_id: 'req_safe_email',
        },
      });
      expect(JSON.stringify(getSentBody(reply))).not.toContain('Unsafe upstream secret');
      expect(JSON.stringify(getSentBody(reply))).not.toContain('private');
      expect(logError).toHaveBeenCalledWith(
        'API request failed',
        expect.objectContaining({
          channel: 'email',
          provider: 'brevo',
          reason,
          error: expect.objectContaining({ message }),
        }),
        'AllExceptionsFilter',
      );
      expect(JSON.stringify(logError.mock.calls)).not.toContain('Unsafe upstream secret');
      expect(JSON.stringify(logError.mock.calls)).not.toContain('private');
    },
  );

  it('preserves only a valid provider HTTP status in safe email diagnostics', () => {
    const { filter } = createFilter();
    const { host, reply } = createHost();
    filter.catch(
      new AppError('PROVIDER_FAILURE', 'secret', {
        channel: 'email',
        provider: 'brevo',
        reason: 'authentication_failed',
        httpStatus: 401,
        credential: 'private',
      }),
      host,
    );
    expect(getSentBody(reply).error.details).toEqual({
      channel: 'email',
      provider: 'brevo',
      reason: 'authentication_failed',
      httpStatus: 401,
    });
  });

  it.each([
    {
      reason: 'configuration_missing',
      uncertain: false,
      message: 'Voice agent deployment is not configured. Please contact support.',
    },
    {
      reason: 'authentication_failed',
      uncertain: false,
      message: 'The voice agent service could not authenticate. Please contact support.',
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
    'projects only fixed Sarvam deployment diagnostics for $reason',
    ({ reason, uncertain, message }) => {
      const { filter, logError } = createFilter();
      const { host, reply } = createHost('req_sarvam_safe');
      const error = new AppError('PROVIDER_FAILURE', 'PRIVATE_RESPONSE_MESSAGE', {
        provider: 'sarvam_deployment',
        reason,
        outcomeUncertain: uncertain,
        retryable: false,
        created_by: 'api-key:PRIVATE_API_KEY',
        updated_by: 'api-key:PRIVATE_API_KEY',
        response: { connection_configs: [{ phone_numbers: ['PRIVATE_PHONE'] }] },
      });
      error.stack = 'PRIVATE_STACK';
      filter.catch(error, host);
      const safeDetails = {
        provider: 'sarvam_deployment',
        reason,
        outcomeUncertain: uncertain,
        retryable: false,
      };
      expect(getSentBody(reply)).toEqual({
        error: {
          code: 'PROVIDER_FAILURE',
          message,
          details: safeDetails,
          request_id: 'req_sarvam_safe',
        },
      });
      expect(reply.status).toHaveBeenCalledWith(HttpStatus.BAD_GATEWAY);
      expect(logError).toHaveBeenCalledWith(
        'API request failed',
        expect.objectContaining({ ...safeDetails, error: expect.objectContaining({ message }) }),
        'AllExceptionsFilter',
      );
      expect(JSON.stringify([getSentBody(reply), logError.mock.calls])).not.toContain('PRIVATE_');
    },
  );

  it.each([
    { code: 'PROVIDER_FAILURE' as const, reason: 'PRIVATE_UNKNOWN_REASON' },
    { code: 'INTERNAL_ERROR' as const, reason: 'authentication_failed' },
  ])(
    'does not disclose malformed or misclassified Sarvam deployment errors: %j',
    ({ code, reason }) => {
      const { filter, logError } = createFilter();
      const { host, reply } = createHost('req_sarvam_unknown');
      const error = new AppError(code, 'PRIVATE_RESPONSE_MESSAGE', {
        provider: 'sarvam_deployment',
        reason,
        outcomeUncertain: false,
        created_by: 'PRIVATE_API_KEY',
      });
      error.stack = 'PRIVATE_STACK';
      filter.catch(error, host);
      expect(getSentBody(reply).error).toEqual({
        code,
        message: SAFE_INTERNAL_ERROR_MESSAGE,
        details: {},
        request_id: 'req_sarvam_unknown',
      });
      expect(logError).toHaveBeenCalledWith(
        'API request failed',
        expect.objectContaining({
          error: expect.objectContaining({ message: SAFE_INTERNAL_ERROR_MESSAGE }),
        }),
        'AllExceptionsFilter',
      );
      expect(JSON.stringify([getSentBody(reply), logError.mock.calls])).not.toContain('PRIVATE_');
    },
  );

  it.each([
    { channel: 'email', provider: 'brevo', reason: 'unknown_provider_diagnostic' },
    { channel: 'database', provider: 'brevo', reason: 'sender_missing' },
    { channel: 'email', provider: 'unknown_provider', reason: 'sender_missing' },
    { public: true, message: 'Secret provider output' },
  ])('keeps unsupported 5xx provider diagnostics masked: %j', (details) => {
    const { filter } = createFilter();
    const { host, reply } = createHost();
    filter.catch(new AppError('PROVIDER_FAILURE', 'Secret provider output', details), host);
    expect(getSentBody(reply).error).toMatchObject({
      code: 'PROVIDER_FAILURE',
      message: SAFE_INTERNAL_ERROR_MESSAGE,
      details: {},
    });
  });

  it('does not allow email-looking details to unmask a different error code', () => {
    const { filter } = createFilter();
    const { host, reply } = createHost();
    filter.catch(
      new AppError('INTERNAL_ERROR', 'Database password', {
        channel: 'email',
        provider: 'brevo',
        reason: 'sender_missing',
      }),
      host,
    );
    expect(getSentBody(reply).error).toMatchObject({
      code: 'INTERNAL_ERROR',
      message: SAFE_INTERNAL_ERROR_MESSAGE,
      details: {},
    });
  });

  it('preserves AppError messages and details for 4xx responses', () => {
    const { filter, logError } = createFilter();
    const { host, reply } = createHost('req_slot_full');

    filter.catch(
      new AppError('SLOT_FULL', 'The selected slot is full.', {
        slot_id: 'slot-123',
      }),
      host,
    );

    expect(reply.status).toHaveBeenCalledWith(HttpStatus.CONFLICT);
    expect(getSentBody(reply)).toEqual({
      error: {
        code: 'SLOT_FULL',
        message: 'The selected slot is full.',
        details: { slot_id: 'slot-123' },
        request_id: 'req_slot_full',
      },
    });
    expect(logError).not.toHaveBeenCalled();
  });

  it('preserves validation field details for 4xx HttpExceptions', () => {
    const { filter, logError } = createFilter();
    const { host, reply } = createHost('req_validation');
    const fields = ['email must be an email', 'password must be longer'];

    filter.catch(new HttpException({ message: fields }, HttpStatus.BAD_REQUEST), host);

    expect(reply.status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(getSentBody(reply)).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Validation failed.',
        details: { fields },
        request_id: 'req_validation',
      },
    });
    expect(logError).not.toHaveBeenCalled();
  });
});
