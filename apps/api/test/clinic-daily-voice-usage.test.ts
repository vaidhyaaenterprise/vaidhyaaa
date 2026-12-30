import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseConnection } from '@vaidya/db';

import type { SarvamDeploymentProvider } from '../src/common/adapters/sarvam-deployment.provider';
import { ClinicSubscriptionService } from '../src/modules/clinic-setup/clinic-subscription.service';
import type { NotificationOutboxService } from '../src/modules/notification/notification-outbox.service';

const repos = vi.hoisted(() => ({
  platform: { findClinicSubscriptionWithPlan: vi.fn(), saveDailyAgentUsage: vi.fn() },
  clinics: { findClinicById: vi.fn() },
  auth: { findUserById: vi.fn() },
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
  let enqueue: ReturnType<typeof vi.fn>;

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
    enqueue = vi.fn().mockResolvedValue({ id: 'upgrade-email' });
    service = new ClinicSubscriptionService(
      {} as DatabaseConnection,
      { getInteractionDurationSeconds } as unknown as SarvamDeploymentProvider,
      { enqueue } as unknown as NotificationOutboxService,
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
    expect(getInteractionDurationSeconds).not.toHaveBeenCalled();
  });
});
