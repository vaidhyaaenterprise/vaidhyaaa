import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { refreshClinicSettings } from '@/lib/api/clinic-settings';
import { fetchTodayVoiceUsage } from '@/lib/api/clinic-subscription';
import { VoiceMinutesBalance } from './VoiceMinutesBalance';

vi.mock('@/lib/api/clinic-subscription', () => ({ fetchTodayVoiceUsage: vi.fn() }));
vi.mock('@/lib/api/clinic-settings', () => ({ refreshClinicSettings: vi.fn() }));

const usage = {
  date: '2026-12-30',
  reset_at: '2026-12-30T18:30:00.000Z',
  plan_name: 'Hospital plan',
  included_voice_minutes: 30,
  used_voice_seconds: 0,
};

describe('VoiceMinutesBalance', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-30T06:30:00.000Z'));
    vi.mocked(fetchTodayVoiceUsage).mockReset();
    vi.mocked(refreshClinicSettings).mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it.each([
    [30, '0.5'],
    [59.06494331359863, '0.98'],
    [90, '2'],
  ])('formats %s used seconds as %s minutes', async (seconds, minutes) => {
    vi.mocked(fetchTodayVoiceUsage).mockResolvedValue({ ...usage, used_voice_seconds: seconds });
    await act(async () => {
      render(<VoiceMinutesBalance clinicId="clinic-a" />);
    });
    expect(screen.getByText(`${minutes} of 30 min used today`)).toBeInTheDocument();
  });

  it('shows a pending snapshot while the server fetches the first usage of the day', async () => {
    vi.mocked(fetchTodayVoiceUsage).mockResolvedValue({
      ...usage, used_voice_seconds: 90, call_count: 2, synced_at: '2026-12-30T06:30:02.000Z',
    });
    render(
      <VoiceMinutesBalance clinicId="clinic-a" initialUsage={{ ...usage, synced_at: null }} />,
    );
    expect(fetchTodayVoiceUsage).not.toHaveBeenCalled();
    expect(screen.getByText('Checking usage…')).toBeInTheDocument();
    expect(screen.queryByText('30 min left')).not.toBeInTheDocument();

    await act(async () => vi.advanceTimersByTimeAsync(4_000));
    expect(screen.getByText('2 of 30 min used today')).toBeInTheDocument();
  });

  it('offers an upgrade at the exact limit and refreshes the switch before unlocking at midnight', async () => {
    vi.setSystemTime(new Date('2026-12-30T18:29:59.990Z'));
    const onUsageChange = vi.fn();
    let confirmSettings!: () => void;
    vi.mocked(refreshClinicSettings).mockReturnValue(
      new Promise<void>((resolve) => {
        confirmSettings = resolve;
      }),
    );
    vi.mocked(fetchTodayVoiceUsage)
      .mockResolvedValueOnce({ ...usage, used_voice_seconds: 1800, agent_limit_reached: true })
      .mockResolvedValueOnce({
        ...usage,
        date: '2026-12-31',
        reset_at: '2026-12-31T18:30:00.000Z',
        agent_limit_reached: false,
      });

    await act(async () => {
      render(<VoiceMinutesBalance clinicId="clinic-a" onUsageChange={onUsageChange} />);
    });
    expect(screen.getByRole('link', { name: 'Upgrade plan' })).toHaveAttribute(
      'href',
      '/settings#agent-settings',
    );
    expect(screen.getByText('Get back to answering patient calls.')).toBeInTheDocument();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(fetchTodayVoiceUsage).toHaveBeenCalledTimes(2);
    expect(refreshClinicSettings).toHaveBeenCalledWith('clinic-a', expect.any(AbortSignal));
    expect(onUsageChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ clinicId: 'clinic-a', reached: true }),
    );

    await act(async () => confirmSettings());
    expect(onUsageChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ clinicId: 'clinic-a', reached: false }),
    );
    expect(screen.queryByRole('link', { name: 'Upgrade plan' })).not.toBeInTheDocument();
    expect(screen.getByText('30 min left')).toBeInTheDocument();
    expect(screen.getByText('0 of 30 min used today')).toBeInTheDocument();
  });
});
