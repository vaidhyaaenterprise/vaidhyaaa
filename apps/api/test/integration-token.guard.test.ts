import { Controller, Get, Req, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { FastifyRequest } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiEnv } from '@vaidya/config';
import { ADAPTER_TOKENS } from '@vaidya/shared';

import { IntegrationTokenGuard } from '../src/common/guards/integration-token.guard';
import { AuthGuard, getAuthContext } from '../src/common/guards/auth.guard';
import { RbacGuard } from '../src/common/guards/rbac.guard';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import type { AppLogger } from '../src/common/logger/logger.service';
import { API_ENV } from '../src/config/api-config.module';
import { AppointmentStatusVerificationService } from '../src/modules/sarvam-tools/appointment-status-verification.service';
import { SarvamToolsController } from '../src/modules/sarvam-tools/sarvam-tools.controller';
import { ConversationController } from '../src/modules/conversation/conversation.controller';
import { ConversationService } from '../src/modules/conversation/conversation.service';
import { VoiceController } from '../src/modules/voice/voice.controller';
import { VoiceCallSessionServiceImpl } from '../src/modules/voice/voice-call-session.service';
import { HealthController } from '../src/modules/health/health.controller';
import { HealthService } from '../src/modules/health/health.service';
import { AuthController } from '../src/modules/auth/auth.controller';
import { AuthService } from '../src/modules/auth/auth.service';
import { ClinicRegistrationService } from '../src/modules/auth/clinic-registration.service';
import { DATABASE_CONNECTION } from '../src/modules/database/database.module';
import { SlotService } from '../src/modules/slots/slot.service';
import { SlotHoldService } from '../src/modules/slots/slot-hold.service';
import { BookingAppointmentService } from '../src/modules/booking/booking-appointment.service';
import { KnowledgeSearchService } from '../src/modules/knowledge/knowledge-search.service';
import { AppointmentLookupService } from '../src/modules/patient-action/appointment-lookup.service';
import { StaffNotificationService } from '../src/modules/patient-action/staff-notification.service';

const TOKEN = 'integration-test-current-token-0123456789abcdef';
const PREVIOUS = 'integration-test-previous-token-0123456789abcdef';
const callerSessionId = '00000000-0000-4000-8000-000000000019';

describe('IntegrationTokenGuard credential validation', () => {
  function authorize(headers: Record<string, unknown>, env: Partial<ApiEnv> = {}) {
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({ headers }),
        getResponse: () => ({ header: vi.fn() }),
      }),
    } as unknown as ExecutionContext;
    return new IntegrationTokenGuard({
      INTEGRATION_API_TOKEN: TOKEN,
      ...env,
    } as ApiEnv).canActivate(context);
  }

  it.each([
    {},
    { 'x-api-key': '' },
    { 'x-api-key': 'x'.repeat(TOKEN.length) },
    { 'x-api-key': `${TOKEN}extra` },
    { 'x-api-key': `${TOKEN}, ${TOKEN}` },
    { 'x-api-key': [TOKEN, TOKEN] },
    { 'x-api-key': 'x'.repeat(257) },
    { 'x-api-key': `${TOKEN}\n` },
    { authorization: `Basic ${TOKEN}` },
    { authorization: `Bearer ${TOKEN} extra` },
    { authorization: `Bearer ${TOKEN}, Bearer ${TOKEN}` },
    { authorization: [`Bearer ${TOKEN}`] },
    { 'x-api-key': 'invalid', authorization: `Bearer ${TOKEN}` },
  ])('rejects absent, malformed or incorrect credentials: %j', (headers) => {
    expect(() => authorize(headers)).toThrow(UnauthorizedException);
  });

  it('accepts either header without confusing a false or absent match with success', () => {
    expect(authorize({ 'x-api-key': TOKEN })).toBe(true);
    expect(authorize({ authorization: `Bearer ${TOKEN}` })).toBe(true);
    expect(authorize({ authorization: `bearer ${TOKEN}` })).toBe(true);
  });

  it('accepts a previous token only during an explicitly configured rotation window', () => {
    expect(authorize({ 'x-api-key': PREVIOUS }, { INTEGRATION_API_TOKEN_PREVIOUS: PREVIOUS })).toBe(
      true,
    );
    expect(() => authorize({ 'x-api-key': PREVIOUS })).toThrow(UnauthorizedException);
  });

  it('fails closed when unconfigured, even in dev auth or with only a previous key', () => {
    expect(() =>
      authorize({ 'x-api-key': TOKEN }, { INTEGRATION_API_TOKEN: undefined, AUTH_MODE: 'dev' }),
    ).toThrow(UnauthorizedException);
    expect(() =>
      authorize(
        { 'x-api-key': PREVIOUS },
        {
          INTEGRATION_API_TOKEN: undefined,
          INTEGRATION_API_TOKEN_PREVIOUS: PREVIOUS,
        },
      ),
    ).toThrow(UnauthorizedException);
  });
});

