import { afterEach, describe, expect, it, vi } from 'vitest';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { Repositories } from '@vaidya/db';
import type { AuthContext } from '@vaidya/shared';

import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { AUTH_CONTEXT_KEY } from '../src/common/guards/auth.guard';
import { RbacGuard } from '../src/common/guards/rbac.guard';
import type { AppLogger } from '../src/common/logger/logger.service';
import { AppointmentAdminService } from '../src/modules/appointment/appointment-admin.service';
import { AppointmentLifecycleService } from '../src/modules/appointment/appointment-lifecycle.service';
import { AppointmentsController } from '../src/modules/appointment/appointments.controller';
import {
  AppointmentsService,
  type ClinicAnalyticsItem,
} from '../src/modules/appointment/appointments.service';

const clinicId = '00000000-0000-4000-8000-000000000301';
const otherClinicId = '00000000-0000-4000-8000-000000000302';
const doctorId = '00000000-0000-4000-8000-000000000401';
const inactiveDoctorId = '00000000-0000-4000-8000-000000000402';
const foreignDoctorId = '00000000-0000-4000-8000-000000000499';
const userId = '00000000-0000-4000-8000-000000000101';

const repositoryResult = {
  stats: {
    confirmedThisMonth: 3,
    newConfirmedThisMonth: 2,
    followUpConfirmedThisMonth: 1,
    visitedThisMonth: 1,
    averageConfirmedPerDay: 2,
  },
  trends: {
    confirmed: { daily: [], weekly: [], monthly: [] },
    visited: { daily: [], weekly: [], monthly: [] },
  },
  topConditions: [{ condition: 'Routine Review', count: 2 }],
  ageGroups: [{ label: '31–45', count: 2 }],
  monthlySummary: [],
};

const presentedAnalytics = {
  stats: {
    confirmed_this_month: 3,
    new_confirmed_this_month: 2,
    follow_up_confirmed_this_month: 1,
    visited_this_month: 1,
    average_confirmed_per_day: 2,
  },
  trends: {
    confirmed: { daily: [], weekly: [], monthly: [] },
    visited: { daily: [], weekly: [], monthly: [] },
  },
  top_conditions: [{ condition: 'Routine Review', count: 2 }],
  age_groups: [{ label: '31–45', count: 2 }],
  monthly_summary: [],
};

function serviceHarness() {
  const findClinicById = vi
    .fn()
    .mockResolvedValue([{ id: clinicId, timezone: 'Pacific/Kiritimati' }]);
  const listDoctors = vi.fn().mockResolvedValue([
    { id: doctorId, name: 'Zulu Doctor', active: true },
    { id: inactiveDoctorId, name: 'Alpha Doctor', active: false },
  ]);
  const markPastConfirmedNoShows = vi.fn().mockResolvedValue(0);
  const getClinicAnalytics = vi.fn().mockResolvedValue(repositoryResult);
  const service = Object.create(AppointmentsService.prototype) as AppointmentsService;
  (service as unknown as { repos: Repositories }).repos = {
    clinics: { findClinicById },
    clinical: { listDoctors },
    appointmentLifecycle: { markPastConfirmedNoShows, getClinicAnalytics },
  } as unknown as Repositories;
  return {
    service,
    findClinicById,
    listDoctors,
    markPastConfirmedNoShows,
    getClinicAnalytics,
  };
}

