import { describe, expect, it, vi } from 'vitest';
import { lastValueFrom, of, throwError } from 'rxjs';
import type { ExecutionContext } from '@nestjs/common';
import type { PortalMajorUpdateService } from '../src/modules/notification/portal-major-update.service';
import { PortalMajorUpdateInterceptor } from '../src/modules/notification/portal-major-update.interceptor';
import type { AppLogger } from '../src/common/logger/logger.service';

function setup(
  request: Record<string, unknown> = {},
  controller = 'DoctorsController',
  handler = 'createDoctor',
  statusCode = 200,
) {
  const klass = { [controller]: class {} }[controller]!;
  const action = { [handler]: function () {} }[handler]!;
  Object.defineProperty(klass, 'name', { value: controller });
  Object.defineProperty(action, 'name', { value: handler });
  const httpRequest = {
    method: 'POST',
    params: { clinicId: 'clinic-1' },
    raw: { requestId: 'stable-request-1' },
    id: 'fastify-request-1',
    authContext: { userId: 'admin-1', clinicId: 'clinic-1', clinicRole: 'clinic_admin' },
  };
  Object.defineProperties(httpRequest, Object.getOwnPropertyDescriptors(request));
  const context = {
    getType: () => 'http',
    getClass: () => klass,
    getHandler: () => action,
    switchToHttp: () => ({
      getRequest: () => httpRequest,
      getResponse: () => ({ statusCode }),
    }),
  } as unknown as ExecutionContext;
  const enqueue = vi.fn().mockResolvedValue(undefined);
  const error = vi.fn();
  const interceptor = new PortalMajorUpdateInterceptor(
    { enqueue } as unknown as PortalMajorUpdateService,
    { error } as unknown as AppLogger,
  );
  return { context, enqueue, error, interceptor };
}

describe('major portal update capture', () => {
  it.each(['clinic_admin', 'doctor'])(
    'awaits durable enqueue after successful saves by %s without reading request bodies',
    async (clinicRole) => {
      const request = {
        authContext: { userId: 'user-1', clinicId: 'clinic-1', clinicRole, doctorId: 'doctor-1' },
      };
      Object.defineProperty(request, 'body', {
        enumerable: true,
        get() {
          throw new Error('Request body must not be read');
        },
      });
      const h = setup(request);
      const result = { doctor: { name: 'Doctor Name', password: 'private-password' } };
      let release!: () => void;
      h.enqueue.mockReturnValue(
        new Promise<void>((resolve) => {
          release = resolve;
        }),
      );
      let complete = false;
      const pending = lastValueFrom(
        h.interceptor.intercept(h.context, { handle: () => of(result) }),
      ).then((value) => {
        complete = true;
        return value;
      });
      expect(h.enqueue).toHaveBeenCalledWith({
        auth: request.authContext,
        clinicId: 'clinic-1',
        requestId: 'stable-request-1',
        controller: 'DoctorsController',
        handler: 'createDoctor',
      });
      expect(complete).toBe(false);
      release();
      await expect(pending).resolves.toBe(result);
      expect(JSON.stringify(h.enqueue.mock.calls)).not.toContain('private-password');
    },
  );

  it.each(['GET', 'HEAD', 'OPTIONS'])('does not email for %s requests', async (method) => {
    const h = setup({ method });
    await lastValueFrom(h.interceptor.intercept(h.context, { handle: () => of({}) }));
    expect(h.enqueue).not.toHaveBeenCalled();
  });

  it.each([
    { authContext: undefined },
    { authContext: { userId: 'support', clinicId: 'clinic-1', platformRole: 'support' } },
    { params: { clinicId: 'other-clinic' } },
    { params: {} },
    { raw: {}, id: '' },
  ])('skips absent identity, mismatched clinic or absent request identity: %j', async (request) => {
    const h = setup(request);
    await lastValueFrom(h.interceptor.intercept(h.context, { handle: () => of({}) }));
    expect(h.enqueue).not.toHaveBeenCalled();
  });

  it.each([
    { error: { message: 'Conflict' } },
    { success: false },
    { data: { error: { message: 'Conflict' } }, meta: {} },
    { data: { success: false }, meta: {} },
  ])('skips returned failure results: %j', async (result) => {
    const h = setup();
    await expect(
      lastValueFrom(h.interceptor.intercept(h.context, { handle: () => of(result) })),
    ).resolves.toBe(result);
    expect(h.enqueue).not.toHaveBeenCalled();
  });

  it('skips explicit HTTP error responses and thrown failures', async () => {
    const h = setup({}, 'DoctorsController', 'createDoctor', 409);
    await lastValueFrom(h.interceptor.intercept(h.context, { handle: () => of({}) }));
    expect(h.enqueue).not.toHaveBeenCalled();
    await expect(
      lastValueFrom(
        h.interceptor.intercept(h.context, {
          handle: () => throwError(() => new Error('Save conflict')),
        }),
      ),
    ).rejects.toThrow('Save conflict');
    expect(h.enqueue).not.toHaveBeenCalled();
  });

  it('ignores previews, notes and authentication handlers', async () => {
    for (const [controller, handler] of [
      ['ClinicClinicalController', 'previewHours'],
      ['ClinicClinicalController', 'previewHoliday'],
      ['ClinicClinicalController', 'previewBookingRuleChange'],
      ['AppointmentsController', 'markVisited'],
      ['AuthController', 'login'],
    ]) {
      const h = setup({}, controller, handler);
      await lastValueFrom(h.interceptor.intercept(h.context, { handle: () => of({}) }));
      expect(h.enqueue).not.toHaveBeenCalled();
    }
  });

  it('preserves committed save success and sanitizes failures if queueing is unavailable', async () => {
    const h = setup();
    h.enqueue.mockRejectedValueOnce(new Error('private-key recipient@example.com patient secret'));
    const result = { saved: true };
    await expect(
      lastValueFrom(h.interceptor.intercept(h.context, { handle: () => of(result) })),
    ).resolves.toBe(result);
    expect(h.error).toHaveBeenCalledWith(
      'Clinic update email enqueue failed.',
      undefined,
      'PortalMajorUpdateInterceptor',
    );
    expect(JSON.stringify(h.error.mock.calls)).not.toContain('private-key');
    expect(JSON.stringify(h.error.mock.calls)).not.toContain('recipient@example.com');
  });
});
