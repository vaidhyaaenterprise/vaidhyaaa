import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Repositories } from '@vaidya/db';

import { ClinicSettingsService } from '../src/modules/clinic-setup/clinic-settings.service';

const CLINIC_ID = '00000000-0000-0000-0000-000000000001';
const ADMIN_ID = '00000000-0000-0000-0000-000000000101';

const completeChecklist = {
  clinicId: CLINIC_ID,
  clinicDetailsDone: false,
  adminUserDone: true,
  clinicHoursDone: true,
  doctorsDone: true,
  servicesDone: true,
  doctorServiceMappingDone: true,
  doctorSchedulesDone: true,
  bookingRulesDone: true,
  bookingRulesConfirmedAt: new Date('2026-11-01T00:00:00Z'),
  knowledgeBaseDone: false,
  notificationSetupDone: false,
  telephonySetupDone: false,
  testConversationDone: false,
  readyForAgent: false,
  createdAt: new Date('2026-11-01T00:00:00Z'),
  updatedAt: new Date('2026-11-01T00:00:00Z'),
};

function createHarness() {
  const clinics = {
    findOnboardingChecklist: vi.fn(),
    completeClinicSetupGuide: vi.fn(),
  };
  const dbService = {
    findClinicById: vi.fn().mockResolvedValue({ id: CLINIC_ID }),
    insertAuditLog: vi.fn().mockResolvedValue(undefined),
  };
  const service = Object.create(ClinicSettingsService.prototype) as ClinicSettingsService;
  Object.defineProperty(service, 'repos', {
    value: { clinics } as unknown as Repositories,
  });
  Object.defineProperty(service, 'dbService', { value: dbService });
  const readiness = vi.spyOn(service, 'assessAgentReadiness').mockResolvedValue({
    ready: true,
    missing: [],
  });
  clinics.findOnboardingChecklist.mockResolvedValue([
    { ...completeChecklist, bookingRulesDone: false },
  ]);
  return { service, clinics, dbService, readiness };
}

describe('clinic setup guide completion', () => {
  beforeEach(() => vi.clearAllMocks());

  it('reports incomplete when there is no historical checklist row', async () => {
    const { service, clinics } = createHarness();
    clinics.findOnboardingChecklist.mockResolvedValue([]);

    await expect(service.getSetupGuide(CLINIC_ID)).resolves.toEqual({
      completedOnce: false,
      bookingRulesConfirmed: false,
    });
  });

  it('requires every booking setup flag before reporting completed once', async () => {
    const { service, clinics } = createHarness();
    clinics.findOnboardingChecklist.mockResolvedValue([
      { ...completeChecklist, bookingRulesDone: false },
    ]);

    await expect(service.getSetupGuide(CLINIC_ID)).resolves.toEqual({
      completedOnce: false,
      bookingRulesConfirmed: true,
    });
    clinics.findOnboardingChecklist.mockResolvedValue([completeChecklist]);
    await expect(service.getSetupGuide(CLINIC_ID)).resolves.toEqual({
      completedOnce: true,
      bookingRulesConfirmed: true,
    });
  });

  it('requires explicit confirmation even when the old checklist was complete', async () => {
    const { service, clinics, readiness } = createHarness();
    clinics.findOnboardingChecklist.mockResolvedValue([
      { ...completeChecklist, bookingRulesConfirmedAt: null },
    ]);
    readiness.mockResolvedValue({ ready: false, missing: ['booking_rules_confirmation'] });

    await expect(service.getSetupGuide(CLINIC_ID)).resolves.toEqual({
      completedOnce: false,
      bookingRulesConfirmed: false,
    });
    await expect(service.completeSetupGuide(CLINIC_ID, ADMIN_ID)).rejects.toMatchObject({
      code: 'CLINIC_SETUP_INCOMPLETE',
    });
    expect(clinics.completeClinicSetupGuide).not.toHaveBeenCalled();
  });

  it('records and audits the first completion transition', async () => {
    const { service, clinics, dbService } = createHarness();
    clinics.completeClinicSetupGuide.mockResolvedValue({
      checklist: completeChecklist,
      completedNow: true,
    });

    await expect(service.completeSetupGuide(CLINIC_ID, ADMIN_ID)).resolves.toEqual({
      completedOnce: true,
      bookingRulesConfirmed: true,
    });
    expect(dbService.insertAuditLog).toHaveBeenCalledOnce();
    expect(dbService.insertAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        clinicId: CLINIC_ID,
        actorUserId: ADMIN_ID,
        eventType: 'clinic.setup_guide.completed',
        oldValues: { completed_once: false },
        newValues: { completed_once: true },
      }),
    );
  });

  it('is idempotent and does not duplicate the completion audit', async () => {
    const { service, clinics, dbService } = createHarness();
    clinics.completeClinicSetupGuide.mockResolvedValue({
      checklist: completeChecklist,
      completedNow: false,
    });

    await expect(service.completeSetupGuide(CLINIC_ID, ADMIN_ID)).resolves.toEqual({
      completedOnce: true,
      bookingRulesConfirmed: true,
    });
    expect(dbService.insertAuditLog).not.toHaveBeenCalled();
  });
});
