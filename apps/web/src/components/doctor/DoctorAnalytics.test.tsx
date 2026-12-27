import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchDoctorAnalytics, type DoctorAnalyticsData } from '@/lib/api/doctor-analytics';
import { DoctorAnalytics } from './DoctorAnalytics';

const { auth } = vi.hoisted(() => ({
  auth: {
    clinicRole: {
      clinic_id: 'clinic-1',
      doctor_id: 'doctor-1' as string | null,
      role: 'doctor',
      active: true,
    },
    me: { user: { name: 'Dynamic' } },
  },
}));

vi.mock('@/components/auth/AuthProvider', () => ({ useAuth: () => auth }));
vi.mock('@/lib/api/doctor-analytics', () => ({ fetchDoctorAnalytics: vi.fn() }));

function point(
  periodStart: string,
  label: string,
  total: number,
  newPatients = Math.floor(total / 2),
  followUps = Math.ceil(total / 2),
) {
  return {
    period_start: periodStart,
    label,
    total,
    new_patients: newPatients,
    follow_ups: followUps,
  };
}

function analyticsData(): DoctorAnalyticsData {
  return {
    stats: {
      confirmed_this_month: 42,
      new_confirmed_this_month: 17,
      follow_up_confirmed_this_month: 25,
      visited_this_month: 11,
      average_confirmed_per_day: 3,
    },
    trends: {
      confirmed: {
        daily: [point('2026-11-17', '17 Nov', 8)],
        weekly: [point('2026-11-16', '16–22 Nov', 19)],
        monthly: [point('2026-11-01', 'Nov 2026', 42, 17, 25)],
      },
      visited: {
        daily: [point('2026-11-17', '17 Nov', 3)],
        weekly: [point('2026-11-16', '16–22 Nov', 7)],
        monthly: [point('2026-11-01', 'Nov 2026', 11)],
      },
    },
    top_conditions: [
      { condition: 'Condition Six', count: 1 },
      { condition: 'Condition Three', count: 4 },
      { condition: 'Condition One', count: 6 },
      { condition: 'Condition Five', count: 2 },
      { condition: 'Condition Two', count: 5 },
      { condition: 'Condition Four', count: 3 },
      { condition: '   ', count: 100 },
    ],
    age_groups: [
      { label: '0–18', count: 4 },
      { label: '19–30', count: 12 },
      { label: '31–45', count: 0 },
    ],
    monthly_summary: [
      { ...point('2026-05-01', 'May 2026', 5), average_per_day: 1 },
      { ...point('2026-06-01', 'Jun 2026', 6), average_per_day: 1 },
      { ...point('2026-07-01', 'Jul 2026', 7), average_per_day: 1 },
      { ...point('2026-08-01', 'Aug 2026', 8), average_per_day: 1 },
      { ...point('2026-09-01', 'Sep 2026', 9), average_per_day: 1 },
      { ...point('2026-10-01', 'Oct 2026', 10), average_per_day: 2 },
      { ...point('2026-11-01', 'Nov 2026', 42, 17, 25), average_per_day: 3 },
    ],
  };
}

function emptyAnalytics(): DoctorAnalyticsData {
  const zeroMonthly = ['Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov'].map((label, index) => ({
    ...point(`2026-${String(index + 6).padStart(2, '0')}-01`, `${label} 2026`, 0),
    average_per_day: 0,
  }));
  return {
    stats: {
      confirmed_this_month: 0,
      new_confirmed_this_month: 0,
      follow_up_confirmed_this_month: 0,
      visited_this_month: 0,
      average_confirmed_per_day: 0,
    },
    trends: {
      confirmed: {
        daily: [point('2026-11-17', '17 Nov', 0)],
        weekly: [point('2026-11-16', '16–22 Nov', 0)],
        monthly: zeroMonthly,
      },
      visited: {
        daily: [point('2026-11-17', '17 Nov', 0)],
        weekly: [point('2026-11-16', '16–22 Nov', 0)],
        monthly: zeroMonthly,
      },
    },
    top_conditions: [],
    age_groups: [
      { label: '0–18', count: 0 },
      { label: '19–30', count: 0 },
      { label: '31–45', count: 0 },
      { label: '46–60', count: 0 },
      { label: '61–75', count: 0 },
      { label: '76+', count: 0 },
    ],
    monthly_summary: zeroMonthly,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.clinicRole = {
    clinic_id: 'clinic-1',
    doctor_id: 'doctor-1',
    role: 'doctor',
    active: true,
  };
  vi.mocked(fetchDoctorAnalytics).mockResolvedValue(analyticsData());
});

