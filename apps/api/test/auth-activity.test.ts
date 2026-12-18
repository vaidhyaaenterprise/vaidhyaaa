import type { MessagingProvider } from '@vaidya/shared';
import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiEnv } from '@vaidya/config';
import type { DatabaseConnection, DatabaseService, Repositories } from '@vaidya/db';
import { hashPassword } from '../src/common/crypto/password';
import { hashAccountOtp, hashOtp } from '../src/common/crypto/otp';
import { AuthService } from '../src/modules/auth/auth.service';
import { AuthController } from '../src/modules/auth/auth.controller';
import { ClinicRegistrationService } from '../src/modules/auth/clinic-registration.service';
import type { EmailService } from '../src/modules/email/email.service';

const clinicId = '10000000-0000-4000-8000-000000000001';
const doctorId = '20000000-0000-4000-8000-000000000001';
const userId = '30000000-0000-4000-8000-000000000001';
const otherClinicId = '40000000-0000-4000-8000-000000000001';
const password = 'Valid-test-password';
const fields = hashPassword(password);
const user = {
  id: userId,
  name: 'Shared Login',
  email: 'shared@example.test',
  phone: null,
  platformRole: null,
  active: true,
  passwordHash: fields.hash,
  passwordSalt: fields.salt,
};
const adminMembership = { clinicId, role: 'clinic_admin', doctorId: null, active: true };
const doctorMembership = { clinicId, role: 'doctor', doctorId, active: true };
function setup(memberships = [adminMembership, doctorMembership]) {
  const insertAuthEvent = vi.fn().mockResolvedValue([]);
  const auth = {
    findUserByUsernameOrEmail: vi.fn().mockResolvedValue([user]),
    takePasswordAttempt: vi.fn().mockResolvedValue(true),
    clearPasswordAttempts: vi.fn().mockResolvedValue(undefined),
    createPortalSession: vi.fn().mockResolvedValue(undefined),
    findActivePortalSessionUser: vi.fn().mockResolvedValue([{ user, expiresInMs: 172_800_000 }]),
    findUserByIdentifier: vi.fn().mockResolvedValue([user]),
    findUserById: vi.fn().mockResolvedValue([user]),
    listActiveClinicMemberships: vi.fn().mockResolvedValue(memberships),
    touchUserLastLogin: vi.fn().mockResolvedValue([]),
    findActiveOtpChallenge: vi
      .fn()
      .mockResolvedValue([
        {
          id: otherClinicId,
          identifier: user.id,
          purpose: `login:${user.id}`,
          otpHash: hashAccountOtp('123456', 'auth-activity-secret', user, 'login'),
        },
      ]),
    consumeLoginChallenge: vi.fn().mockResolvedValue({ id: user.id, session_version: 0 }),
    rejectOtpChallengeAttempt: vi.fn().mockResolvedValue([]),
  };
  const otp = {
    findLatestForEmail: vi
      .fn()
      .mockResolvedValue([
        {
          id: otherClinicId,
          usedAt: null,
          attempts: 0,
          otpHash: hashOtp('123456', 'auth-activity-secret'),
          expiresAt: new Date(Date.now() + 60_000),
        },
      ]),
    markVerified: vi.fn().mockResolvedValue([]),
  };
  const service = new AuthService(
    { db: {} } as DatabaseConnection,
    {} as DatabaseService,
    { JWT_SECRET: 'auth-activity-secret' } as ApiEnv,
    {} as EmailService,
    {} as MessagingProvider,
  );
  (service as unknown as { repos: Repositories }).repos = {
    auth,
    otp,
    portalActivity: { insertAuthEvent },
  } as unknown as Repositories;
  return { service, auth, otp, insertAuthEvent };
}
afterEach(() => {
  vi.restoreAllMocks();
});

