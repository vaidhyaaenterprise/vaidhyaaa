import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  fetchAdminAnalytics,
  type AdminAnalyticsQuery,
  type AdminAnalyticsResponse,
} from '@/lib/api/admin-analytics';
import type { DoctorAnalyticsData } from '@/lib/api/doctor-analytics';
import { AdminAnalyticsPageContent } from './AdminAnalyticsPageContent';

const { auth } = vi.hoisted(() => ({
  auth: {
    clinicRole: {
      clinic_id: 'clinic-1',
      doctor_id: null as string | null,
      role: 'clinic_admin',
      active: true,
    },
    me: { user: { id: 'admin-1' } },
  },
}));

vi.mock('@/components/auth/AuthProvider', () => ({ useAuth: () => auth }));
vi.mock('@/lib/api/admin-analytics', () => ({ fetchAdminAnalytics: vi.fn() }));

function point(periodStart: string, label: string, total: number) {
  return {
    period_start: periodStart,
    label,
    total,
    new_patients: total,
    follow_ups: 0,
  };
}

function analytics(total = 5): DoctorAnalyticsData {
  const current = point('2026-11-01', 'Nov 2026', total);
  return {
    stats: {
      confirmed_this_month: total,
      new_confirmed_this_month: total,
      follow_up_confirmed_this_month: 0,
      visited_this_month: Math.floor(total / 2),
      average_confirmed_per_day: total,
    },
    trends: {
      confirmed: { daily: [current], weekly: [current], monthly: [current] },
      visited: { daily: [current], weekly: [current], monthly: [current] },
    },
    top_conditions: [{ condition: 'General consultation', count: total }],
    age_groups: [{ label: '31–45', count: total }],
    monthly_summary: [{ ...current, average_per_day: total }],
  };
}

const doctors = [
  { id: 'doctor-1', name: 'Asha', active: true },
  { id: 'doctor-2', name: 'Dr. Bala', active: true },
  { id: 'doctor-old', name: 'Dr. Archived', active: false },
];

