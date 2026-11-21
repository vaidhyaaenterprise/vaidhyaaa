import { afterEach, describe, expect, it, vi } from 'vitest';
import { RequestMethod } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { DatabaseConnection, Repositories } from '@vaidya/db';
import { JOB_TYPES, type JobRegistry } from '@vaidya/shared';
import { DoctorActivityRetentionService } from '../src/modules/audit/doctor-activity-retention.service';
import { DoctorActivityRetentionController } from '../src/modules/audit/doctor-activity-retention.controller';

function setup() {
  const registry = { register: vi.fn() };
  const repository = { deleteExpired: vi.fn().mockResolvedValue([]) };
  const service = new DoctorActivityRetentionService({ db: {} } as DatabaseConnection, registry as unknown as JobRegistry);
  (service as unknown as { repos: Repositories }).repos = { doctorActivity: repository } as unknown as Repositories;
  return { service, repository, registry };
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('Doctor activity physical retention', () => {
  it('deletes in bounded batches using three calendar months, including month-end clamping', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-05-31T12:34:56.789Z'));
    const { service, repository } = setup();
    repository.deleteExpired.mockResolvedValueOnce(Array.from({ length: 500 }, (_, i) => ({ id: `${i}` }))).mockResolvedValueOnce([{ id: 'last' }]);
    await expect(service.cleanup()).resolves.toEqual({ deleted: 501, retention_months: 3 });
    expect(repository.deleteExpired).toHaveBeenNthCalledWith(1, new Date('2026-02-28T12:34:56.789Z'), 500);
    expect(repository.deleteExpired).toHaveBeenCalledTimes(2);
  });

  it('reports database failures and processing time exhaustion for retry', async () => {
    const { service, repository } = setup();
    repository.deleteExpired.mockRejectedValueOnce(new Error('Database unavailable'));
    await expect(service.cleanup()).rejects.toThrow('Database unavailable');
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValueOnce(now).mockReturnValue(now + 20_000);
    await expect(service.cleanup()).rejects.toMatchObject({ code: 'INTERNAL_ERROR' });
  });

  it('registers a real persistent worker handler', async () => {
    const { service, registry, repository } = setup();
    service.onModuleInit();
    expect(registry.register).toHaveBeenCalledWith(JOB_TYPES.CLEANUP_DOCTOR_ACTIVITY, expect.any(Function));
    await registry.register.mock.calls[0]![1]({});
    expect(repository.deleteExpired).toHaveBeenCalledOnce();
  });
});

describe('Doctor activity daily cron', () => {
  it('rejects missing/wrong/unconfigured cron secrets', () => {
    const { service } = setup();
    const cleanup = vi.spyOn(service, 'cleanup');
    const controller = new DoctorActivityRetentionController(service);
    vi.stubEnv('CRON_SECRET', 'activity-retention-test-secret');
    for (const header of [undefined, 'wrong', 'Bearer wrong-retention-secret']) {
      expect(() => controller.run(header)).toThrow('A valid cron secret is required.');
    }
    vi.stubEnv('CRON_SECRET', '');
    expect(() => controller.run('Bearer ')).toThrow('A valid cron secret is required.');
    expect(cleanup).not.toHaveBeenCalled();
  });

  it('serves the exact configured internal path with the real prefix exclusions', async () => {
    vi.stubEnv('CRON_SECRET', 'activity-retention-test-secret');
    const cleanup = vi.fn().mockResolvedValue({ deleted: 4, retention_months: 3 });
    const module = await Test.createTestingModule({
      controllers: [DoctorActivityRetentionController],
      providers: [{ provide: DoctorActivityRetentionService, useValue: { cleanup } }],
    }).compile();
    const app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    app.setGlobalPrefix('v1', { exclude: [{ path: 'internal/(.*)', method: RequestMethod.ALL }] });
    try {
      await app.init();
      const config = JSON.parse(readFileSync(resolve(__dirname, '../vercel.json'), 'utf8'));
      const cron = config.crons.find((item: { path: string }) => item.path.endsWith('/doctor-activity-retention'));
      expect(cron.schedule).toBe('45 3 * * *');
      const response = await app.inject({ method: 'GET', url: cron.path, headers: { authorization: 'Bearer activity-retention-test-secret' } });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ deleted: 4, retention_months: 3 });
      expect(cleanup).toHaveBeenCalledOnce();
    } finally { await app.close(); }
  });
});