@Controller('clinics/:clinicId/integration-auth-test')
class PortalController {
  @Get()
  read(@Req() request: FastifyRequest) {
    return { userId: getAuthContext(request).userId };
  }
}

describe('integration authentication over real HTTP routes', () => {
  let app: NestFastifyApplication;
  const clinicId = '00000000-0000-0000-0000-000000000001';
  const booking = vi.fn().mockResolvedValue({
    appointment: { id: 'appointment-1', status: 'confirmed' },
    hold: { id: 'hold-1' },
  });
  const patientNames = vi.fn().mockResolvedValue([{ patientName: 'Patient' }]);
  const findClinicById = vi.fn().mockResolvedValue([{ id: clinicId, deletedAt: null }]);
  const upsert = vi.fn().mockResolvedValue([{ id: 'patient-1' }]);
  const logger = { error: vi.fn(), warn: vi.fn() };
  const env = {
    AUTH_MODE: 'jwt',
    NODE_ENV: 'test',
    APP_ENV: 'local',
    INTEGRATION_API_TOKEN: TOKEN,
  } as ApiEnv;
  const auth = {
    authenticateBearerToken: vi.fn(async (token: string) => {
      if (token !== 'portal-user-jwt') throw new UnauthorizedException();
      return { userId: 'user-1', clinicId, clinicRole: 'clinic_admin' };
    }),
    loginWithUsernamePassword: vi.fn().mockResolvedValue({ token: 'portal-user-jwt' }),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [
        SarvamToolsController,
        ConversationController,
        VoiceController,
        HealthController,
        AuthController,
        PortalController,
      ],
      providers: [
        { provide: API_ENV, useValue: env },
        { provide: DATABASE_CONNECTION, useValue: { db: {} } },
        {
          provide: BookingAppointmentService,
          useValue: { createAppointmentFromFreshHold: booking },
        },
        {
          provide: HealthService,
          useValue: {
            getInfraStatus: vi.fn().mockResolvedValue({ database: 'ok', redis_connected: null }),
          },
        },
        { provide: AuthService, useValue: auth },
        ...[
          ConversationService,
          VoiceCallSessionServiceImpl,
          ClinicRegistrationService,
          SlotService,
          SlotHoldService,
          KnowledgeSearchService,
          AppointmentLookupService,
          AppointmentStatusVerificationService,
          StaffNotificationService,
          ADAPTER_TOKENS.ServiceRouterAdapter,
        ].map((provide) => ({ provide, useValue: {} })),
      ],
    }).compile();
    app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
      logger: false,
    });
    app.setGlobalPrefix('v1');
    app.useGlobalGuards(
      new AuthGuard(new Reflector(), env, auth as unknown as AuthService),
      new RbacGuard(new Reflector()),
    );
    app.useGlobalFilters(new AllExceptionsFilter(logger as unknown as AppLogger));
    Object.defineProperty(app.get(SarvamToolsController), 'repos', {
      value: {
        clinics: { findClinicById },
        patients: { listNamesByPhoneAndService: patientNames, upsertByPhone: upsert },
        conversationSessions: {
          findById: vi.fn().mockResolvedValue([
            {
              id: callerSessionId,
              channel: 'voice_call',
              status: 'active',
              verifiedCallerPhone: '+919876543210',
              createdAt: new Date(),
            },
          ]),
        },
        clinical: {
          listServices: vi.fn().mockResolvedValue([
            {
              id: 'service-1',
              serviceKey: 'general_consultation',
              serviceName: 'General',
              active: true,
            },
          ]),
          listActiveDoctorServices: vi
            .fn()
            .mockResolvedValue([
              { doctorId: 'doctor-1', doctorName: 'Doctor', clinicServiceId: 'service-1' },
            ]),
        },
      },
    });
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });
  beforeEach(() => vi.clearAllMocks());
  afterAll(async () => app?.close());

  it.each([
    ['GET', '/v1/api/tools/clinic-by-phone'],
    ['GET', '/v1/api/tools/clinic-info'],
    ['GET', '/v1/api/tools/list-services'],
    ['GET', '/v1/api/tools/recommend-service'],
    ['GET', '/v1/api/tools/search-knowledge'],
    ['GET', '/v1/api/tools/appointment-status'],
    ['POST', '/v1/api/tools/appointment-status/request-code'],
    ['POST', '/v1/api/tools/appointment-status/verify-code'],
    ['GET', '/v1/api/tools/patient-names'],
    ['GET', '/v1/api/tools/patient-doctor'],
    ['GET', '/v1/api/tools/check-slots'],
    ['POST', '/v1/api/tools/create-appointment'],
    ['POST', '/v1/api/tools/create-appointment-fast'],
    ['POST', '/v1/api/tools/cancel-appointment'],
    ['POST', '/v1/api/tools/reschedule-appointment'],
    ['POST', '/v1/api/tools/record-call'],
    ['POST', '/v1/api/tools/request-callback'],
    ['POST', '/v1/conversations'],
    ['GET', '/v1/conversations/session-id'],
    ['POST', '/v1/conversations/session-id/messages'],
    ['POST', '/v1/voice/calls/incoming'],
    ['POST', '/v1/voice/calls/call-id/transcript-turn'],
    ['POST', '/v1/voice/calls/call-id/events'],
    ['POST', '/v1/voice/calls/call-id/recording-ready'],
    ['GET', '/v1/health/infra'],
  ] as const)('requires a token before reading or writing through %s %s', async (method, url) => {
    const response = await app.inject({ method, url });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ error: { code: 'UNAUTHORIZED' } });
    expect(response.headers['cache-control']).toBe('no-store, private');
    expect(patientNames).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
    expect(booking).not.toHaveBeenCalled();
  });

  it('ignores tokens in query/body and forged origin or dev identity headers', async () => {
    const response = await app.inject({
      method: 'POST',
      url: `/v1/api/tools/create-appointment-fast?api_key=${TOKEN}`,
      payload: { api_key: TOKEN, token: TOKEN },
      headers: {
        origin: 'https://vaidhyaa.vercel.app',
        'x-dev-user-id': 'user-1',
        'x-forwarded-host': 'vaidhyaa.vercel.app',
      },
    });
    expect(response.statusCode).toBe(401);
    expect(booking).not.toHaveBeenCalled();
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(TOKEN);
    expect(response.body).not.toContain(TOKEN);
  });

  it('allows an authorized lookup and rejects an incorrect token without hitting the repository', async () => {
    const url = `/v1/api/tools/patient-names?clinic_id=${clinicId}&session_id=${callerSessionId}&phone=9876543210&service_key=general_consultation`;
    expect(
      (await app.inject({ method: 'GET', url, headers: { 'x-api-key': 'x'.repeat(64) } }))
        .statusCode,
    ).toBe(401);
    expect(patientNames).not.toHaveBeenCalled();
    const response = await app.inject({ method: 'GET', url, headers: { 'x-api-key': TOKEN } });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ found: true, patientNamesText: 'Patient' });
    expect(patientNames).toHaveBeenCalledOnce();
    expect(response.body).not.toContain(TOKEN);
  });

  it('accepts hosted tool requests and enforces the configured operation scopes', async () => {
    const previousAppEnv = env.APP_ENV;
    env.APP_ENV = 'production';
    env.INTEGRATION_API_SCOPES = ['tools:read'];
    const headers = { 'x-api-key': TOKEN };
    try {
      const allowed = await app.inject({
        method: 'GET',
        url: `/v1/api/tools/patient-names?clinic_id=${clinicId}&session_id=${callerSessionId}&phone=9876543210&service_key=general_consultation`,
        headers,
      });
      expect(allowed.statusCode).toBe(200);
      const readOnly = await app.inject({
        method: 'POST',
        url: '/v1/api/tools/create-appointment-fast',
        payload: { clinic_id: clinicId },
        headers,
      });
      expect(readOnly.statusCode).toBe(403);
      expect(patientNames).toHaveBeenCalledOnce();
      expect(booking).not.toHaveBeenCalled();
    } finally {
      env.APP_ENV = previousAppEnv;
      delete env.INTEGRATION_API_SCOPES;
    }
  });

  it('blocks tool access for a deleted clinic even with a valid integration token', async () => {
    findClinicById.mockResolvedValueOnce([{ id: clinicId, deletedAt: new Date() }]);
    const response = await app.inject({
      method: 'GET',
      url: `/v1/api/tools/patient-names?clinic_id=${clinicId}&session_id=${callerSessionId}&phone=9876543210&service_key=general_consultation`,
      headers: { 'x-api-key': TOKEN },
    });
    expect(response.statusCode, response.body).toBe(404);
    expect(patientNames).not.toHaveBeenCalled();
  });

  it('allows an authorized booking using a bearer integration token', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/v1/api/tools/create-appointment-fast',
      headers: { authorization: `Bearer ${TOKEN}` },
      payload: {
        clinic_id: clinicId,
        session_id: 'session-1',
        patient_name: 'Patient',
        phone: '9876543210',
        doctor_id: 'doctor-1',
        clinic_service_id: 'service-1',
        reason_for_visit: 'General check-up',
        date: '2026-12-15',
        slot_id: 'slot-1',
        is_followup: true,
      },
    });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ status: 'confirmed', isFollowup: true });
    expect(booking).toHaveBeenCalledWith(expect.objectContaining({ isFollowup: true }));
  });

  it('keeps login and basic health public without giving the key portal permissions', async () => {
    expect((await app.inject({ method: 'GET', url: '/v1/health' })).statusCode).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/v1/auth/login',
          payload: { username: 'doctor', password: 'example-password' },
        })
      ).statusCode,
    ).toBe(201);
    const url = `/v1/clinics/${clinicId}/integration-auth-test`;
    expect(
      (await app.inject({ method: 'GET', url, headers: { 'x-api-key': TOKEN } })).statusCode,
    ).toBe(401);
    expect(
      (await app.inject({ method: 'GET', url, headers: { authorization: `Bearer ${TOKEN}` } }))
        .statusCode,
    ).toBe(401);
    expect(
      (
        await app.inject({
          method: 'GET',
          url,
          headers: { authorization: 'Bearer portal-user-jwt' },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/v1/clinics/other-clinic/integration-auth-test',
          headers: { authorization: 'Bearer portal-user-jwt', 'x-api-key': TOKEN },
        })
      ).statusCode,
    ).toBe(403);
  });
});
