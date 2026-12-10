import { Logger } from '@nestjs/common';
import { type DatabaseConnection } from '@vaidya/db';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type EmailService } from '../src/modules/email/email.service';
import { type NotificationOutboxService } from '../src/modules/notification/notification-outbox.service';
import {
  UserManagementEmailService,
  type UserManagementEmailInput,
} from '../src/modules/notification/user-management-email.service';

function member(
  id: string,
  userId: string,
  role = 'clinic_admin',
  email: string | null = `${userId}@example.test`,
) {
  return {
    membership: {
      id,
      userId,
      clinicId: 'clinic-1',
      role,
      active: true,
      deletedAt: null as Date | null,
    },
    user: {
      id: userId,
      name: userId,
      username: `${userId}.1001`,
      email,
      active: true,
      passwordHash: 'PRIVATE_PASSWORD_HASH',
      passwordSalt: 'PRIVATE_PASSWORD_SALT',
      otp: 'PRIVATE_OTP',
    },
  };
}
function setup(providerConfigured = true) {
  const actor = member('actor-membership', 'admin-1');
  const otherAdmin = member('other-admin', 'admin-2');
  const doctor = member('doctor-membership', 'doctor-1', 'doctor');
  const rows = [actor, otherAdmin, doctor];
  const findClinicById = vi.fn().mockResolvedValue([{ id: 'clinic-1', name: 'Care Clinic' }]);
  const listClinicUsers = vi.fn().mockResolvedValue(rows);
  const enqueue = vi.fn().mockResolvedValue({ id: 'event-1' });
  const service = new UserManagementEmailService(
    { db: {} } as DatabaseConnection,
    { providerConfigured } as EmailService,
    { enqueue } as unknown as NotificationOutboxService,
  );
  Object.defineProperty(service, 'repos', {
    value: { clinics: { findClinicById }, auth: { listClinicUsers } },
  });
  const input: UserManagementEmailInput = {
    clinicId: 'clinic-1',
    actorUserId: 'admin-1',
    membershipId: doctor.membership.id,
    action: 'login_created',
    operationId: 'operation-1',
  };
  return {
    service,
    input,
    actor,
    otherAdmin,
    doctor,
    rows,
    enqueue,
    findClinicById,
    listClinicUsers,
  };
}
beforeEach(() => {
  vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('user-management email notifications', () => {
  it.each([
    ['login_created', 'A portal login was created.'],
    ['login_updated', 'Portal login details were updated.'],
    ['doctor_access_paused', 'Doctor login access was paused.'],
  ] as const)(
    'sends the fixed %s summary only to active same-clinic admins',
    async (action, summary) => {
      const h = setup();
      if (action === 'doctor_access_paused') h.doctor.membership.active = false;
      await h.service.notify({ ...h.input, action });
      expect(h.findClinicById).toHaveBeenCalledWith('clinic-1');
      expect(h.listClinicUsers).toHaveBeenCalledWith('clinic-1');
      expect(h.enqueue).toHaveBeenCalledTimes(2);
      expect(h.enqueue.mock.calls.map(([input]) => input.recipientEmail)).toEqual([
        'admin-1@example.test',
        'admin-2@example.test',
      ]);
      for (const [input] of h.enqueue.mock.calls) {
        expect(input).toMatchObject({
          clinicId: 'clinic-1',
          channel: 'email',
          recipientType: 'clinic_admin',
          eventType: 'clinic.user_management_updated',
          templateKey: 'clinic.user_management_updated',
          payload: {
            clinicName: 'Care Clinic',
            actorName: 'admin-1',
            actorRole: 'clinic_admin',
            summary,
            targetName: 'doctor-1',
            targetUsername: 'doctor-1.1001',
            targetRole: 'doctor',
            changedFields: [],
            occurredAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
          },
        });
        expect(input).not.toHaveProperty('recipientPhone');
        expect(Object.keys(input.payload).sort()).toEqual(
          [
            'clinicName',
            'actorName',
            'actorRole',
            'summary',
            'occurredAt',
            'targetName',
            'targetUsername',
            'targetRole',
            'changedFields',
          ].sort(),
        );
        expect(JSON.stringify(input)).not.toMatch(/PRIVATE_|passwordHash|passwordSalt|otp/);
      }
    },
  );

  it('performs no database reads or writes when an email provider is unavailable', async () => {
    const h = setup(false);
    await h.service.notify(h.input);
    expect(h.findClinicById).not.toHaveBeenCalled();
    expect(h.listClinicUsers).not.toHaveBeenCalled();
    expect(h.enqueue).not.toHaveBeenCalled();
  });

  it.each([
    'invite',
    'login_enabled',
    'login_deleted',
    'clinic_updated',
    'schedule_updated',
    'toString',
  ])('ignores unsupported %s actions before reading the clinic', async (action) => {
    const h = setup();
    await h.service.notify({ ...h.input, action: action as UserManagementEmailInput['action'] });
    expect(h.findClinicById).not.toHaveBeenCalled();
    expect(h.enqueue).not.toHaveBeenCalled();
  });

  it('normalizes and deduplicates emails while excluding inactive, deleted, wrong-clinic and invalid recipients', async () => {
    const h = setup();
    h.actor.user.email = ' ADMIN-1@EXAMPLE.TEST ';
    const duplicate = member('duplicate', 'duplicate', 'clinic_admin', 'admin-1@example.test');
    const inactiveUser = member('inactive-user', 'inactive-user');
    inactiveUser.user.active = false;
    const inactiveMember = member('inactive-member', 'inactive-member');
    inactiveMember.membership.active = false;
    const removed = member('removed', 'removed');
    removed.membership.deletedAt = new Date();
    const otherClinic = member('other-clinic', 'other-clinic');
    otherClinic.membership.clinicId = 'clinic-2';
    const mismatched = member('mismatched', 'mismatched');
    mismatched.membership.userId = 'different-user';
    h.rows.push(
      duplicate,
      inactiveUser,
      inactiveMember,
      removed,
      otherClinic,
      mismatched,
      member('invalid', 'invalid', 'clinic_admin', 'not-an-email'),
      member('missing', 'missing', 'clinic_admin', null),
    );
    await h.service.notify(h.input);
    expect(h.enqueue.mock.calls.map(([input]) => input.recipientEmail)).toEqual([
      'admin-1@example.test',
      'admin-2@example.test',
    ]);
  });

  it('includes a doctor only when the same user also has an active admin membership', async () => {
    const h = setup();
    h.rows.push(member('doctor-as-admin', 'doctor-1'));
    await h.service.notify(h.input);
    expect(h.enqueue.mock.calls.map(([input]) => input.recipientEmail)).toContain(
      'doctor-1@example.test',
    );
    expect(h.enqueue).toHaveBeenCalledTimes(3);
  });

  it.each([
    'missing',
    'inactive-user',
    'inactive-membership',
    'deleted',
    'wrong-role',
    'wrong-clinic',
  ])('does not send for an invalid actor: %s', async (condition) => {
    const h = setup();
    if (condition === 'missing') h.input.actorUserId = 'unknown';
    if (condition === 'inactive-user') h.actor.user.active = false;
    if (condition === 'inactive-membership') h.actor.membership.active = false;
    if (condition === 'deleted') h.actor.membership.deletedAt = new Date();
    if (condition === 'wrong-role') h.actor.membership.role = 'doctor';
    if (condition === 'wrong-clinic') h.actor.membership.clinicId = 'clinic-2';
    await h.service.notify(h.input);
    expect(h.enqueue).not.toHaveBeenCalled();
  });

  it.each(['missing', 'deleted', 'wrong-clinic', 'wrong-user-link', 'wrong-role'])(
    'does not send for an invalid target: %s',
    async (condition) => {
      const h = setup();
      if (condition === 'missing') h.input.membershipId = 'unknown';
      if (condition === 'deleted') h.doctor.membership.deletedAt = new Date();
      if (condition === 'wrong-clinic') h.doctor.membership.clinicId = 'clinic-2';
      if (condition === 'wrong-user-link') h.doctor.membership.userId = 'another-user';
      if (condition === 'wrong-role') h.doctor.membership.role = 'staff';
      await h.service.notify(h.input);
      expect(h.enqueue).not.toHaveBeenCalled();
    },
  );

  it('requires a saved inactive doctor for pause notifications', async () => {
    const h = setup();
    await h.service.notify({ ...h.input, action: 'doctor_access_paused' });
    expect(h.enqueue).not.toHaveBeenCalled();
    h.doctor.membership.active = false;
    h.doctor.membership.role = 'clinic_admin';
    await h.service.notify({ ...h.input, action: 'doctor_access_paused' });
    expect(h.enqueue).not.toHaveBeenCalled();
  });

  it('does not treat global account suspension as a paused clinic membership', async () => {
    const h = setup();
    h.doctor.user.active = false;
    await h.service.notify({ ...h.input, action: 'doctor_access_paused' });
    expect(h.enqueue).not.toHaveBeenCalled();
  });

  it.each(['login_created', 'login_updated'] as const)(
    'allows a valid paused target for %s',
    async (action) => {
      const h = setup();
      h.doctor.membership.active = false;
      await h.service.notify({ ...h.input, action });
      expect(h.enqueue).toHaveBeenCalledTimes(2);
    },
  );

  it('uses only fixed changed-field labels and never serializes passwords, hashes, OTPs or arbitrary input', async () => {
    const h = setup();
    await h.service.notify({
      ...h.input,
      action: 'login_updated',
      changedFields: [
        'login_name',
        'username',
        'password',
        'phone',
        'notificationPhone',
        'name',
        'passwordHash',
        'passwordSalt',
        'emailOtp',
        'body',
        '__proto__',
        'toString',
      ],
      password: 'PRIVATE_PASSWORD_VALUE',
      body: { emailOTP: 'PRIVATE_EMAIL_OTP' },
    } as UserManagementEmailInput);
    const payload = h.enqueue.mock.calls[0]![0].payload;
    expect(payload.changedFields).toEqual([
      'Username',
      'Password',
      'Notification phone',
      'Display name',
    ]);
    expect(JSON.stringify(payload)).not.toMatch(
      /PRIVATE_|passwordHash|passwordSalt|emailOtp|body|__proto__|toString/,
    );
  });

  it('scopes stable operation deduplication by action, membership and normalized recipient', async () => {
    const h = setup();
    await h.service.notify(h.input);
    const first = h.enqueue.mock.calls[0]![0].deduplicationKey;
    expect(first).not.toBe(h.enqueue.mock.calls[1]![0].deduplicationKey);
    h.actor.user.email = ' ADMIN-1@EXAMPLE.TEST ';
    await h.service.notify(h.input);
    expect(h.enqueue.mock.calls[2]![0].deduplicationKey).toBe(first);
    await h.service.notify({ ...h.input, action: 'login_updated' });
    expect(h.enqueue.mock.calls[4]![0].deduplicationKey).not.toBe(first);
    await h.service.notify({ ...h.input, operationId: 'new-operation' });
    expect(h.enqueue.mock.calls[6]![0].deduplicationKey).not.toBe(first);
  });

  it('gives separate operations distinct identities when no operation ID is supplied', async () => {
    const h = setup();
    const { operationId: _ignored, ...input } = h.input;
    await h.service.notify(input);
    await h.service.notify(input);
    expect(h.enqueue.mock.calls[0]![0].deduplicationKey).not.toBe(
      h.enqueue.mock.calls[2]![0].deduplicationKey,
    );
  });

  it('continues remaining admins after enqueue failure and never exposes private errors', async () => {
    const h = setup();
    h.enqueue.mockRejectedValueOnce(new Error('PRIVATE_EMAIL admin-1@example.test PASSWORD_VALUE'));
    await expect(h.service.notify(h.input)).resolves.toBeUndefined();
    expect(h.enqueue).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(vi.mocked(Logger.prototype.warn).mock.calls)).not.toMatch(
      /PRIVATE_|@|PASSWORD_VALUE/,
    );
  });

  it.each(['clinic', 'memberships'] as const)(
    'does not fail a committed save when the %s lookup fails',
    async (lookup) => {
      const h = setup();
      (lookup === 'clinic' ? h.findClinicById : h.listClinicUsers).mockRejectedValue(
        new Error('PRIVATE_LOOKUP_ERROR'),
      );
      await expect(h.service.notify(h.input)).resolves.toBeUndefined();
      expect(h.enqueue).not.toHaveBeenCalled();
      expect(JSON.stringify(vi.mocked(Logger.prototype.warn).mock.calls)).not.toContain('PRIVATE_');
    },
  );

  it('does not send if the clinic snapshot is missing or belongs to another clinic', async () => {
    const h = setup();
    h.findClinicById
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 'clinic-2', name: 'Other Clinic' }]);
    await h.service.notify(h.input);
    await h.service.notify(h.input);
    expect(h.enqueue).not.toHaveBeenCalled();
  });
});
