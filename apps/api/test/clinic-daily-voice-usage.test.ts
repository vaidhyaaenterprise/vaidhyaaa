import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseConnection } from '@vaidya/db';

import type { SarvamDeploymentProvider } from '../src/common/adapters/sarvam-deployment.provider';
import { ClinicSubscriptionService } from '../src/modules/clinic-setup/clinic-subscription.service';
import type { NotificationOutboxService } from '../src/modules/notification/notification-outbox.service';

const repos = vi.hoisted(() => ({
  platform: {
    findClinicSubscriptionWithPlan: vi.fn(),
    claimDailyAgentUsageRefresh: vi.fn(),
    saveDailyAgentUsage: vi.fn(),
  },
  clinics: { findClinicById: vi.fn() },
  auth: { findUserById: vi.fn() },
}));

vi.mock('@vaidya/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vaidya/db')>()),
  createRepositories: () => repos,
}));

describe('clinic daily voice usage', () => {
  const deployment = { orgId: 'org', workspaceId: 'workspace', id: 'clinic-deployment' };
  const plan = {
    id: 'subscription-a',
    status: 'active',
    planName: 'Hospital plan',
    includedVoiceMinutes: 30,
    clinicActive: true,
    timezone: 'Asia/Kolkata',
    deployment,
  };
  let getInteractionUsage: ReturnType<typeof vi.fn>;
  let service: ClinicSubscriptionService;
  let enqueue: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    repos.platform.findClinicSubscriptionWithPlan.mockResolvedValue([plan]);
    repos.platform.claimDailyAgentUsageRefresh.mockResolvedValue([{ id: plan.id }]);
    repos.platform.saveDailyAgentUsage.mockImplementation(
      async ({ date, deploymentId, minutes, callCount, checkedAt }) => [
        {
          agentUsageOn: date,
          agentUsageDeploymentId: deploymentId,
          currentAgentMinutes: minutes,
          currentAgentCallCount: callCount,
          agentUsageCheckedAt: checkedAt,
        },
      ],
    );
    getInteractionUsage = vi.fn();
    enqueue = vi.fn().mockResolvedValue({ id: 'upgrade-email' });
    service = new ClinicSubscriptionService(
      {} as DatabaseConnection,
      { getInteractionUsage } as unknown as SarvamDeploymentProvider,
      { enqueue } as unknown as NotificationOutboxService,
    );
  });

  afterEach(() => vi.useRealTimers());

  it('switches dates and keeps the plan limit at midnight in the clinic timezone', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    getInteractionUsage
      .mockResolvedValueOnce({ appId: 'app', callCount: 2, durationSeconds: 59.06494331359863 })
      .mockResolvedValueOnce({ appId: 'app', callCount: 0, durationSeconds: 0 });

    vi.setSystemTime(new Date('2026-12-30T18:29:59.999Z'));
    await expect(service.refreshVoiceUsage('clinic-a')).resolves.toEqual({
      date: '2026-12-30',
      reset_at: '2026-12-30T18:30:00.000Z',
      plan_name: 'Hospital plan',
      included_voice_minutes: 30,
      used_voice_seconds: 59.06494331359863,
      call_count: 2,
      synced_at: '2026-12-30T18:29:59.999Z',
      agent_limit_reached: false,
    });
    expect(repos.platform.saveDailyAgentUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        clinicId: 'clinic-a',
        subscriptionId: plan.id,
        deploymentId: deployment.id,
        appId: 'app',
        date: '2026-12-30',
        callCount: 2,
      }),
    );
    expect(getInteractionUsage).toHaveBeenNthCalledWith(1, {
      orgId: deployment.orgId,
      workspaceId: deployment.workspaceId,
      deploymentId: deployment.id,
      appId: null,
      start: new Date('2026-12-29T18:30:00.000Z'),
      end: new Date('2026-12-30T18:29:59.999Z'),
    });

    vi.setSystemTime(new Date('2026-12-30T18:30:00.000Z'));
    await expect(service.refreshVoiceUsage('clinic-a')).resolves.toMatchObject({
      date: '2026-12-31',
      reset_at: '2026-12-31T18:30:00.000Z',
      included_voice_minutes: 30,
      used_voice_seconds: 0,
    });
    expect(getInteractionUsage).toHaveBeenNthCalledWith(2, {
      orgId: deployment.orgId,
      workspaceId: deployment.workspaceId,
      deploymentId: deployment.id,
      appId: null,
      start: new Date('2026-12-30T18:30:00.000Z'),
      end: new Date('2026-12-31T18:29:59.999Z'),
    });
  });

  it('does not request analytics until a Sarvam deployment is linked', async () => {
    repos.platform.findClinicSubscriptionWithPlan.mockResolvedValueOnce([{ ...plan, deployment: null }]);
    await expect(service.refreshVoiceUsage('clinic-a')).resolves.toBeNull();
    expect(getInteractionUsage).not.toHaveBeenCalled();
  });

  it('returns saved usage while Sarvam is slow or another worker holds the refresh lease', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-30T12:00:00.000Z'));
    repos.platform.findClinicSubscriptionWithPlan.mockResolvedValue([{
      ...plan,
      agentUsageDeploymentId: deployment.id,
      agentUsageOn: '2026-12-30',
      agentUsageCheckedAt: new Date('2026-12-30T11:58:00.000Z'),
      currentAgentMinutes: 12.5,
      currentAgentCallCount: 3,
    }]);
    repos.platform.claimDailyAgentUsageRefresh.mockResolvedValueOnce([]);
    const saved = { included_voice_minutes: 30, call_count: 3, used_voice_seconds: 750 };
    await expect(service.getStoredVoiceUsage('clinic-a')).resolves.toMatchObject({ usage: saved });
    await expect(service.refreshVoiceUsage('clinic-a')).resolves.toMatchObject(saved);
    expect(getInteractionUsage).not.toHaveBeenCalled();
    expect(repos.platform.saveDailyAgentUsage).not.toHaveBeenCalled();
  });

  it('queues an upgrade email using the saved clinic plan and the administrator’s request', async () => {
    repos.platform.findClinicSubscriptionWithPlan.mockResolvedValueOnce([
      {
        status: 'active',
        subscriptionPlan: 'basic',
        doctorLoginLimit: 2,
        dailyAgentMinutesLimit: 30,
        activityLogVisibleDays: 30,
        planName: 'Pilot',
      },
    ]);
    repos.clinics.findClinicById.mockResolvedValueOnce([
      { name: 'Example Clinic', uniqueNumber: 1003 },
    ]);
    repos.auth.findUserById.mockResolvedValueOnce([
      { name: 'Clinic Admin', email: 'admin@example.test' },
    ]);
    const requestId = '00000000-0000-4000-8000-000000000001';

    await expect(
      service.requestUpgrade('clinic-a', 'admin-a', {
        request_id: requestId,
        requested_plan: 'Custom with 90 minutes per day',
      }),
    ).resolves.toEqual({ submitted: true });

    expect(repos.auth.findUserById).toHaveBeenCalledWith('admin-a');
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledWith({
      clinicId: 'clinic-a',
      eventType: 'clinic.subscription_upgrade_requested',
      recipientType: 'platform_admin',
      recipientEmail: 'vaidhyaaenterprise@gmail.com',
      channel: 'email',
      templateKey: 'clinic.subscription_upgrade_requested',
      deduplicationKey: `clinic.subscription_upgrade_requested:${requestId}`,
      payload: {
        clinic_name: 'Example Clinic',
        clinic_number: '1003',
        current_plan: 'Basic',
        daily_agent_minutes_limit: '30',
        requested_plan: 'Custom with 90 minutes per day',
        requester_name: 'Clinic Admin',
        requester_email: 'admin@example.test',
      },
    });
    expect(getInteractionUsage).not.toHaveBeenCalled();
  });
});