describe('clinic administrator analytics service', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('defaults all doctors to the current month in the clinic timezone', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-31T12:30:00.000Z'));
    const { service, findClinicById, listDoctors, markPastConfirmedNoShows, getClinicAnalytics } =
      serviceHarness();

    await expect(service.getClinicAnalytics({ clinicId })).resolves.toEqual({
      analytics: presentedAnalytics,
      doctors: [
        { id: inactiveDoctorId, name: 'Alpha Doctor', active: false },
        { id: doctorId, name: 'Zulu Doctor', active: true },
      ],
      filters: {
        doctor_id: null,
        from: '2026-11-01',
        to: '2026-11-30',
        timezone: 'Pacific/Kiritimati',
        defaulted_to_current_month: true,
      },
    });
    expect(findClinicById).toHaveBeenCalledWith(clinicId);
    expect(listDoctors).toHaveBeenCalledWith(clinicId);
    expect(markPastConfirmedNoShows).toHaveBeenCalledWith(clinicId);
    expect(getClinicAnalytics).toHaveBeenCalledWith({
      clinicId,
      fromDate: '2026-11-01',
      toDate: '2026-11-30',
      monthlyFromDate: '2026-06-01',
      monthlyToDate: '2026-11-30',
    });
    expect(markPastConfirmedNoShows.mock.invocationCallOrder[0]).toBeLessThan(
      getClinicAnalytics.mock.invocationCallOrder[0]!,
    );
  });

  it('passes an authorized doctor and custom inclusive range to the repository', async () => {
    const { service, getClinicAnalytics } = serviceHarness();

    const result = await service.getClinicAnalytics({
      clinicId,
      doctorId,
      from: '2026-02-01',
      to: '2026-02-28',
    });

    expect(getClinicAnalytics).toHaveBeenCalledWith({
      clinicId,
      doctorId,
      fromDate: '2026-02-01',
      toDate: '2026-02-28',
      monthlyFromDate: '2026-02-01',
      monthlyToDate: '2026-02-28',
    });
    expect(result.filters).toEqual({
      doctor_id: doctorId,
      from: '2026-02-01',
      to: '2026-02-28',
      timezone: 'Pacific/Kiritimati',
      defaulted_to_current_month: false,
    });
  });

  it('caps a custom monthly history at the latest six calendar months', async () => {
    const { service, getClinicAnalytics } = serviceHarness();

    await service.getClinicAnalytics({
      clinicId,
      from: '2025-01-01',
      to: '2025-12-31',
    });

    expect(getClinicAnalytics).toHaveBeenCalledWith({
      clinicId,
      fromDate: '2025-01-01',
      toDate: '2025-12-31',
      monthlyFromDate: '2025-07-01',
      monthlyToDate: '2025-12-31',
    });
  });

  it.each([
    { name: 'only From', input: { from: '2026-02-01' } },
    { name: 'only To', input: { to: '2026-02-28' } },
    { name: 'an impossible From date', input: { from: '2026-02-30', to: '2026-03-01' } },
    { name: 'an invalid To date', input: { from: '2026-02-01', to: 'not-a-date' } },
    { name: 'a reversed range', input: { from: '2026-03-02', to: '2026-03-01' } },
    { name: 'a range over 366 days', input: { from: '2025-01-01', to: '2026-01-02' } },
  ])('rejects $name before querying clinic data', async ({ input }) => {
    const { service, findClinicById, listDoctors, getClinicAnalytics } = serviceHarness();

    await expect(service.getClinicAnalytics({ clinicId, ...input })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    expect(findClinicById).not.toHaveBeenCalled();
    expect(listDoctors).not.toHaveBeenCalled();
    expect(getClinicAnalytics).not.toHaveBeenCalled();
  });

  it('rejects a doctor outside the clinic before reconciling or aggregating appointments', async () => {
    const { service, markPastConfirmedNoShows, getClinicAnalytics } = serviceHarness();

    await expect(
      service.getClinicAnalytics({ clinicId, doctorId: foreignDoctorId }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(markPastConfirmedNoShows).not.toHaveBeenCalled();
    expect(getClinicAnalytics).not.toHaveBeenCalled();
  });
});

describe('clinic administrator analytics endpoint', () => {
  let app: NestFastifyApplication | undefined;

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  async function application(auth: AuthContext) {
    const response: ClinicAnalyticsItem = {
      analytics: presentedAnalytics,
      doctors: [{ id: doctorId, name: 'Zulu Doctor', active: true }],
      filters: {
        doctor_id: doctorId,
        from: '2026-02-01',
        to: '2026-02-28',
        timezone: 'Asia/Kolkata',
        defaulted_to_current_month: false,
      },
    };
    const getClinicAnalytics = vi.fn().mockResolvedValue(response);
    const module = await Test.createTestingModule({
      controllers: [AppointmentsController],
      providers: [
        { provide: AppointmentsService, useValue: { getClinicAnalytics } },
        { provide: AppointmentAdminService, useValue: {} },
        { provide: AppointmentLifecycleService, useValue: {} },
      ],
    }).compile();
    app = module.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    app.useGlobalGuards(
      {
        canActivate(context) {
          context.switchToHttp().getRequest()[AUTH_CONTEXT_KEY] = auth;
          return true;
        },
      },
      new RbacGuard(new Reflector()),
    );
    app.useGlobalFilters(new AllExceptionsFilter({ error: vi.fn(), warn: vi.fn() } as unknown as AppLogger));
    await app.init();
    return { app, getClinicAnalytics, response };
  }

  it('binds doctor and date filters to an administrator in the route clinic', async () => {
    const {
      app: server,
      getClinicAnalytics,
      response,
    } = await application({
      userId,
      clinicId,
      clinicRole: 'clinic_admin',
    });

    const result = await server.inject({
      method: 'GET',
      url: `/clinics/${clinicId}/appointments/admin-analytics?doctor_id=${doctorId}&from=2026-02-01&to=2026-02-28`,
    });

    expect(result.statusCode).toBe(200);
    expect(result.json()).toEqual(response);
    expect(getClinicAnalytics).toHaveBeenCalledWith({
      clinicId,
      doctorId,
      from: '2026-02-01',
      to: '2026-02-28',
    });
  });

  it('passes no filters when the administrator requests the default view', async () => {
    const { app: server, getClinicAnalytics } = await application({
      userId,
      clinicId,
      clinicRole: 'clinic_admin',
    });

    const result = await server.inject({
      method: 'GET',
      url: `/clinics/${clinicId}/appointments/admin-analytics`,
    });

    expect(result.statusCode).toBe(200);
    expect(getClinicAnalytics).toHaveBeenCalledWith({ clinicId });
  });

  it.each([
    {
      name: 'a doctor account',
      auth: { userId, clinicId, clinicRole: 'doctor' as const, doctorId },
    },
    {
      name: 'an administrator from another clinic',
      auth: { userId, clinicId: otherClinicId, clinicRole: 'clinic_admin' as const },
    },
    {
      name: 'a support account without clinic-admin membership',
      auth: { userId, platformRole: 'support' as const },
    },
  ])('rejects $name without querying analytics', async ({ auth }) => {
    const { app: server, getClinicAnalytics } = await application(auth);

    const result = await server.inject({
      method: 'GET',
      url: `/clinics/${clinicId}/appointments/admin-analytics`,
    });

    expect(result.statusCode).toBe(403);
    expect(getClinicAnalytics).not.toHaveBeenCalled();
  });

  it.each([`doctor_id=not-a-uuid`, `unexpected=true`])(
    'rejects invalid query string %s before calling the service',
    async (query) => {
      const { app: server, getClinicAnalytics } = await application({
        userId,
        clinicId,
        clinicRole: 'clinic_admin',
      });

      const result = await server.inject({
        method: 'GET',
        url: `/clinics/${clinicId}/appointments/admin-analytics?${query}`,
      });

      expect(result.statusCode).toBe(400);
      expect(getClinicAnalytics).not.toHaveBeenCalled();
    },
  );
});
