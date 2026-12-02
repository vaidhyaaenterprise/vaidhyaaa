import { type DatabaseConnection, type DatabaseService } from '@vaidya/db';
import { type ClinicSettingsPatchInput } from '@vaidya/shared';
import { describe, expect, it, vi } from 'vitest';
import { ClinicSettingsService } from '../src/modules/clinic-setup/clinic-settings.service';
import { type ClinicAgentDeploymentService } from '../src/modules/clinic-setup/clinic-agent-deployment.service';
import { SarvamDeploymentError } from '../src/common/adapters/sarvam-deployment.provider';

function setup(enabled = false) {
  const current = { clinicId: 'clinic-1', agentEnabled: enabled, fallbackPhone: '9876543210' };
  const findClinicSettings = vi.fn().mockResolvedValue([current]);
  const updateClinicSettings = vi.fn().mockResolvedValue([{ ...current, maxConcurrentCalls: 6 }]);
  const apply = vi
    .fn()
    .mockImplementation(async (_id, next, patch) => ({ ...current, ...patch, agentEnabled: next }));
  const insertAuditLog = vi.fn().mockResolvedValue(undefined);
  const service = new ClinicSettingsService(
    { db: {} } as DatabaseConnection,
    { insertAuditLog } as unknown as DatabaseService,
    { apply } as unknown as ClinicAgentDeploymentService,
  );
  Object.defineProperty(service, 'repos', {
    value: { clinics: { findClinicSettings, updateClinicSettings } },
  });
  const readiness = vi
    .spyOn(service, 'assessAgentReadiness')
    .mockResolvedValue({ ready: true, missing: [] });
  return {
    service,
    current,
    apply,
    findClinicSettings,
    updateClinicSettings,
    insertAuditLog,
    readiness,
  };
}

function actualReadinessSetup(fallbackPhone: string | null) {
  const current = { clinicId: 'clinic-1', agentEnabled: false, fallbackPhone };
  const limit = vi.fn().mockResolvedValue([{ id: 'configured-row' }]);
  const query = { from: vi.fn(), where: vi.fn(), limit };
  query.from.mockReturnValue(query);
  query.where.mockReturnValue(query);
  const database = { select: vi.fn().mockReturnValue(query) };
  const findClinicSettings = vi.fn().mockResolvedValue([current]);
  const updateClinicSettings = vi.fn();
  const insertAuditLog = vi.fn().mockResolvedValue(undefined);
  const apply = vi
    .fn()
    .mockImplementation(async (_id, next, patch) => ({ ...current, ...patch, agentEnabled: next }));
  const service = new ClinicSettingsService(
    { db: {} } as DatabaseConnection,
    { database, insertAuditLog } as unknown as DatabaseService,
    { apply } as unknown as ClinicAgentDeploymentService,
  );
  Object.defineProperty(service, 'repos', {
    value: { clinics: { findClinicSettings, updateClinicSettings } },
  });
  return { service, current, limit, apply, updateClinicSettings, insertAuditLog };
}

