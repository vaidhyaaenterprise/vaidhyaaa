import { Controller, Get, RequestMethod } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseConnection, Repositories } from '@vaidya/db';
import type { ApiEnv } from '@vaidya/config';
import type { AuthContext } from '@vaidya/shared';
import { API_ENV, ApiConfigModule } from '../src/config/api-config.module';
import { AUTH_CONTEXT_KEY } from '../src/common/guards/auth.guard';
import { RbacGuard } from '../src/common/guards/rbac.guard';
import { ApiResponseInterceptor } from '../src/common/interceptors/api-response.interceptor';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { AuditModule } from '../src/modules/audit/audit.module';
import { PortalActivityService } from '../src/modules/audit/portal-activity.service';
import { DoctorActivityService } from '../src/modules/audit/doctor-activity.service';
import { DATABASE_CONNECTION } from '../src/modules/database/database.module';
import { DatabaseLifecycleService } from '../src/modules/database/database-lifecycle.service';
import { AppLogger } from '../src/common/logger/logger.service';

const clinicId = '10000000-0000-4000-8000-000000000001';
const doctorId = '20000000-0000-4000-8000-000000000001';
const userId = '30000000-0000-4000-8000-000000000001';
const otherId = '40000000-0000-4000-8000-000000000001';
const entry = { id: '50000000-0000-4000-8000-000000000001', action: 'manual_activity_added', source: 'manual', summary: 'Called a patient.', createdAt: new Date('2026-11-21T10:00:00.000Z'), actorRole: 'clinic_admin', actorName: 'Manager', doctorId: null };

