import { describe, expect, it, vi } from 'vitest';
import {
  auditLogs,
  clinicUsers,
  doctors,
  users,
  type Database,
  type DatabaseConnection,
  type DatabaseService,
} from '@vaidya/db';
import { hashPassword } from '../src/common/crypto/password';
import { ClinicUsersService } from '../src/modules/clinic-setup/clinic-users.service';
import type { UserManagementEmailService } from '../src/modules/notification/user-management-email.service';

const CLINIC = '00000000-0000-0000-0000-000000000001';
const ACTOR = '00000000-0000-0000-0000-000000000002';
const OLD_PASSWORD = 'OldPassword123!';
const oldPassword = hashPassword(OLD_PASSWORD);
function install(target: object, key: string, value: unknown) {
  Object.defineProperty(target, key, { value, configurable: true });
}
function harness(role: 'clinic_admin' | 'doctor' = 'doctor', active = true) {
  const originalUser = {
    id: 'target-user',
    name: role === 'doctor' ? 'Doctor One' : 'Target Admin',
    email: null,
    phone: '9876543210',
    username: 'target.admin.1000',
    passwordHash: oldPassword.hash,
    passwordSalt: oldPassword.salt,
    platformRole: null,
    active: true,
  };
  const originalMembership = {
    id: 'target-membership',
    clinicId: CLINIC,
    userId: originalUser.id,
    role,
    doctorId: role === 'doctor' ? 'doctor-1' : null,
    notificationPhone: role === 'doctor' ? '9876543211' : null,
    active,
    deletedAt: null,
  };
  let user = { ...originalUser },
    membership = { ...originalMembership };
  const state = { active: false, committed: false, failAudit: false };
  const writes: Array<{ table: unknown; values: Record<string, unknown> }> = [];
  const selectRows: unknown[][] = [];
  const tx = {
    select: vi.fn(() => {
      const query = {
        from: () => query,
        innerJoin: () => query,
        where: () => query,
        for: () => query,
        limit: async () => selectRows.shift() ?? [],
      };
      return query;
    }),
    insert: vi.fn((table: unknown) => ({
      values: (values: Record<string, unknown>) => {
        writes.push({ table, values });
        const execute = async () => {
          if (table === auditLogs && state.failAudit) throw new Error('Audit write failed');
          if (table === users)
            return [
              { ...originalUser, id: 'created-user', phone: null, username: null, ...values },
            ];
          if (table === clinicUsers)
            return [{ ...originalMembership, id: 'created-membership', ...values }];
          return [];
        };
        return {
          returning: execute,
          then: (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) =>
            execute().then(resolve, reject),
        };
      },
    })),
    update: vi.fn((table: unknown) => ({
      set: (values: Record<string, unknown>) => {
        writes.push({ table, values });
        const execute = async () => {
          if (table === users) {
            user = { ...user, ...values };
            return [user];
          }
          if (table === clinicUsers) {
            membership = { ...membership, ...values };
            return [membership];
          }
          return [];
        };
        const query = {
          returning: execute,
          then: (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) =>
            execute().then(resolve, reject),
        };
        return { where: () => query };
      },
    })),
  };
  const withTransaction = vi.fn(async (work: (transaction: Database) => Promise<unknown>) => {
    state.active = true;
    try {
      const result = await work(tx as unknown as Database);
      state.committed = true;
      return result;
    } catch (error) {
      user = { ...originalUser };
      membership = { ...originalMembership };
      throw error;
    } finally {
      state.active = false;
    }
  });
  const notify = vi.fn(async (_input: Record<string, unknown>) => {
    expect(state.committed).toBe(true);
    expect(state.active).toBe(false);
  });
  const service = new ClinicUsersService(
    { db: {} } as DatabaseConnection,
    {
      withTransaction,
      findClinicById: vi.fn().mockResolvedValue({ id: CLINIC }),
    } as unknown as DatabaseService,
    { notify } as unknown as UserManagementEmailService,
  );
  install(
    service,
    'lockClinic',
    vi.fn().mockResolvedValue({ id: CLINIC, name: 'Test Clinic', uniqueNumber: 1000 }),
  );
  install(
    service,
    'lockAvailableDoctor',
    vi.fn().mockResolvedValue({ id: 'doctor-1', name: 'Doctor One', userId: null, active: true }),
  );
  install(service, 'assertUsernameAvailable', vi.fn().mockResolvedValue(undefined));
  install(service, 'assertNotLastActiveAdmin', vi.fn().mockResolvedValue(undefined));
  const invalidateActiveOtpChallenges = vi.fn().mockResolvedValue(undefined);
  install(service, 'repos', {
    auth: { listClinicUsers: vi.fn().mockResolvedValue([]), invalidateActiveOtpChallenges },
    clinics: { findClinicUniqueNumber: vi.fn().mockResolvedValue([{ uniqueNumber: 1000 }]) },
  });
  return {
    service,
    notify,
    state,
    writes,
    tx,
    originalUser,
    originalMembership,
    invalidateActiveOtpChallenges,
    queueTarget: () => selectRows.push([{ user: { ...user }, membership: { ...membership } }]),
    queueNoOtherMembership: () => selectRows.push([]),
  };
}