describe('agent readiness with proposed staff contact changes', () => {
  it('keeps a missing saved contact as an activation prerequisite', async () => {
    const h = actualReadinessSetup(null);
    await expect(h.service.assessAgentReadiness('clinic-1')).resolves.toEqual({
      ready: false,
      missing: ['fallback_phone'],
    });
    expect(h.limit).toHaveBeenCalledTimes(7);
  });

  it('uses the supplied contact and keeps the unsaved database snapshot unchanged', async () => {
    const h = actualReadinessSetup(null);
    await expect(
      h.service.assessAgentReadiness('clinic-1', { fallback_phone: '9876543210' }),
    ).resolves.toEqual({ ready: true, missing: [] });
    expect(h.current.fallbackPhone).toBeNull();
    expect(h.updateClinicSettings).not.toHaveBeenCalled();
  });

  it.each([null, ''])(
    'rejects an explicit contact clear of %s despite a saved contact',
    async (value) => {
      const h = actualReadinessSetup('9876543210');
      await expect(
        h.service.assessAgentReadiness('clinic-1', { fallback_phone: value }),
      ).resolves.toEqual({ ready: false, missing: ['fallback_phone'] });
    },
  );

  it('allows setting the contact and enabling in one provider-confirmed save', async () => {
    const h = actualReadinessSetup(null);
    await expect(
      h.service.patchSettings(
        'clinic-1',
        {
          agent_enabled: true,
          fallback_phone: '9876543210',
        },
        'actor-1',
      ),
    ).resolves.toMatchObject({ agentEnabled: true, fallbackPhone: '9876543210' });
    expect(h.apply).toHaveBeenCalledWith(
      'clinic-1',
      true,
      {
        agentEnabled: true,
        fallbackPhone: '9876543210',
        updatedByUserId: 'actor-1',
      },
      'actor-1',
    );
    expect(h.current).toMatchObject({ agentEnabled: false, fallbackPhone: null });
    expect(h.updateClinicSettings).not.toHaveBeenCalled();
  });

  it('blocks activating and clearing the contact together before invoking Sarvam', async () => {
    const h = actualReadinessSetup('9876543210');
    await expect(
      h.service.patchSettings(
        'clinic-1',
        {
          agent_enabled: true,
          fallback_phone: null,
        },
        'actor-1',
      ),
    ).rejects.toMatchObject({
      code: 'CLINIC_SETUP_INCOMPLETE',
      details: { missing: ['fallback_phone'] },
    });
    expect(h.apply).not.toHaveBeenCalled();
    expect(h.updateClinicSettings).not.toHaveBeenCalled();
  });

  it('still blocks other missing prerequisites when a contact is supplied', async () => {
    const h = actualReadinessSetup(null);
    h.limit.mockResolvedValueOnce([]);
    await expect(
      h.service.patchSettings(
        'clinic-1',
        {
          agent_enabled: true,
          fallback_phone: '9876543210',
        },
        'actor-1',
      ),
    ).rejects.toMatchObject({
      code: 'CLINIC_SETUP_INCOMPLETE',
      details: { missing: ['active_doctor'] },
    });
    expect(h.apply).not.toHaveBeenCalled();
  });

  it('does not save a proposed contact or flag after a rejected activation', async () => {
    const h = actualReadinessSetup(null);
    const error = new SarvamDeploymentError('authentication_failed');
    h.apply.mockRejectedValueOnce(error);
    await expect(
      h.service.patchSettings(
        'clinic-1',
        {
          agent_enabled: true,
          fallback_phone: '9876543210',
        },
        'actor-1',
      ),
    ).rejects.toBe(error);
    expect(h.current).toMatchObject({ agentEnabled: false, fallbackPhone: null });
    expect(h.updateClinicSettings).not.toHaveBeenCalled();
  });
});