describe('Actual successful portal sign-ins', () => {
  it.each(['doctor', 'clinic_admin'] as const)(
    'records the selected %s role for a shared username exactly once',
    async (role) => {
      const { service, insertAuthEvent } = setup();
      const result = await service.loginWithUsernamePassword(
        user.email,
        password,
        role,
        'req-login-1',
      );
      expect(insertAuthEvent).toHaveBeenCalledOnce();
      expect(insertAuthEvent).toHaveBeenCalledWith({
        clinicId,
        actorUserId: userId,
        actorRole: role,
        ...(role === 'doctor' ? { doctorId } : {}),
        requestId: 'req-login-1',
      });
      expect(JSON.stringify(insertAuthEvent.mock.calls)).not.toContain(password);
      expect(JSON.stringify(insertAuthEvent.mock.calls)).not.toContain(result.access_token);
      const context = await service.authenticateBearerToken(result.access_token);
      await service.getMe(context);
      await service.authenticateBearerToken(result.access_token);
      expect(insertAuthEvent).toHaveBeenCalledTimes(1);
    },
  );

  it('does not record failed credentials, inactive users, missing role or unlinked doctor profiles', async () => {
    const { service, auth, insertAuthEvent } = setup();
    await expect(
      service.loginWithUsernamePassword(user.email, 'wrong', 'doctor'),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    auth.findUserByUsernameOrEmail.mockResolvedValueOnce([{ ...user, active: false }]);
    await expect(
      service.loginWithUsernamePassword(user.email, password, 'doctor'),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    auth.listActiveClinicMemberships.mockResolvedValueOnce([adminMembership]);
    await expect(
      service.loginWithUsernamePassword(user.email, password, 'doctor'),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    auth.listActiveClinicMemberships.mockResolvedValueOnce([
      { ...doctorMembership, doctorId: null },
    ]);
    await expect(
      service.loginWithUsernamePassword(user.email, password, 'doctor'),
    ).rejects.toMatchObject({ code: 'DOCTOR_NOT_OWNER' });
    expect(insertAuthEvent).not.toHaveBeenCalled();
  });

  it('uses stable request identity for retry deduplication and fresh identities for separate sign-ins', async () => {
    const { service, insertAuthEvent } = setup();
    await service.loginWithUsernamePassword(user.email, password, 'doctor', 'req-same');
    await service.loginWithUsernamePassword(user.email, password, 'doctor', 'req-same');
    expect(insertAuthEvent.mock.calls[0]).toEqual(insertAuthEvent.mock.calls[1]);
    await service.loginWithUsernamePassword(user.email, password, 'doctor');
    await service.loginWithUsernamePassword(user.email, password, 'doctor');
    expect(insertAuthEvent.mock.calls[2]![0].requestId).not.toBe(
      insertAuthEvent.mock.calls[3]![0].requestId,
    );
  });

  it('keeps valid credential handling available during an activity write failure', async () => {
    const warning = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const { service, insertAuthEvent } = setup();
    insertAuthEvent.mockRejectedValueOnce(new Error(`must not expose ${password}`));
    await expect(
      service.loginWithUsernamePassword(user.email, password, 'doctor'),
    ).resolves.toMatchObject({ access_token: expect.any(String) });
    expect(warning).toHaveBeenCalledOnce();
    expect(warning).toHaveBeenCalledWith('A successful portal sign-in could not be recorded.');
    expect(JSON.stringify(warning.mock.calls)).not.toContain(password);
  });

  it('does not treat creating/restoring a bearer token or loading /me as a new login', async () => {
    const { service, insertAuthEvent } = setup();
    const token = await service.createAccessToken(userId, { clinicId, clinicRole: 'doctor' });
    const auth = await service.authenticateBearerToken(token);
    await service.getMe(auth);
    await service.authenticateBearerToken(token);
    expect(insertAuthEvent).not.toHaveBeenCalled();
  });

  it('records successful OTP sign-in and restores the verified clinic membership', async () => {
    const { service, insertAuthEvent } = setup([
      { ...adminMembership, clinicId: otherClinicId },
      doctorMembership,
    ]);
    const result = await service.verifyOtp(
      { challenge_id: otherClinicId, otp: '123456', clinic_id: clinicId },
      'req-otp',
    );
    await expect(service.authenticateBearerToken(result.access_token)).resolves.toEqual({
      userId,
      clinicId,
      clinicRole: 'doctor',
      doctorId,
      sessionExpiresInMs: 172_800_000,
    });
    expect(insertAuthEvent).toHaveBeenCalledOnce();
    expect(insertAuthEvent).toHaveBeenCalledWith({
      clinicId,
      actorUserId: userId,
      actorRole: 'doctor',
      doctorId,
      requestId: 'req-otp',
    });
    expect(JSON.stringify(insertAuthEvent.mock.calls)).not.toContain('123456');
  });

  it('does not record invalid OTPs or email verification as login', async () => {
    const { service, insertAuthEvent, otp } = setup();
    await expect(
      service.verifyOtp({ challenge_id: otherClinicId, otp: '000001' }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(service.verifyEmail({ email: user.email, otp: '123456' })).resolves.toEqual({
      ok: true,
    });
    expect(otp.markVerified).toHaveBeenCalledOnce();
    expect(insertAuthEvent).not.toHaveBeenCalled();
  });

  it('does not invent clinic activity for platform/support sessions', async () => {
    const { service, auth, insertAuthEvent } = setup();
    auth.findUserByUsernameOrEmail.mockResolvedValueOnce([{ ...user, platformRole: 'support' }]);
    await expect(service.loginWithUsernamePassword(user.email, password)).resolves.toMatchObject({
      clinics: [],
      user: { platform_role: 'support' },
    });
    expect(insertAuthEvent).not.toHaveBeenCalled();
  });
});

describe('Sign-in endpoint request identity', () => {
  it('forwards the stable browser request identity for password and OTP requests', async () => {
    const login = vi.fn().mockResolvedValue({ access_token: 'test-token' });
    const verifyOtp = vi.fn().mockResolvedValue({ access_token: 'test-token' });
    const module = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: AuthService, useValue: { loginWithUsernamePassword: login, verifyOtp } },
        { provide: ClinicRegistrationService, useValue: {} },
      ],
    }).compile();
    const app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    app.setGlobalPrefix('v1');
    try {
      await app.init();
      const response = await app.inject({
        method: 'POST',
        url: '/v1/auth/login',
        headers: { 'x-request-id': 'req-stable-retry' },
        payload: { username: user.email, password, role: 'doctor' },
      });
      expect(response.statusCode).toBe(201);
      expect(login).toHaveBeenCalledOnce();
      expect(login).toHaveBeenCalledWith(user.email, password, 'doctor', 'req-stable-retry');
      expect(
        (
          await app.inject({
            method: 'POST',
            url: '/v1/auth/verify-otp',
            headers: { 'x-request-id': 'req-stable-otp' },
            payload: { challenge_id: otherClinicId, otp: '123456', clinic_id: clinicId },
          })
        ).statusCode,
      ).toBe(201);
      expect(verifyOtp).toHaveBeenCalledOnce();
      expect(verifyOtp).toHaveBeenCalledWith(
        { challenge_id: otherClinicId, otp: '123456', clinic_id: clinicId },
        'req-stable-otp',
      );
    } finally {
      await app.close();
    }
  });
});
