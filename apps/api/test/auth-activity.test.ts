import type { MessagingProvider } from '@vaidya/shared';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiEnv } from '@vaidya/config';
import type { Database, DatabaseConnection, DatabaseService, Repositories } from '@vaidya/db';
import { hashPassword } from '../src/common/crypto/password';
import { hashAccountOtp, hashOtp } from '../src/common/crypto/otp';
import { AuthService } from '../src/modules/auth/auth.service';
import { AuthController } from '../src/modules/auth/auth.controller';
import { ClinicRegistrationService } from '../src/modules/auth/clinic-registration.service';
import type { EmailService } from '../src/modules/email/email.service';
import { getApiLogger } from '../src/common/logger/logger.service';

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
  const writeActivity = vi.fn().mockResolvedValue([]);
  const tx = {} as Database;
  const auth = {
    findUserByUsernameOrEmail: vi.fn().mockResolvedValue([user]),
    takePasswordAttempt: vi.fn().mockResolvedValue(true),
    clearPasswordAttempts: vi.fn().mockResolvedValue(undefined),
    createPortalSession: vi.fn().mockResolvedValue(undefined),
    deletePortalSession: vi.fn().mockResolvedValue(true),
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
    { withTransaction: (work) => work(tx) } as DatabaseService,
    { JWT_SECRET: 'auth-activity-secret' } as ApiEnv,
    {} as EmailService,
    {} as MessagingProvider,
  );
  (service as unknown as { repos: Repositories }).repos = {
    auth,
    otp,
    portalActivity: { insertAuthEvent: writeActivity, insertSignOut: writeActivity },
  } as unknown as Repositories;
  return { service, auth, otp, writeActivity, tx };
}
afterEach(() => {
  vi.restoreAllMocks();
});

describe('Portal authentication activity', () => {
  it.each(['doctor', 'clinic_admin'] as const)(
    'signs in as %s and keeps the event in server logs only',
    async (role) => {
      const info = vi.spyOn(getApiLogger(), 'info').mockImplementation(() => {});
      const { service, writeActivity } = setup();
      const result = await service.loginWithUsernamePassword(
        user.email,
        password,
        role,
        'req-login-1',
      );
      expect(info).toHaveBeenCalledWith('Portal sign-in succeeded', {
        event: 'authentication_succeeded',
        user_id: userId,
        request_id: 'req-login-1',
      });
      expect(JSON.stringify(info.mock.calls)).not.toContain(password);
      expect(JSON.stringify(info.mock.calls)).not.toContain(result.access_token);
      const context = await service.authenticateBearerToken(result.access_token);
      expect(context).toMatchObject({ userId, clinicId, clinicRole: role });
      await service.getMe(context);
      await service.authenticateBearerToken(result.access_token);
      expect(info).toHaveBeenCalledOnce();
      expect(writeActivity).not.toHaveBeenCalled();
    },
  );

  it('does not record failed credentials, inactive users, missing role or unlinked doctor profiles', async () => {
    const { service, auth, writeActivity } = setup();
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
    expect(writeActivity).not.toHaveBeenCalled();
  });

  it.each(['doctor', 'clinic_admin'] as const)(
    'records a %s sign-out in the session revocation transaction',
    async (role) => {
      const { service, auth, writeActivity, tx } = setup();
      const token = await service.createAccessToken(userId, { clinicId, clinicRole: role });
      auth.deletePortalSession.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
      await service.revokeAccessToken(token, 'req-logout');
      await service.revokeAccessToken(token, 'req-logout-retry');
      expect(auth.deletePortalSession).toHaveBeenCalledWith(expect.any(String), tx);
      expect(writeActivity).toHaveBeenCalledOnce();
      expect(writeActivity).toHaveBeenCalledWith(
        {
          clinicId,
          actorUserId: userId,
          actorRole: role,
          requestId: 'req-logout',
          ...(role === 'doctor' ? { doctorId } : {}),
        },
        tx,
      );
    },
  );

  it('does not treat creating/restoring a bearer token or loading /me as a new login', async () => {
    const { service, writeActivity } = setup();
    const token = await service.createAccessToken(userId, { clinicId, clinicRole: 'doctor' });
    const auth = await service.authenticateBearerToken(token);
    await service.getMe(auth);
    await service.authenticateBearerToken(token);
    expect(writeActivity).not.toHaveBeenCalled();
  });

  it.each([doctorMembership, adminMembership])(
    'restores the $role membership after OTP sign-in without a portal activity entry',
    async (membership) => {
      const { service, writeActivity } = setup([
        { ...adminMembership, clinicId: otherClinicId },
        membership,
      ]);
      const result = await service.verifyOtp(
        { challenge_id: otherClinicId, otp: '123456', clinic_id: clinicId },
        'req-otp',
      );
      await expect(service.authenticateBearerToken(result.access_token)).resolves.toEqual({
        userId,
        clinicId,
        clinicRole: membership.role,
        doctorId: membership.doctorId ?? undefined,
        sessionExpiresInMs: 172_800_000,
      });
      expect(writeActivity).not.toHaveBeenCalled();
    },
  );

  it('does not record invalid OTPs or email verification as login', async () => {
    const { service, writeActivity, otp } = setup();
    await expect(
      service.verifyOtp({ challenge_id: otherClinicId, otp: '000001' }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
    await expect(service.verifyEmail({ email: user.email, otp: '123456' })).resolves.toEqual({
      ok: true,
    });
    expect(otp.markVerified).toHaveBeenCalledOnce();
    expect(writeActivity).not.toHaveBeenCalled();
  });

  it('does not invent clinic activity for platform/support sessions', async () => {
    const { service, auth, writeActivity } = setup();
    auth.findUserByUsernameOrEmail.mockResolvedValueOnce([{ ...user, platformRole: 'support' }]);
    await expect(service.loginWithUsernamePassword(user.email, password)).resolves.toMatchObject({
      clinics: [],
      user: { platform_role: 'support' },
    });
    expect(writeActivity).not.toHaveBeenCalled();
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
