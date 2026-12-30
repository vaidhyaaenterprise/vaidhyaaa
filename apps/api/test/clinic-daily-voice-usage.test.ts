import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseConnection } from '@vaidya/db';

import type { SarvamDeploymentProvider } from '../src/common/adapters/sarvam-deployment.provider';
import { ClinicSubscriptionService } from '../src/modules/clinic-setup/clinic-subscription.service';

const repos = vi.hoisted(() => ({
  platform: { findClinicSubscriptionWithPlan: vi.fn(), saveDailyAgentUsage: vi.fn() },
  clinics: { findClinicById: vi.fn() },
  sarvamDeployments: { find: vi.fn() },
}));

vi.mock('@vaidya/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vaidya/db')>()),
  createRepositories: () => repos,
}));

describe('clinic daily voice usage', () => {
  const deployment = { orgId: 'org', workspaceId: 'workspace', deploymentId: 'clinic-deployment' };
  let getInteractionDurationSeconds: ReturnType<typeof vi.fn>;
  let service: ClinicSubscriptionService;

  beforeEach(() => {
    repos.platform.findClinicSubscriptionWithPlan.mockResolvedValue([
      { status: 'active', planName: 'Hospital plan', includedVoiceMinutes: 30 },
    ]);
    repos.clinics.findClinicById.mockResolvedValue([{ timezone: 'Asia/Kolkata' }]);
    repos.sarvamDeployments.find.mockResolvedValue(deployment);
    repos.platform.saveDailyAgentUsage.mockImplementation(
      async ({ date, deploymentId, minutes }) => [
        {
          agentUsageOn: date,
          agentUsageDeploymentId: deploymentId,
          currentAgentMinutes: minutes,
        },
      ],
    );
    getInteractionDurationSeconds = vi.fn();
    service = new ClinicSubscriptionService(
      {} as DatabaseConnection,
      { getInteractionDurationSeconds } as unknown as SarvamDeploymentProvider,
    );
  });

  afterEach(() => vi.useRealTimers());

  it('switches dates and keeps the plan limit at midnight in the clinic timezone', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    getInteractionDurationSeconds
      .mockResolvedValueOnce(59.064943313598634)
      .mockResolvedValueOnce(0);

    vi.setSystemTime(new Date('2026-12-30T18:29:59.999Z'));
    await expect(service.getTodayVoiceUsage('clinic-a')).resolves.toEqual({
      date: '2026-12-30',
      reset_at: '2026-12-30T18:30:00.000Z',
      plan_name: 'Hospital plan',
      included_voice_minutes: 30,
      used_voice_seconds: 59.064943313598634,
      agent_limit_reached: false,
    });
    expect(repos.sarvamDeployments.find).toHaveBeenCalledWith('clinic-a');
    expect(repos.platform.saveDailyAgentUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        clinicId: 'clinic-a',
        deploymentId: deployment.deploymentId,
        date: '2026-12-30',
      }),
    );
    expect(getInteractionDurationSeconds).toHaveBeenNthCalledWith(1, {
      ...deployment,
      start: new Date('2026-12-29T18:30:00.000Z'),
      end: new Date('2026-12-30T18:29:59.999Z'),
    });

    vi.setSystemTime(new Date('2026-12-30T18:30:00.000Z'));
    await expect(service.getTodayVoiceUsage('clinic-a')).resolves.toMatchObject({
      date: '2026-12-31',
      reset_at: '2026-12-31T18:30:00.000Z',
      included_voice_minutes: 30,
      used_voice_seconds: 0,
    });
    expect(getInteractionDurationSeconds).toHaveBeenNthCalledWith(2, {
      ...deployment,
      start: new Date('2026-12-30T18:30:00.000Z'),
      end: new Date('2026-12-31T18:29:59.999Z'),
    });
  });

  it('does not request analytics until a Sarvam deployment is linked', async () => {
    repos.sarvamDeployments.find.mockResolvedValue(null);
    await expect(service.getTodayVoiceUsage('clinic-a')).resolves.toBeNull();
    expect(getInteractionDurationSeconds).not.toHaveBeenCalled();
  });
});
