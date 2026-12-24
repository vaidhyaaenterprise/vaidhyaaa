import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ApiEnv } from '@vaidya/config';
import {
  clinicUsers,
  closeDatabaseConnection,
  createDatabaseConnection,
  createRepositories,
  DatabaseService,
  eq,
  users,
  type DatabaseConnection,
} from '@vaidya/db';
import type { MessagingProvider } from '@vaidya/shared';

import { hashPassword } from '../src/common/crypto/password';
import { AuthService } from '../src/modules/auth/auth.service';
import { PhoneVerificationService } from '../src/modules/auth/phone-verification.service';
import type { EmailService } from '../src/modules/email/email.service';
import { getTestDatabaseUrl, prepareTestDatabase } from './db-setup';
import { SEED } from './test-constants';

describe('Verified account phone factors', () => {
  let connection: DatabaseConnection;
  const password = 'Valid-test-password';
  const credential = hashPassword(password);

  beforeAll(async () => {
    await prepareTestDatabase();
    connection = createDatabaseConnection(getTestDatabaseUrl());
  });

  afterAll(async () => {
    if (connection) await closeDatabaseConnection(connection);
  });

  async function account(phone: string, email?: string, invited = true) {
    const [user] = await connection.db
      .insert(users)
      .values({
        phone,
        email,
        ...(email ? { passwordHash: credential.hash, passwordSalt: credential.salt } : {}),
      })
      .returning();
    await connection.db.insert(clinicUsers).values({
      clinicId: SEED.CLINIC_ID,
      userId: user!.id,
      role: 'clinic_admin',
      invitedByUserId: invited ? SEED.CLINIC_ADMIN_ID : null,
    });
    return user!;
  }

  function services() {
    const env = {
      JWT_SECRET: 'account-phone-test-secret',
      APP_ENV: 'local',
      NODE_ENV: 'test',
      EVOLUTION_ENABLED: true,
      WHATSAPP_DEFAULT_COUNTRY_CODE: '91',
    } as ApiEnv;
    const sendWhatsApp = vi
      .fn<MessagingProvider['sendWhatsApp']>()
      .mockResolvedValue({ providerMessageId: 'mock-whatsapp' });
    const sendPasswordResetCode = vi.fn().mockResolvedValue({ messageId: 'mock-email' });
    const messaging = { sendWhatsApp } as unknown as MessagingProvider;
    return {
      auth: new AuthService(
        connection,
        new DatabaseService(connection.db),
        env,
        { sendPasswordResetCode } as unknown as EmailService,
        messaging,
      ),
      phones: new PhoneVerificationService(connection, env, messaging),
      sendWhatsApp,
      sendPasswordResetCode,
      lastWhatsAppCode: () => String(sendWhatsApp.mock.lastCall?.[0].payload.otp),
      repos: createRepositories(connection.db),
    };
  }

  it('verifies an invited phone-only account after its first successful sign-in', async () => {
    const user = await account('9000000411');
    const h = services();
    const challenge = await h.auth.requestOtp(user.phone!);
    expect((await h.repos.auth.findUserById(user.id))[0]?.phoneVerifiedAt).toBeNull();
    const input = { ...challenge, otp: h.lastWhatsAppCode() };
    const attempts = await Promise.allSettled([h.auth.verifyOtp(input), h.auth.verifyOtp(input)]);
    expect(attempts.filter((result) => result.status === 'fulfilled')).toEqual([
      expect.objectContaining({
        value: expect.objectContaining({ user: expect.objectContaining({ id: user.id }) }),
      }),
    ]);
    expect(attempts.filter((result) => result.status === 'rejected')).toHaveLength(1);
    const [verified] = await h.repos.auth.findUserById(user.id);
    expect(verified?.phoneVerifiedAt).toBeInstanceOf(Date);
    expect(verified?.phoneInviteRedeemedAt).toBeInstanceOf(Date);
    expect(verified?.otpFactorVersion).toBe(1);

    await connection.db.update(users).set({ phone: '9000000417' }).where(eq(users.id, user.id));
    await expect(h.auth.requestOtp('9000000417')).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(h.sendWhatsApp).toHaveBeenCalledOnce();
  });

  it('requires an existing invitation to enroll a phone-only account', async () => {
    const user = await account('9000000412', undefined, false);
    const h = services();
    await expect(h.auth.requestOtp(user.phone!)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(h.sendWhatsApp).not.toHaveBeenCalled();
  });

  it('keeps password sign-in and email recovery available before confirming the phone', async () => {
    const email = 'pending-factor@example.test';
    const user = await account('9000000413', email);
    const h = services();
    await expect(h.auth.requestOtp(user.phone!)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      h.auth.loginWithUsernamePassword(email, password, 'clinic_admin'),
    ).resolves.toHaveProperty('access_token');
    await expect(h.auth.forgotPassword({ email })).resolves.toEqual({ ok: true });
    expect(h.sendPasswordResetCode).toHaveBeenCalledOnce();
    expect(h.sendWhatsApp).not.toHaveBeenCalled();
  });

  it('allows verified WhatsApp delivery and retires old codes when the saved number changes', async () => {
    const email = 'verified-factor@example.test';
    const user = await account('9000000414', email);
    const h = services();
    const identity = {
      userId: user.id,
      clinicRole: 'clinic_admin' as const,
      clinicId: SEED.CLINIC_ID,
    };
    const verification = await h.phones.request(identity, user.phone!);
    await expect(
      h.phones.verify(identity, { ...verification, otp: h.lastWhatsAppCode() }),
    ).resolves.toEqual({ verified: true, phone: '+919000000414' });

    const login = await h.auth.requestOtp(email);
    const loginCode = h.lastWhatsAppCode();
    await h.auth.forgotPassword({ email });
    const resetCode = h.lastWhatsAppCode();
    expect(h.sendPasswordResetCode).toHaveBeenCalledWith(email, resetCode);
    expect(h.sendWhatsApp).toHaveBeenCalledWith(
      expect.objectContaining({
        recipient: '919000000414',
        payload: { otp: resetCode, purpose: 'password reset' },
      }),
    );

    await connection.db.update(users).set({ phone: '+919000000415' }).where(eq(users.id, user.id));
    const [changed] = await h.repos.auth.findUserById(user.id);
    expect(changed?.phoneVerifiedAt).toBeNull();
    await expect(h.auth.verifyOtp({ ...login, otp: loginCode })).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    });
    await expect(
      h.auth.resetPassword({
        email,
        otp: resetCode,
        new_password: 'Another-valid-password',
        confirm_password: 'Another-valid-password',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });

  it('rejects a phone confirmation issued before a password change', async () => {
    const user = await account('9000000416', 'changed-credentials@example.test');
    const h = services();
    const identity = { userId: user.id };
    const challenge = await h.phones.request(identity, user.phone!);
    await h.repos.users.updatePasswordHash(user.id, hashPassword('Another-valid-password'));
    await expect(
      h.phones.verify(identity, { ...challenge, otp: h.lastWhatsAppCode() }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect((await h.repos.auth.findUserById(user.id))[0]?.phoneVerifiedAt).toBeNull();
  });
});