function response(
  total = 5,
  filters: Partial<AdminAnalyticsResponse['filters']> = {},
): AdminAnalyticsResponse {
  return {
    analytics: analytics(total),
    doctors,
    filters: {
      doctor_id: null,
      from: '2026-11-01',
      to: '2026-11-30',
      timezone: 'Asia/Kolkata',
      defaulted_to_current_month: true,
      ...filters,
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.clinicRole = {
    clinic_id: 'clinic-1',
    doctor_id: null,
    role: 'clinic_admin',
    active: true,
  };
  auth.me = { user: { id: 'admin-1' } };
  vi.mocked(fetchAdminAnalytics).mockResolvedValue(response());
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('AdminAnalyticsPageContent', () => {
  it('loads all doctors for the current month and retains inactive doctor filters', async () => {
    render(<AdminAnalyticsPageContent />);

    const totalLabel = await screen.findByText('Confirmed This Month');
    expect(within(totalLabel.parentElement!).getByText('5')).toBeInTheDocument();
    expect(screen.getAllByText('Newly Confirmed')[0]).toBeInTheDocument();
    expect(screen.getByText('Follow-ups')).toBeInTheDocument();
    const visitedLabel = screen.getByText('Visited This Month');
    expect(within(visitedLabel.parentElement!).getByText('2')).toBeInTheDocument();
    expect(screen.getByText('Showing All doctors · Current month')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Dr. Archived (Inactive)' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Dr. Asha' })).toBeInTheDocument();
    const breakdown = screen.getByTestId('admin-analytics-breakdown');
    expect(within(breakdown).getByText(/Visit Completion/)).toBeInTheDocument();
    expect(within(breakdown).getByText('Visited')).toBeInTheDocument();
    expect(within(breakdown).getByText('Not visited')).toBeInTheDocument();
    expect(screen.queryByText(/Top Conditions/)).not.toBeInTheDocument();
    expect(screen.queryByText('General consultation')).not.toBeInTheDocument();
    expect(screen.getByText('Monthly Appointment History')).toBeInTheDocument();
    expect(fetchAdminAnalytics).toHaveBeenCalledWith('clinic-1', {}, expect.any(AbortSignal));
  });

  it('uses the shared trend-series selector for clinic administrator analytics', async () => {
    render(<AdminAnalyticsPageContent />);

    const confirmedCard = await screen.findByTestId('confirmed-trend-card');
    expect(within(confirmedCard).queryByRole('button', { name: 'Area' })).not.toBeInTheDocument();
    expect(within(confirmedCard).getByRole('button', { name: 'Bar' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const visitedCard = screen.getByTestId('visited-trend-card');
    expect(within(visitedCard).queryByRole('button', { name: 'Area' })).not.toBeInTheDocument();
    expect(within(visitedCard).getByRole('button', { name: 'Bar' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const seriesSelector = within(confirmedCard).getByRole('group', {
      name: 'Confirmed trend series',
    });
    const total = within(seriesSelector).getByRole('button', { name: 'Total' });
    const newPatients = within(seriesSelector).getByRole('button', { name: 'New' });
    const followUps = within(seriesSelector).getByRole('button', { name: 'Follow-up' });
    expect(total).toHaveAttribute('aria-pressed', 'true');
    expect(newPatients).toHaveAttribute('aria-pressed', 'true');
    expect(followUps).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(total);
    expect(total).toHaveAttribute('aria-pressed', 'false');
    expect(newPatients).toHaveAttribute('aria-pressed', 'true');
    expect(followUps).toHaveAttribute('aria-pressed', 'true');
    const confirmedSummary = within(confirmedCard).getByRole('list', {
      name: 'Confirmed appointment trend values',
    });
    expect(confirmedSummary).not.toHaveTextContent('Total 5');
    expect(confirmedSummary).toHaveTextContent('New 5');
    expect(confirmedSummary).toHaveTextContent('Follow-up 0');

    const visitedSeries = within(screen.getByTestId('visited-trend-card')).getByRole('group', {
      name: 'Visited trend series',
    });
    expect(within(visitedSeries).getByRole('button', { name: 'Total' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('applies the clinic-local date presets and keeps the selected doctor', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-20T20:00:00Z'));
    vi.mocked(fetchAdminAnalytics).mockImplementation(async (_clinicId, query = {}) =>
      response(5, {
        doctor_id: query.doctor_id ?? null,
        from: query.from ?? '2026-12-01',
        to: query.to ?? '2026-12-31',
        defaulted_to_current_month: !query.from,
      }),
    );
    render(<AdminAnalyticsPageContent />);
    await screen.findByText('Confirmed This Month');

    const presets = within(screen.getByRole('group', { name: 'Date range presets' }));
    const doctor = screen.getByLabelText('Doctor');
    const week = presets.getByRole('button', { name: '7 days' });
    const month = presets.getByRole('button', { name: '1 month' });
    const year = presets.getByRole('button', { name: '1 year' });
    expect(month).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(doctor, { target: { value: 'doctor-2' } });

    fireEvent.click(week);
    expect(week).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('From')).toHaveValue('2026-12-15');
    expect(screen.getByLabelText('To')).toHaveValue('2026-12-21');
    await screen.findByText('Showing Dr. Bala · 2026-12-15 to 2026-12-21');
    expect(fetchAdminAnalytics).toHaveBeenLastCalledWith(
      'clinic-1',
      { doctor_id: 'doctor-2', from: '2026-12-15', to: '2026-12-21' },
      expect.any(AbortSignal),
    );

    fireEvent.click(year);
    expect(year).toHaveAttribute('aria-pressed', 'true');
    expect(week).toHaveAttribute('aria-pressed', 'false');
    await screen.findByText('Showing Dr. Bala · 2026-01-01 to 2026-12-31');
    expect(fetchAdminAnalytics).toHaveBeenLastCalledWith(
      'clinic-1',
      { doctor_id: 'doctor-2', from: '2026-01-01', to: '2026-12-31' },
      expect.any(AbortSignal),
    );

    fireEvent.click(month);
    expect(month).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('From')).toHaveValue('');
    expect(screen.getByLabelText('To')).toHaveValue('');
    await screen.findByText('Showing Dr. Bala · Current month');
    expect(fetchAdminAnalytics).toHaveBeenLastCalledWith(
      'clinic-1',
      { doctor_id: 'doctor-2' },
      expect.any(AbortSignal),
    );
    expect(doctor).toHaveValue('doctor-2');
  });

  it('applies a doctor and future custom range with range-accurate labels', async () => {
    vi.mocked(fetchAdminAnalytics).mockImplementation(
      async (_clinicId: string, query: AdminAnalyticsQuery = {}) =>
        query.doctor_id
          ? response(9, {
              doctor_id: query.doctor_id,
              from: query.from ?? null,
              to: query.to ?? null,
              defaulted_to_current_month: false,
            })
          : response(),
    );
    render(<AdminAnalyticsPageContent />);
    await screen.findByText('Confirmed This Month');

    fireEvent.change(screen.getByLabelText('Doctor'), { target: { value: 'doctor-1' } });
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2027-01-01' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2027-01-31' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply filters' }));

    await waitFor(() =>
      expect(fetchAdminAnalytics).toHaveBeenLastCalledWith(
        'clinic-1',
        { doctor_id: 'doctor-1', from: '2027-01-01', to: '2027-01-31' },
        expect.any(AbortSignal),
      ),
    );
    const rangeLabel = await screen.findByText('Confirmed in Range');
    expect(within(rangeLabel.parentElement!).getByText('9')).toBeInTheDocument();
    const visitedLabel = screen.getByText('Visited in Range');
    expect(within(visitedLabel.parentElement!).getByText('4')).toBeInTheDocument();
    expect(screen.getByText('Showing Dr. Asha · 2027-01-01 to 2027-01-31')).toBeInTheDocument();
    expect(
      within(screen.getByRole('group', { name: 'Date range presets' })).queryByRole('button', {
        pressed: true,
      }),
    ).toBeNull();
    expect(
      screen.getByText(
        'Visited versus not visited among confirmed appointments in the selected range.',
      ),
    ).toBeInTheDocument();
  });

  it('requires a complete ordered date pair without rejecting future dates', async () => {
    render(<AdminAnalyticsPageContent />);
    await screen.findByText('Confirmed This Month');

    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2027-02-10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Select both From and To dates');
    expect(fetchAdminAnalytics).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2027-02-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect(screen.getByRole('alert')).toHaveTextContent('From date must be on or before To date.');
    expect(fetchAdminAnalytics).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2025-01-01' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-01-02' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Select a date range of 366 days or less.');
    expect(fetchAdminAnalytics).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2027-02-10' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2027-02-28' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    await waitFor(() =>
      expect(fetchAdminAnalytics).toHaveBeenLastCalledWith(
        'clinic-1',
        { from: '2027-02-10', to: '2027-02-28' },
        expect.any(AbortSignal),
      ),
    );
  });

  it('retries an initial failure and resets applied filters', async () => {
    vi.mocked(fetchAdminAnalytics)
      .mockRejectedValueOnce(new Error('unavailable'))
      .mockResolvedValue(response());
    render(<AdminAnalyticsPageContent />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load clinic analytics');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Confirmed This Month')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Doctor'), { target: { value: 'doctor-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    await waitFor(() =>
      expect(fetchAdminAnalytics).toHaveBeenLastCalledWith(
        'clinic-1',
        { doctor_id: 'doctor-1' },
        expect.any(AbortSignal),
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    await waitFor(() =>
      expect(fetchAdminAnalytics).toHaveBeenLastCalledWith('clinic-1', {}, expect.any(AbortSignal)),
    );
    expect(screen.getByLabelText('Doctor')).toHaveValue('all');
  });

  it('shows a loading state and keeps the grouping while replacing a pending request', async () => {
    let resolveSlow!: (value: AdminAnalyticsResponse) => void;
    vi.mocked(fetchAdminAnalytics)
      .mockResolvedValueOnce(response())
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveSlow = resolve;
        }),
      )
      .mockResolvedValueOnce(
        response(7, {
          doctor_id: 'doctor-2',
          from: '2026-11-01',
          to: '2026-11-30',
          defaulted_to_current_month: true,
        }),
      );
    render(<AdminAnalyticsPageContent />);
    await screen.findByText('Confirmed This Month');
    const results = screen.getByRole('region', { name: 'Analytics results' });
    const confirmedCard = screen.getByTestId('confirmed-trend-card');
    const weekly = within(confirmedCard).getByRole('button', { name: 'Weekly' });
    fireEvent.click(weekly);

    fireEvent.change(screen.getByLabelText('Doctor'), { target: { value: 'doctor-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    await waitFor(() => expect(fetchAdminAnalytics).toHaveBeenCalledTimes(2));
    const slowSignal = vi.mocked(fetchAdminAnalytics).mock.calls[1]![2]!;
    expect(screen.getByRole('status')).toHaveTextContent('Loading analytics');
    expect(results).toHaveAttribute('aria-busy', 'true');
    expect(results).toHaveAttribute('inert');

    fireEvent.change(screen.getByLabelText('Doctor'), { target: { value: 'doctor-2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    await screen.findByText('Showing Dr. Bala · Current month');
    expect(fetchAdminAnalytics).toHaveBeenCalledTimes(3);
    expect(slowSignal.aborted).toBe(true);
    expect(results).toHaveAttribute('aria-busy', 'false');
    expect(results).not.toHaveAttribute('inert');
    expect(screen.queryByText('Loading analytics')).not.toBeInTheDocument();
    expect(weekly).toHaveAttribute('aria-pressed', 'true');
    const totalLabel = screen.getByText('Confirmed This Month');
    expect(within(totalLabel.parentElement!).getByText('7')).toBeInTheDocument();

    await act(async () => resolveSlow(response(99)));
    await waitFor(() => expect(within(totalLabel.parentElement!).queryByText('99')).toBeNull());
  });

  it('does not request clinic-wide analytics for a doctor login', () => {
    auth.clinicRole = { ...auth.clinicRole, role: 'doctor', doctor_id: 'doctor-1' };
    render(<AdminAnalyticsPageContent />);
    expect(screen.getByRole('alert')).toHaveTextContent('Clinic admin access required');
    expect(fetchAdminAnalytics).not.toHaveBeenCalled();
  });
});