@Controller('clinics/:clinicId/patients/history')
class ClinicClinicalController {
  @Get()
  searchPatientHistory() { return { patients: [{ id: 'patient-1' }, { id: 'patient-2' }] }; }
}

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('Administrator activity HTTP scope and real API envelopes', () => {
  it('isolates admin and doctor feeds, validates filters and keeps original entries read-only', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-21T12:00:00.000Z'));
    const module = await Test.createTestingModule({ imports: [ApiConfigModule, AuditModule], controllers: [ClinicClinicalController] })
      .overrideProvider(DATABASE_CONNECTION).useValue({ db: {} } as DatabaseConnection)
      .overrideProvider(DatabaseLifecycleService).useValue({ onApplicationShutdown: vi.fn() })
      .compile();
    const administratorRepository = { listClinic: vi.fn().mockResolvedValue([entry]), insertAdmin: vi.fn().mockResolvedValue([entry]) };
    const doctorRepository = { insert: vi.fn().mockResolvedValue([entry]) };
    (module.get(PortalActivityService) as unknown as { repos: Repositories }).repos = {
      portalActivity: administratorRepository, clinics: { findClinicById: vi.fn().mockResolvedValue([{ timezone: 'Asia/Kolkata' }]) },
      clinical: { listDoctors: vi.fn().mockResolvedValue([{ id: doctorId, name: 'Dr Asha' }]) },
      users: { findUserById: vi.fn().mockResolvedValue([{ name: 'Manager' }]) },
    } as unknown as Repositories;
    (module.get(DoctorActivityService) as unknown as { repos: Repositories }).repos = { doctorActivity: doctorRepository } as unknown as Repositories;
    const app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    app.setGlobalPrefix('v1', { exclude: [{ path: 'internal/(.*)', method: RequestMethod.ALL }] });
    app.useGlobalGuards(new RbacGuard(new Reflector()));
    app.useGlobalFilters(new AllExceptionsFilter(module.get(AppLogger)));
    app.useGlobalInterceptors(new ApiResponseInterceptor(module.get<ApiEnv>(API_ENV), new Reflector()));
    app.getHttpAdapter().getInstance().addHook('onRequest', (request, _reply, done) => {
      const scopedRequest = request as typeof request & { [AUTH_CONTEXT_KEY]?: AuthContext };
      if (request.headers['x-test-role']) scopedRequest[AUTH_CONTEXT_KEY] = {
        userId, clinicId, doctorId,
        ...(request.headers['x-test-role'] === 'support' ? { platformRole: 'support' as const } : { clinicRole: request.headers['x-test-role'] as 'doctor' | 'clinic_admin' }),
      };
      done();
    });
    const url = `/v1/clinics/${clinicId}/activity-log`;
    const headers = { 'x-test-role': 'clinic_admin' };
    try {
      await app.init();
      const list = await app.inject({ method: 'GET', url, headers });
      expect(list.statusCode).toBe(200);
      expect(list.json()).toMatchObject({ data: { entries: [{ id: entry.id, actorRole: 'clinic_admin', actorName: 'Manager' }], doctors: [{ id: doctorId }], timezone: 'Asia/Kolkata' } });
      expect((await app.inject({ method: 'POST', url, headers, payload: { summary: 'Called a patient.' } })).statusCode).toBe(404);
      expect(administratorRepository.insertAdmin).not.toHaveBeenCalled();
      expect((await app.inject({ method: 'GET', url })).statusCode).toBe(401);
      for (const request of [
        { method: 'GET' as const, url, headers: { 'x-test-role': 'doctor' } },
        { method: 'GET' as const, url, headers: { 'x-test-role': 'support' } },
        { method: 'GET' as const, url: url.replace(clinicId, otherId), headers },
        { method: 'GET' as const, url: `/v1/clinics/${clinicId}/doctor-activity`, headers },
      ]) expect((await app.inject(request)).statusCode).toBe(403);
      expect((await app.inject({ method: 'GET', url: `${url}?doctor_id=${otherId}`, headers })).statusCode).toBe(404);
      expect((await app.inject({ method: 'GET', url: `${url}?from=2026-08-20`, headers })).statusCode).toBe(400);
      expect((await app.inject({ method: 'GET', url: `${url}?doctor_id=${doctorId}&actor_role=clinic_admin`, headers })).statusCode).toBe(400);
      expect((await app.inject({ method: 'POST', url, headers, payload: { summary: 'Forged', actorRole: 'doctor' } })).statusCode).toBe(404);
      for (const method of ['PATCH', 'PUT', 'DELETE'] as const) expect((await app.inject({ method, url: `${url}/${entry.id}`, headers, payload: { summary: 'Rewrite' } })).statusCode).toBe(404);
      expect(administratorRepository.insertAdmin).not.toHaveBeenCalled();
      const historyUrl = `/v1/clinics/${clinicId}/patients/history?name=Private`;
      const history = await app.inject({ method: 'GET', url: historyUrl, headers });
      expect(history.json()).toMatchObject({ data: { patients: [{ id: 'patient-1' }, { id: 'patient-2' }] } });
      expect(administratorRepository.insertAdmin).not.toHaveBeenCalled();
      expect(doctorRepository.insert).not.toHaveBeenCalled();
      expect((await app.inject({ method: 'GET', url: historyUrl, headers: { 'x-test-role': 'doctor' } })).statusCode).toBe(200);
      expect(doctorRepository.insert).not.toHaveBeenCalled();
      expect(administratorRepository.insertAdmin).not.toHaveBeenCalled();
      const ignored = await app.inject({ method: 'POST', url: `${url}/events`, headers, payload: { event: 'inbox_item_viewed' } });
      expect(ignored.json()).toMatchObject({ data: { ignored: true } });
      expect(administratorRepository.insertAdmin).not.toHaveBeenCalled();
      const legacyLogout = await app.inject({ method: 'POST', url: `${url}/events`, headers, payload: { event: 'portal_signed_out' } });
      expect(legacyLogout.statusCode).toBe(201);
      expect(legacyLogout.json()).toMatchObject({ data: { ignored: true } });
      expect(administratorRepository.insertAdmin).not.toHaveBeenCalled();
      expect(JSON.stringify(administratorRepository.insertAdmin.mock.calls)).not.toContain('Private');
    } finally { await app.close(); }
  });
});
