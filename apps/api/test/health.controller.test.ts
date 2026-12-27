import { HttpStatus } from '@nestjs/common';
import { type FastifyReply } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { apiDatabasePoolLimit } from '../src/modules/database/database.module';
import { HealthController } from '../src/modules/health/health.controller';
import { type HealthService, type InfraHealthStatus } from '../src/modules/health/health.service';

function createSubject(infraStatus: InfraHealthStatus) {
  const healthService = {
    getInfraStatus: vi.fn().mockResolvedValue(infraStatus),
  } as unknown as HealthService;
  const reply = {
    status: vi.fn().mockReturnThis(),
  } as unknown as FastifyReply;

  return {
    controller: new HealthController(healthService),
    reply,
  };
}

describe('API database pool', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ['preview', 'develop_prem', 10],
    ['preview', 'main', 1],
    ['preview', undefined, 1],
    ['production', 'main', 10],
    ['production', undefined, 10],
    [undefined, 'develop_prem', 1],
  ] as const)('sets the pool limit for %s on %s', (environment, ref, limit) => {
    vi.stubEnv('VERCEL_ENV', environment);
    vi.stubEnv('VERCEL_GIT_COMMIT_REF', ref);
    const { controller } = createSubject({
      database: 'ok',
      queue_mode: 'inline',
      redis_connected: null,
      worker_enabled: false,
    });

    expect(apiDatabasePoolLimit(process.env)).toBe(limit);
    expect(controller.getHealth()).toEqual({
      status: 'ok',
      service: 'vaidya-api',
      ...(environment === 'preview' && limit === 10 ? { database_pool_limit: 10 } : {}),
    });
  });
});

describe('HealthController readiness', () => {
  it('keeps a successful readiness response at HTTP 200', async () => {
    const infraStatus: InfraHealthStatus = {
      database: 'ok',
      queue_mode: 'inline',
      redis_connected: null,
      worker_enabled: false,
    };
    const { controller, reply } = createSubject(infraStatus);

    await expect(controller.getInfraHealth(reply)).resolves.toEqual(infraStatus);
    expect(reply.status).not.toHaveBeenCalled();
  });

  it('returns HTTP 503 when the database is unavailable', async () => {
    const infraStatus: InfraHealthStatus = {
      database: 'error',
      queue_mode: 'inline',
      redis_connected: null,
      worker_enabled: false,
    };
    const { controller, reply } = createSubject(infraStatus);

    await expect(controller.getInfraHealth(reply)).resolves.toEqual(infraStatus);
    expect(reply.status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
  });

  it('returns HTTP 503 when Redis is required but unavailable', async () => {
    const infraStatus: InfraHealthStatus = {
      database: 'ok',
      queue_mode: 'bullmq',
      redis_connected: false,
      worker_enabled: true,
    };
    const { controller, reply } = createSubject(infraStatus);

    await expect(controller.getInfraHealth(reply)).resolves.toEqual(infraStatus);
    expect(reply.status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
  });
});