describe('clinic settings routing through Sarvam deployment orchestration', () => {
  it.each([false, true])(
    'routes explicit enable through Sarvam even when the saved flag is %s',
    async (oldFlag) => {
      const h = setup(oldFlag);
      await expect(
        h.service.patchSettings('clinic-1', { agent_enabled: true }, 'actor-1'),
      ).resolves.toMatchObject({ agentEnabled: true });
      expect(h.readiness).toHaveBeenCalledWith('clinic-1');
      expect(h.apply).toHaveBeenCalledWith(
        'clinic-1',
        true,
        { agentEnabled: true, updatedByUserId: 'actor-1' },
        'actor-1',
      );
      expect(h.readiness.mock.invocationCallOrder[0]).toBeLessThan(
        h.apply.mock.invocationCallOrder[0]!,
      );
      expect(h.updateClinicSettings).not.toHaveBeenCalled();
      expect(h.insertAuditLog).not.toHaveBeenCalled();
    },
  );

  it.each([false, true])(
    'routes explicit disable through Sarvam without requiring setup readiness, saved flag %s',
    async (oldFlag) => {
      const h = setup(oldFlag);
      h.readiness.mockResolvedValue({ ready: false, missing: ['doctor'] });
      await expect(
        h.service.patchSettings('clinic-1', { agent_enabled: false }, 'actor-1'),
      ).resolves.toMatchObject({ agentEnabled: false });
      expect(h.apply).toHaveBeenCalledWith(
        'clinic-1',
        false,
        { agentEnabled: false, updatedByUserId: 'actor-1' },
        'actor-1',
      );
      expect(h.readiness).not.toHaveBeenCalled();
      expect(h.updateClinicSettings).not.toHaveBeenCalled();
    },
  );

  it('blocks incomplete setup before reading settings or invoking Sarvam and records the failed enable', async () => {
    const h = setup();
    h.readiness.mockResolvedValue({ ready: false, missing: ['clinic_details', 'doctor_schedule'] });
    await expect(
      h.service.patchSettings('clinic-1', { agent_enabled: true }, 'actor-1'),
    ).rejects.toMatchObject({
      code: 'CLINIC_SETUP_INCOMPLETE',
      details: { missing: ['clinic_details', 'doctor_schedule'] },
    });
    expect(h.insertAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        clinicId: 'clinic-1',
        actorUserId: 'actor-1',
        eventType: 'clinic.agent.enable_failed',
        newValues: { missing: ['clinic_details', 'doctor_schedule'] },
      }),
    );
    expect(h.apply).not.toHaveBeenCalled();
    expect(h.findClinicSettings).not.toHaveBeenCalled();
    expect(h.updateClinicSettings).not.toHaveBeenCalled();
  });

  it('passes the whole mapped settings patch to orchestration so it commits only after provider confirmation', async () => {
    const h = setup();
    await h.service.patchSettings(
      'clinic-1',
      {
        agent_enabled: true,
        fallback_phone: '9123456780',
        max_concurrent_calls: 5,
        allow_patient_auto_cancel: false,
      },
      'actor-1',
    );
    expect(h.apply).toHaveBeenCalledWith(
      'clinic-1',
      true,
      {
        agentEnabled: true,
        fallbackPhone: '9123456780',
        maxConcurrentCalls: 5,
        allowPatientAutoCancel: false,
        updatedByUserId: 'actor-1',
      },
      'actor-1',
    );
    expect(h.updateClinicSettings).not.toHaveBeenCalled();
  });

  it('leaves normal settings edits on the existing database path without touching Sarvam', async () => {
    const h = setup(true);
    await h.service.patchSettings('clinic-1', { max_concurrent_calls: 6 }, 'actor-1');
    expect(h.updateClinicSettings).toHaveBeenCalledWith('clinic-1', {
      maxConcurrentCalls: 6,
      updatedByUserId: 'actor-1',
    });
    expect(h.apply).not.toHaveBeenCalled();
    expect(h.readiness).not.toHaveBeenCalled();
    expect(h.insertAuditLog).not.toHaveBeenCalled();
  });

  it.each(['authentication_failed', 'timeout'] as const)(
    'propagates a provider %s without saving the requested flag or companion settings locally',
    async (reason) => {
      const h = setup();
      const error = new SarvamDeploymentError(reason, reason === 'timeout');
      h.apply.mockRejectedValueOnce(error);
      await expect(
        h.service.patchSettings(
          'clinic-1',
          { agent_enabled: true, max_concurrent_calls: 5 },
          'actor-1',
        ),
      ).rejects.toBe(error);
      expect(h.current.agentEnabled).toBe(false);
      expect(h.updateClinicSettings).not.toHaveBeenCalled();
      expect(h.insertAuditLog).not.toHaveBeenCalled();
    },
  );

  it('does not invoke Sarvam when clinic settings do not exist', async () => {
    const h = setup();
    h.findClinicSettings.mockResolvedValueOnce([]);
    await expect(
      h.service.patchSettings('clinic-1', { agent_enabled: false }, 'actor-1'),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(h.apply).not.toHaveBeenCalled();
    expect(h.updateClinicSettings).not.toHaveBeenCalled();
  });

  it('does not forward unexpected routing identities from an untrusted settings object', async () => {
    const h = setup();
    await h.service.patchSettings(
      'clinic-1',
      {
        agent_enabled: true,
        primary_phone: 'ATTACKER_PHONE',
        clinicName: 'ATTACKER_NAME',
        deployment_id: 'ATTACKER_DEPLOYMENT',
      } as ClinicSettingsPatchInput,
      'actor-1',
    );
    expect(h.apply.mock.calls[0]![2]).toEqual({ agentEnabled: true, updatedByUserId: 'actor-1' });
  });
});
