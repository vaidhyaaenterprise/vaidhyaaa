import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';

import { AppError } from '@vaidya/shared';

import { CLINIC_SCOPED_KEY } from '../src/common/decorators/clinic-scoped.decorator';
import { PLATFORM_ADMIN_KEY } from '../src/common/decorators/platform-admin.decorator';
import { ROLES_KEY } from '../src/common/decorators/roles.decorator';
import { AUTH_CONTEXT_KEY } from '../src/common/guards/auth.guard';
import { RbacGuard } from '../src/common/guards/rbac.guard';

function createExecutionContext(
  auth: Record<string, unknown> | undefined,
  method = 'GET',
): ExecutionContext {
  const request: Record<string, unknown> = { method };
  if (auth) {
    request[AUTH_CONTEXT_KEY] = auth;
  }

  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as ExecutionContext;
}

function createReflector(metadata: Record<string, unknown>): Reflector {
  return {
    getAllAndOverride: (key: string) => metadata[key],
  } as unknown as Reflector;
}

describe('RbacGuard', () => {
  it('rejects when auth context is missing', () => {
    const guard = new RbacGuard(createReflector({}));
    const ctx = createExecutionContext(undefined);

    expect(() => guard.canActivate(ctx)).toThrow(AppError);
    try {
      guard.canActivate(ctx);
    } catch (error) {
      expect((error as AppError).code).toBe('UNAUTHORIZED');
    }
  });

  it('enforces required clinic role', () => {
    const guard = new RbacGuard(
      createReflector({
        [ROLES_KEY]: ['clinic_admin'],
      }),
    );
    const ctx = createExecutionContext({
      userId: '00000000-0000-4000-8000-000000000001',
      clinicId: '00000000-0000-4000-8000-000000000010',
      clinicRole: 'doctor',
    });

    expect(() => guard.canActivate(ctx)).toThrow(AppError);
    try {
      guard.canActivate(ctx);
    } catch (error) {
      expect((error as AppError).code).toBe('FORBIDDEN');
    }
  });

  it('requires clinic context when ClinicScoped is set', () => {
    const guard = new RbacGuard(
      createReflector({
        [CLINIC_SCOPED_KEY]: true,
      }),
    );
    const ctx = createExecutionContext({
      userId: '00000000-0000-4000-8000-000000000001',
      clinicRole: 'clinic_admin',
    });

    expect(() => guard.canActivate(ctx)).toThrow(AppError);
    try {
      guard.canActivate(ctx);
    } catch (error) {
      expect((error as AppError).code).toBe('FORBIDDEN');
    }
  });

  it('lets support read clinic routes and enforces the declared roles for mutations', () => {
    const guard = new RbacGuard(createReflector({ [ROLES_KEY]: ['clinic_admin', 'doctor'] }));
    const support = {
      userId: '00000000-0000-4000-8000-000000000001',
      platformRole: 'support',
    };
    expect(guard.canActivate(createExecutionContext(support))).toBe(true);
    expect(guard.canActivate(createExecutionContext(support, 'HEAD'))).toBe(true);
    expect(() => guard.canActivate(createExecutionContext(support, 'PATCH'))).toThrow(AppError);
    expect(
      guard.canActivate(
        createExecutionContext({ userId: support.userId, clinicRole: 'clinic_admin' }, 'PATCH'),
      ),
    ).toBe(true);
  });

  it('requires explicit permission for support on non-clinic routes', () => {
    const support = {
      userId: '00000000-0000-4000-8000-000000000001',
      platformRole: 'support',
    };
    const platformRole = new RbacGuard(createReflector({ [ROLES_KEY]: ['platform_admin'] }));
    const platformAdmin = new RbacGuard(createReflector({ [PLATFORM_ADMIN_KEY]: true }));
    const supportRole = new RbacGuard(createReflector({ [ROLES_KEY]: ['support'] }));

    expect(() => platformRole.canActivate(createExecutionContext(support))).toThrow(AppError);
    expect(() => platformAdmin.canActivate(createExecutionContext(support))).toThrow(AppError);
    expect(supportRole.canActivate(createExecutionContext(support))).toBe(true);
  });
});