describe('explicit user-management email hooks', () => {
  it.each(['doctor', 'clinic_admin'] as const)(
    'notifies once after committing a new %s login without copying credentials',
    async (role) => {
      const h = harness(role);
      const result = await h.service.createLogin(
        CLINIC,
        {
          role,
          login_name: 'new.login',
          password: 'NewPassword789!',
          phone: '9876543210',
          ...(role === 'doctor' ? { doctor_id: 'doctor-1' } : {}),
        },
        ACTOR,
      );
      expect(result.membership.id).toBe('created-membership');
      expect(h.notify).toHaveBeenCalledOnce();
      expect(h.notify).toHaveBeenCalledWith(
        expect.objectContaining({
          clinicId: CLINIC,
          actorUserId: ACTOR,
          membershipId: 'created-membership',
          action: 'login_created',
        }),
      );
      expect(JSON.stringify(h.notify.mock.calls)).not.toContain('NewPassword789!');
      if (role === 'doctor') {
        expect(
          h.writes.find((write) => write.table === clinicUsers)?.values.notificationPhone,
        ).toBe('9876543210');
        expect(h.writes.find((write) => write.table === users)?.values).not.toHaveProperty('phone');
        expect(h.writes.some((write) => write.table === doctors)).toBe(true);
      }
    },
  );

  it.each(['doctor', 'clinic_admin'] as const)(
    'labels actual %s username and password changes after commit',
    async (role) => {
      const h = harness(role);
      h.queueTarget();
      h.queueNoOtherMembership();
      await h.service.updateLogin(
        CLINIC,
        'target-membership',
        { login_name: 'updated.login', password: 'NewPassword789!' },
        ACTOR,
      );
      expect(h.notify).toHaveBeenCalledOnce();
      const input = h.notify.mock.calls[0]?.[0];
      expect(input).toMatchObject({
        clinicId: CLINIC,
        actorUserId: ACTOR,
        membershipId: 'target-membership',
        action: 'login_updated',
      });
      expect(new Set(input?.changedFields as string[])).toEqual(
        new Set(
          role === 'doctor' ? ['login_name', 'password'] : ['login_name', 'name', 'password'],
        ),
      );
      const encoded = JSON.stringify(h.notify.mock.calls);
      for (const secret of ['NewPassword789!', oldPassword.hash, oldPassword.salt])
        expect(encoded).not.toContain(secret);
    },
  );

  it('uses the doctor membership notification phone and keeps the authentication phone separate', async () => {
    const h = harness();
    h.queueTarget();
    h.queueNoOtherMembership();
    await h.service.updateLogin(
      CLINIC,
      'target-membership',
      { phone: h.originalUser.phone },
      ACTOR,
    );
    expect(h.notify).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'login_updated', changedFields: ['phone'] }),
    );
    expect(h.writes.find((write) => write.table === clinicUsers)?.values.notificationPhone).toBe(
      h.originalUser.phone,
    );
    expect(h.writes.some((write) => write.table === users)).toBe(false);
    expect(h.invalidateActiveOtpChallenges).toHaveBeenCalledWith(
      `doctor_password_reset:${h.originalUser.id}`,
      h.tx,
    );
  });

  it('labels an administrator phone update without modifying a doctor notification phone', async () => {
    const h = harness('clinic_admin');
    h.queueTarget();
    h.queueNoOtherMembership();
    await h.service.updateLogin(CLINIC, 'target-membership', { phone: '9876543212' }, ACTOR);
    expect(h.notify).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'login_updated', changedFields: ['phone'] }),
    );
    expect(h.writes.find((write) => write.table === users)?.values.phone).toBe('9876543212');
    expect(h.writes.some((write) => write.table === clinicUsers)).toBe(false);
  });

  it.each(['doctor', 'clinic_admin'] as const)(
    'does not notify for unchanged %s username and phone',
    async (role) => {
      const h = harness(role);
      h.queueTarget();
      h.queueNoOtherMembership();
      await h.service.updateLogin(
        CLINIC,
        'target-membership',
        {
          login_name: 'target.admin',
          phone: role === 'doctor' ? h.originalMembership.notificationPhone! : h.originalUser.phone,
        },
        ACTOR,
      );
      expect(h.state.committed).toBe(true);
      expect(h.notify).not.toHaveBeenCalled();
    },
  );

  it('treats an explicit password reset as an operation even when the caller reuses the same password', async () => {
    const h = harness();
    h.queueTarget();
    h.queueNoOtherMembership();
    await h.service.updateLogin(CLINIC, 'target-membership', { password: OLD_PASSWORD }, ACTOR);
    expect(h.notify).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'login_updated', changedFields: ['password'] }),
    );
    expect(JSON.stringify(h.notify.mock.calls)).not.toContain(OLD_PASSWORD);
  });

  it.each(['create', 'update', 'pause'] as const)(
    'does not notify when the %s mutation rolls back',
    async (operation) => {
      const h = harness();
      h.state.failAudit = true;
      if (operation !== 'create') h.queueTarget();
      if (operation === 'update') h.queueNoOtherMembership();
      const promise =
        operation === 'create'
          ? h.service.createLogin(
              CLINIC,
              {
                role: 'doctor',
                doctor_id: 'doctor-1',
                login_name: 'new.login',
                password: 'NewPassword789!',
                phone: '9876543210',
              },
              ACTOR,
            )
          : operation === 'update'
            ? h.service.updateLogin(
                CLINIC,
                'target-membership',
                { login_name: 'updated.login' },
                ACTOR,
              )
            : h.service.setMembershipActive(CLINIC, 'target-membership', false, ACTOR);
      await expect(promise).rejects.toThrow('Audit write failed');
      expect(h.state.committed).toBe(false);
      expect(h.notify).not.toHaveBeenCalled();
    },
  );

  it('notifies only for an actual doctor true-to-false pause, including repeated pause suppression', async () => {
    const h = harness();
    h.queueTarget();
    await h.service.setMembershipActive(CLINIC, 'target-membership', false, ACTOR);
    expect(h.notify).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'doctor_access_paused',
        clinicId: CLINIC,
        membershipId: 'target-membership',
        actorUserId: ACTOR,
      }),
    );
    h.queueTarget();
    await h.service.setMembershipActive(CLINIC, 'target-membership', false, ACTOR);
    expect(h.notify).toHaveBeenCalledOnce();
  });

  it.each([
    { role: 'clinic_admin' as const, old: true, next: false },
    { role: 'doctor' as const, old: false, next: true },
    { role: 'clinic_admin' as const, old: false, next: true },
  ])(
    'does not notify for admin pause or restoring access: $role $old -> $next',
    async ({ role, old, next }) => {
      const h = harness(role, old);
      h.queueTarget();
      await h.service.setMembershipActive(CLINIC, 'target-membership', next, ACTOR);
      expect(h.notify).not.toHaveBeenCalled();
    },
  );

  it.each(['doctor', 'clinic_admin'] as const)(
    'does not email when a %s login is removed',
    async (role) => {
      const h = harness(role);
      h.queueTarget();
      h.queueNoOtherMembership();
      await h.service.revokeLogin(CLINIC, 'target-membership', ACTOR);
      expect(h.notify).not.toHaveBeenCalled();
    },
  );

  it.each(['doctor', 'clinic_admin'] as const)(
    'does not email for legacy %s invitations or reads',
    async (role) => {
      const h = harness(role);
      await h.service.inviteUser(
        CLINIC,
        {
          role,
          name: 'Invited Person',
          email: 'invited@example.test',
          ...(role === 'doctor' ? { doctor_id: 'doctor-1' } : {}),
        },
        ACTOR,
      );
      await h.service.listUsers(CLINIC);
      expect(h.notify).not.toHaveBeenCalled();
    },
  );
});