afterEach(cleanup);

describe('DoctorAnalytics', () => {
  it('renders visit completion, five KPIs, and up to six months of appointment history', async () => {
    render(<DoctorAnalytics />);

    expect(
      screen.getByText(
        'Visualise confirmed appointments, completed visits, age groups, and trends for Dr. Dynamic',
      ),
    ).toBeInTheDocument();

    const totalCard = (await screen.findByText('Confirmed This Month')).parentElement!;
    expect(within(totalCard).getByText('42')).toBeInTheDocument();
    expect(within(totalCard).getByText('Includes visits and no-shows')).toBeInTheDocument();
    expect(within(totalCard).queryByText(/currently confirmed/i)).not.toBeInTheDocument();
    const newlyConfirmedCard = screen.getAllByText('Newly Confirmed')[0]!.parentElement!;
    expect(within(newlyConfirmedCard).getByText('17')).toBeInTheDocument();
    const followUpCard = screen.getByText('Follow-ups').parentElement!;
    expect(within(followUpCard).getByText('25')).toBeInTheDocument();
    const visitedKpi = screen.getByText('Visited This Month').parentElement!;
    expect(within(visitedKpi).getByText('11')).toBeInTheDocument();
    expect(screen.getByText('Daily Average')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Confirmed Appointment Trend' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'All confirmed appointments by scheduled date, including those later visited or marked no-show.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Visited Appointment Trend' })).toBeInTheDocument();

    const confirmedCard = screen.getByTestId('confirmed-trend-card');
    expect(within(confirmedCard).queryByRole('button', { name: 'Area' })).not.toBeInTheDocument();
    expect(within(confirmedCard).getByRole('button', { name: 'Bar' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(confirmedCard).getByText('17/11/2026')).toBeInTheDocument();
    expect(within(confirmedCard).getByTitle('17/11/2026: Total 8')).toBeInTheDocument();
    expect(within(confirmedCard).getByTitle('17/11/2026: New 4')).toBeInTheDocument();
    expect(within(confirmedCard).getByTitle('17/11/2026: Follow-up 4')).toBeInTheDocument();
    fireEvent.click(within(confirmedCard).getByRole('button', { name: 'Weekly' }));
    expect(within(confirmedCard).getByText('16/11/2026')).toBeInTheDocument();

    const visitedCard = screen.getByTestId('visited-trend-card');
    expect(within(visitedCard).queryByRole('button', { name: 'Area' })).not.toBeInTheDocument();
    expect(within(visitedCard).getByRole('button', { name: 'Bar' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(visitedCard).getByTitle('17/11/2026: Total 3')).toBeInTheDocument();
    expect(within(visitedCard).getByRole('button', { name: 'Daily' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    const breakdown = screen.getByTestId('doctor-analytics-breakdown');
    expect(within(breakdown).getByText(/Visit Completion/)).toBeInTheDocument();
    expect(
      within(breakdown).getByText(
        'Visited versus not visited among confirmed appointments this month.',
      ),
    ).toBeInTheDocument();
    const visitedOutcome = within(breakdown).getByText('Visited').closest('div')!;
    expect(within(visitedOutcome).getByText('11')).toBeInTheDocument();
    const notVisitedOutcome = within(breakdown).getByText('Not visited').closest('div')!;
    expect(within(notVisitedOutcome).getByText('31')).toBeInTheDocument();
    expect(screen.queryByText(/Top Conditions/)).not.toBeInTheDocument();
    expect(screen.queryByText('Condition One')).not.toBeInTheDocument();
    expect(screen.queryByText('Condition Six')).not.toBeInTheDocument();
    expect(screen.queryByText('Visit Type')).not.toBeInTheDocument();

    const summary = screen.getByRole('table');
    expect(screen.getByText('Monthly Appointment History')).toBeInTheDocument();
    expect(within(summary).getAllByRole('row')).toHaveLength(7);
    expect(within(summary).queryByText('05/2026')).not.toBeInTheDocument();
    for (const month of ['06/2026', '07/2026', '08/2026', '09/2026', '10/2026', '11/2026']) {
      expect(within(summary).getByText(month)).toBeInTheDocument();
    }
    expect(within(summary).getByText('Confirmed Appointments')).toBeInTheDocument();
    expect(within(summary).getByText('Newly Confirmed')).toBeInTheDocument();
    expect(within(summary).getByText('Follow-up Appointments')).toBeInTheDocument();
    const currentMonthRow = within(summary).getByText('11/2026').closest('tr')!;
    expect(within(currentMonthRow).getByText('42')).toBeInTheDocument();
    expect(within(currentMonthRow).getByText('17')).toBeInTheDocument();
    expect(within(currentMonthRow).getByText('25')).toBeInTheDocument();
    expect(fetchDoctorAnalytics).toHaveBeenCalledWith('clinic-1', expect.any(AbortSignal));
  });

  it('shows readable count axes, point tooltips, and age-group counts', async () => {
    render(<DoctorAnalytics />);

    const trendChart = await screen.findByTestId('confirmed-trend-chart');
    expect(
      Array.from(trendChart.querySelectorAll('[data-axis-value]')).map(
        (element) => element.textContent,
      ),
    ).toEqual(['0', '2', '4', '6', '8']);

    const dailyPoint = within(trendChart).getByTestId('confirmed-trend-chart-period-2026-11-17');
    fireEvent.mouseEnter(dailyPoint);
    let tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('17/11/2026');
    expect(tooltip).toHaveTextContent('Total8');
    expect(tooltip).toHaveTextContent('New4');
    expect(tooltip).toHaveTextContent('Follow-up4');
    fireEvent.mouseLeave(dailyPoint);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    fireEvent.focus(dailyPoint);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Total8');
    fireEvent.blur(dailyPoint);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    const confirmedCard = screen.getByTestId('confirmed-trend-card');
    const visitedCard = screen.getByTestId('visited-trend-card');
    fireEvent.click(within(confirmedCard).getByRole('button', { name: 'Weekly' }));
    expect(within(confirmedCard).getByRole('button', { name: 'Weekly' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(visitedCard).getByRole('button', { name: 'Daily' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(
      Array.from(
        (await screen.findByTestId('confirmed-trend-chart')).querySelectorAll('[data-axis-value]'),
      ).map((element) => element.textContent),
    ).toEqual(['0', '5', '10', '15', '20']);

    fireEvent.click(within(confirmedCard).getByRole('button', { name: 'Line' }));
    expect(within(confirmedCard).getByRole('button', { name: 'Line' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    fireEvent.click(within(confirmedCard).getByRole('button', { name: 'Bar' }));
    expect(within(confirmedCard).getByRole('button', { name: 'Bar' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    const visitedChart = screen.getByTestId('visited-trend-chart');
    const visitedPoint = within(visitedChart).getByTestId('visited-trend-chart-period-2026-11-17');
    fireEvent.mouseEnter(visitedPoint);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Total3');
    expect(visitedPoint).toHaveAttribute(
      'aria-describedby',
      'visited-trend-chart-tooltip-2026-11-17',
    );
    fireEvent.mouseLeave(visitedPoint);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    const ageChart = screen.getByTestId('age-distribution-chart');
    expect(within(ageChart).getByTestId('age-group-0')).toHaveTextContent('4');
    expect(within(ageChart).getByTestId('age-group-1')).toHaveTextContent('12');
    expect(within(ageChart).getByTestId('age-group-2')).toHaveTextContent('0');

    const ageGroup = within(ageChart).getByRole('button', { name: 'Age 19–30: 12 patients' });
    fireEvent.mouseEnter(ageGroup);
    tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('19–30: 12 patients');
    fireEvent.mouseLeave(ageGroup);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('lets each chart independently show any one, two, or all three trend series', async () => {
    render(<DoctorAnalytics />);

    const confirmedCard = await screen.findByTestId('confirmed-trend-card');
    const visitedCard = screen.getByTestId('visited-trend-card');
    const confirmedSeries = within(confirmedCard).getByRole('group', {
      name: 'Confirmed trend series',
    });
    const visitedSeries = within(visitedCard).getByRole('group', {
      name: 'Visited trend series',
    });
    const confirmedTotal = within(confirmedSeries).getByRole('button', { name: 'Total' });
    const confirmedNew = within(confirmedSeries).getByRole('button', { name: 'New' });
    const confirmedFollowUp = within(confirmedSeries).getByRole('button', {
      name: 'Follow-up',
    });

    for (const button of [confirmedTotal, confirmedNew, confirmedFollowUp]) {
      expect(button).toHaveAttribute('aria-pressed', 'true');
    }
    for (const label of ['Total', 'New', 'Follow-up']) {
      expect(within(visitedSeries).getByRole('button', { name: label })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    }

    fireEvent.click(confirmedTotal);
    expect(confirmedTotal).toHaveAttribute('aria-pressed', 'false');
    expect(confirmedNew).toHaveAttribute('aria-pressed', 'true');
    expect(confirmedFollowUp).toHaveAttribute('aria-pressed', 'true');

    const confirmedChart = within(confirmedCard).getByTestId('confirmed-trend-chart');
    expect(within(confirmedChart).queryByTitle('17/11/2026: Total 8')).not.toBeInTheDocument();
    expect(within(confirmedChart).getByTitle('17/11/2026: New 4')).toBeInTheDocument();
    expect(within(confirmedChart).getByTitle('17/11/2026: Follow-up 4')).toBeInTheDocument();
    expect(
      Array.from(confirmedChart.querySelectorAll('[data-axis-value]')).map(
        (element) => element.textContent,
      ),
    ).toEqual(['0', '1', '2', '3', '4']);

    const dailyPoint = within(confirmedChart).getByTestId(
      'confirmed-trend-chart-period-2026-11-17',
    );
    fireEvent.mouseEnter(dailyPoint);
    let tooltip = screen.getByRole('tooltip');
    expect(tooltip).not.toHaveTextContent('Total8');
    expect(tooltip).toHaveTextContent('New4');
    expect(tooltip).toHaveTextContent('Follow-up4');
    fireEvent.mouseLeave(dailyPoint);

    const confirmedSummary = within(confirmedCard).getByRole('list', {
      name: 'Confirmed appointment trend values',
    });
    expect(confirmedSummary).not.toHaveTextContent('Total 8');
    expect(confirmedSummary).toHaveTextContent('New 4');
    expect(confirmedSummary).toHaveTextContent('Follow-up 4');

    fireEvent.click(confirmedFollowUp);
    expect(confirmedFollowUp).toHaveAttribute('aria-pressed', 'false');
    expect(confirmedNew).toHaveAttribute('aria-pressed', 'true');
    expect(confirmedNew).toBeDisabled();
    fireEvent.click(confirmedNew);
    expect(confirmedNew).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(within(confirmedCard).getByRole('button', { name: 'Weekly' }));
    expect(confirmedTotal).toHaveAttribute('aria-pressed', 'false');
    expect(confirmedFollowUp).toHaveAttribute('aria-pressed', 'false');
    expect(confirmedNew).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(confirmedTotal);
    fireEvent.click(confirmedFollowUp);
    for (const button of [confirmedTotal, confirmedNew, confirmedFollowUp]) {
      expect(button).toHaveAttribute('aria-pressed', 'true');
    }

    for (const label of ['Total', 'New', 'Follow-up']) {
      expect(within(visitedSeries).getByRole('button', { name: label })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    }

    const visitedChart = within(visitedCard).getByTestId('visited-trend-chart');
    const visitedPoint = within(visitedChart).getByTestId('visited-trend-chart-period-2026-11-17');
    fireEvent.mouseEnter(visitedPoint);
    tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('Total3');
    expect(tooltip).toHaveTextContent('New1');
    expect(tooltip).toHaveTextContent('Follow-up2');
  });

  it('keeps a year of daily data inspectable while spacing labels and hiding zero bars', async () => {
    const analytics = analyticsData();
    const dayLabel = new Intl.DateTimeFormat('en-GB', {
      day: '2-digit',
      month: 'short',
      timeZone: 'UTC',
    });
    analytics.trends.confirmed.daily = Array.from({ length: 366 }, (_, index) => {
      const date = new Date(Date.UTC(2026, 0, index + 1));
      return point(date.toISOString().slice(0, 10), dayLabel.format(date), index === 365 ? 3 : 0);
    });
    vi.mocked(fetchDoctorAnalytics).mockResolvedValueOnce(analytics);
    render(<DoctorAnalytics />);

    const card = await screen.findByTestId('confirmed-trend-card');
    const chart = within(card).getByTestId('confirmed-trend-chart');
    const ticks = Array.from(chart.querySelectorAll('time'));
    expect(ticks.length).toBeLessThanOrEqual(11);
    expect(ticks[0]).toHaveTextContent('01/01/2026');
    expect(ticks.at(-1)).toHaveTextContent('01/01/2027');
    expect(within(chart).getByTitle('02/01/2026: Total 0')).toHaveStyle({ height: '0%' });

    const buttons = within(chart).getAllByRole('button');
    expect(buttons).toHaveLength(366);
    expect(buttons.filter((button) => button.tabIndex === 0)).toEqual([buttons[0]]);
    act(() => buttons[0]?.focus());
    fireEvent.keyDown(buttons[0]!, { key: 'End' });
    expect(buttons[365]).toHaveFocus();
    expect(screen.getByRole('tooltip')).toHaveTextContent('01/01/2027');
    expect(screen.getByRole('tooltip')).toHaveTextContent('Total3');
    fireEvent.keyDown(buttons[365]!, { key: 'ArrowLeft' });
    expect(buttons[364]).toHaveFocus();
    expect(screen.getByRole('tooltip')).toHaveTextContent('31/12/2026');
    expect(screen.getByRole('tooltip')).toHaveTextContent('Total0');

    fireEvent.click(within(card).getByRole('button', { name: 'Line' }));
    expect(chart.querySelectorAll('time')).toHaveLength(ticks.length);
    expect(within(chart).getAllByRole('button')).toHaveLength(366);
  });

  it('recognizes zero-filled database buckets as empty while retaining six summary months', async () => {
    vi.mocked(fetchDoctorAnalytics).mockResolvedValueOnce(emptyAnalytics());
    render(<DoctorAnalytics />);
    expect(
      await screen.findByText('No selected confirmed appointment trend data is available yet.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('No selected visited appointment trend data is available yet.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('No confirmed appointment outcomes are available for this period.'),
    ).toBeInTheDocument();
    expect(screen.getByText('No patient age data is available yet.')).toBeInTheDocument();
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(7);
    expect(
      screen.queryByText('No confirmed appointment data is available since activation.'),
    ).not.toBeInTheDocument();
  });

  it('shows an error and retries the database request', async () => {
    vi.mocked(fetchDoctorAnalytics)
      .mockRejectedValueOnce(new Error('unavailable'))
      .mockResolvedValueOnce(analyticsData());
    render(<DoctorAnalytics />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load analytics');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Confirmed This Month')).toBeInTheDocument();
    expect(fetchDoctorAnalytics).toHaveBeenCalledTimes(2);
  });

  it('does not request clinic analytics without an active linked doctor', () => {
    auth.clinicRole.doctor_id = null;
    render(<DoctorAnalytics />);
    expect(screen.getByRole('alert')).toHaveTextContent('Doctor profile not linked');
    expect(fetchDoctorAnalytics).not.toHaveBeenCalled();
  });

  it('aborts and ignores a stale request when the doctor membership changes', async () => {
    let resolveFirst!: (data: DoctorAnalyticsData) => void;
    vi.mocked(fetchDoctorAnalytics)
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveFirst = resolve;
        }),
      )
      .mockResolvedValueOnce({
        ...analyticsData(),
        stats: { ...analyticsData().stats, confirmed_this_month: 7 },
      });

    const view = render(<DoctorAnalytics />);
    const firstSignal = vi.mocked(fetchDoctorAnalytics).mock.calls[0]![1]!;
    auth.clinicRole = { ...auth.clinicRole, clinic_id: 'clinic-2', doctor_id: 'doctor-2' };
    view.rerender(<DoctorAnalytics />);
    expect(firstSignal.aborted).toBe(true);
    const totalCard = (await screen.findByText('Confirmed This Month')).parentElement!;
    expect(within(totalCard).getByText('7')).toBeInTheDocument();
    resolveFirst(analyticsData());
    await waitFor(() => expect(within(totalCard).queryByText('42')).not.toBeInTheDocument());
  });
});
