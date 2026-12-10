import { Controller, Get, RequestMethod } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseConnection, Repositories } from '@vaidya/db';
import { ADAPTER_TOKENS, JOB_TYPES, type AuthContext, type JobRegistry } from '@vaidya/shared';
import { ApiConfigModule } from '../src/config/api-config.module';
import { AUTH_CONTEXT_KEY } from '../src/common/guards/auth.guard';
import { RbacGuard } from '../src/common/guards/rbac.guard';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { AuditModule } from '../src/modules/audit/audit.module';
import { DoctorActivityService } from '../src/modules/audit/doctor-activity.service';
import { DATABASE_CONNECTION } from '../src/modules/database/database.module';
import { DatabaseLifecycleService } from '../src/modules/database/database-lifecycle.service';
import { AppLogger } from '../src/common/logger/logger.service';

const clinicId = '10000000-0000-4000-8000-000000000001';
const doctorId = '20000000-0000-4000-8000-000000000001';
const userId = '30000000-0000-4000-8000-000000000001';
const otherId = '40000000-0000-4000-8000-000000000001';
const entry = { id: '50000000-0000-4000-8000-000000000001', action: 'manual_activity_added', source: 'manual', summary: 'Called a patient.', createdAt: new Date('2026-11-21T10:00:00.000Z') };

// Canonical handler name lets this test verify the real global interceptor
// without invoking a live patient-history database query.
@Controller('clinics/:clinicId/patients/history')
class ClinicClinicalController {
  @Get()
  searchPatientHistory() { return { patients: [] }; }
}

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe('Doctor Activity HTTP routes and feature-module wiring', () => {
  it('initializes real providers, scopes all routes and exposes no original-entry edit/delete routes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-21T12:00:00.000Z'));
    const module = await Test.createTestingModule({ imports: [ApiConfigModule, AuditModule], controllers: [ClinicClinicalController] })
      .overrideProvider(DATABASE_CONNECTION).useValue({ db: {} } as DatabaseConnection)
      .overrideProvider(DatabaseLifecycleService).useValue({ onApplicationShutdown: vi.fn() })
      .compile();
    const activity = module.get(DoctorActivityService);
    const repository = { list: vi.fn().mockResolvedValue([entry]), insert: vi.fn().mockResolvedValue([entry]) };
    (activity as unknown as { repos: Repositories }).repos = {
      doctorActivity: repository, clinics: { findClinicById: vi.fn().mockResolvedValue([{ timezone: 'Asia/Kolkata' }]) },
    } as unknown as Repositories;
    const app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    app.setGlobalPrefix('v1', { exclude: [{ path: 'internal/(.*)', method: RequestMethod.ALL }] });
    app.useGlobalGuards(new RbacGuard(new Reflector()));
    app.useGlobalFilters(new AllExceptionsFilter(module.get(AppLogger)));
    app.getHttpAdapter().getInstance().addHook('onRequest', (request, _reply, done) => {
      const scopedRequest = request as typeof request & { [AUTH_CONTEXT_KEY]?: AuthContext };
      if (request.headers['x-test-role']) scopedRequest[AUTH_CONTEXT_KEY] = {
        userId, clinicId,
        ...(request.headers['x-test-role'] === 'support' ? { platformRole: 'support' as const } : { clinicRole: request.headers['x-test-role'] as 'doctor' | 'clinic_admin' }),
        ...(request.headers['x-missing-doctor'] ? {} : { doctorId }),
      };
      done();
    });
    const url = `/v1/clinics/${clinicId}/doctor-activity`;
    const headers = { 'x-test-role': 'doctor' };
    try {
      await app.init();
      expect(module.get<JobRegistry>(ADAPTER_TOKENS.JobRegistry).getRegisteredJobTypes()).toContain(JOB_TYPES.CLEANUP_DOCTOR_ACTIVITY);
      const list = await app.inject({ method: 'GET', url, headers });
      expect(list.statusCode).toBe(200);
      expect(list.json()).toMatchObject({ entries: [{ id: entry.id, occurredAt: '2026-11-21T10:00:00.000Z' }], timezone: 'Asia/Kolkata' });
      const manual = await app.inject({ method: 'POST', url, headers, payload: { summary: 'Called a patient.' } });
      expect(manual.statusCode).toBe(404);
      expect(repository.insert).not.toHaveBeenCalled();
      for (const [index, request] of [
        { method: 'GET' as const, url, headers: {} },
        { method: 'GET' as const, url, headers: { 'x-test-role': 'clinic_admin' } },
        { method: 'GET' as const, url, headers: { 'x-test-role': 'support' } },
        { method: 'GET' as const, url, headers: { ...headers, 'x-missing-doctor': 'yes' } },
        { method: 'GET' as const, url: url.replace(clinicId, otherId), headers },
      ].entries()) expect((await app.inject(request)).statusCode).toBe(index === 0 ? 401 : 403);
      expect((await app.inject({ method: 'GET', url: `${url}?from=2026-11-22`, headers })).statusCode).toBe(400);
      expect((await app.inject({ method: 'POST', url, headers, payload: { summary: 'Changed', doctorId: otherId } })).statusCode).toBe(404);
      for (const method of ['PATCH', 'PUT', 'DELETE'] as const) expect((await app.inject({ method, url: `${url}/${entry.id}`, headers, payload: { summary: 'Rewrite' } })).statusCode).toBe(404);
      expect(repository.insert).not.toHaveBeenCalled();
      vi.stubEnv('CRON_SECRET', 'activity-retention-test-secret');
      for (const authorization of ['', 'Bearer wrong-secret']) {
        expect((await app.inject({ method: 'GET', url: '/internal/jobs/doctor-activity-retention', headers: { authorization } })).statusCode).toBe(401);
      }
      const history = await app.inject({ method: 'GET', url: `/v1/clinics/${clinicId}/patients/history?name=Private`, headers });
      expect(history.statusCode).toBe(200);
      expect(repository.insert).not.toHaveBeenCalled();
      const ignored = await app.inject({ method: 'POST', url: `${url}/events`, headers, payload: { event: 'portal_page_viewed', page: 'settings' } });
      expect(ignored.json()).toEqual({ ignored: true });
      expect(repository.insert).not.toHaveBeenCalled();
      expect((await app.inject({ method: 'POST', url: `${url}/events`, headers, payload: { event: 'portal_signed_out' } })).statusCode).toBe(201);
      expect(repository.insert).toHaveBeenLastCalledWith(expect.objectContaining({ clinicId, doctorId, actorUserId: userId, action: 'portal_signed_out', source: 'automatic' }));
      expect(JSON.stringify(repository.insert.mock.calls)).not.toContain('Private');
    } finally { await app.close(); }
  });
});
