import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchDoctorActivity, type DoctorActivityPage } from '@/lib/api/doctor-activity';
import { DoctorActivityLog } from './DoctorActivityLog';

const { auth } = vi.hoisted(() => ({
  auth: {
    clinicRole: {
      clinic_id: 'clinic-1',
      doctor_id: 'doctor-1' as string | null,
      role: 'doctor',
      active: true,
    },
    me: { user: { id: 'user-1' } },
  },
}));

vi.mock('@/components/auth/AuthProvider', () => ({ useAuth: () => auth }));
vi.mock('@/lib/api/doctor-activity', () => ({
  fetchDoctorActivity: vi.fn(),
}));

function page(overrides: Partial<DoctorActivityPage> = {}): DoctorActivityPage {
  return {
    entries: [
      {
        id: 'log-1',
        action: 'appointment.visited',
        summary: 'Marked an appointment as visited.',
        source: 'automatic',
        occurredAt: '2026-11-21T18:35:00.000Z',
      },
    ],
    nextCursor: null,
    timezone: 'Asia/Kolkata',
    earliestDate: '2026-08-21',
    todayDate: '2026-11-22',
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.clinicRole = { clinic_id: 'clinic-1', doctor_id: 'doctor-1', role: 'doctor', active: true };
  auth.me = { user: { id: 'user-1' } };
  vi.mocked(fetchDoctorActivity).mockResolvedValue(page());
});

afterEach(cleanup);

describe('DoctorActivityLog', () => {
  it('loads the latest page, groups by clinic-local day and keeps originals read-only', async () => {
    render(<DoctorActivityLog />);
    expect(await screen.findByText('Marked an appointment as visited.')).toBeInTheDocument();
    expect(fetchDoctorActivity).toHaveBeenCalledWith(
      'clinic-1',
      { order: 'desc' },
      expect.any(AbortSignal),
    );
    expect(screen.getByText('1 entry shown · 30 per page')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '22/11/2026' })).toBeInTheDocument();
    expect(screen.getByText('22/11/2026, 12:05 am')).toBeInTheDocument();
    const startCalendar = screen.getByLabelText('From').parentElement?.querySelector('input[type="date"]');
    const endCalendar = screen.getByLabelText('To').parentElement?.querySelector('input[type="date"]');
    expect(startCalendar).toHaveAttribute('min', '2026-08-21');
    expect(endCalendar).toHaveAttribute('max', '2026-11-22');
    expect(
      screen.queryByRole('button', { name: /edit|add activity|save activity/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Activity details')).not.toBeInTheDocument();
  });

  it('immediately applies each date and sort filter, updates the rows, then resets', async () => {
    vi.mocked(fetchDoctorActivity).mockImplementation(async (_clinicId, query) => {
      const activeQuery = query ?? {};
      const summary =
        activeQuery.order === 'asc'
          ? 'Oldest matching activity.'
          : activeQuery.from && activeQuery.to
            ? 'Activity on the selected day.'
            : activeQuery.from
              ? 'Activity since the selected date.'
              : 'Marked an appointment as visited.';
      return page({
        entries: [
          {
            id: `log-${activeQuery.from ?? 'latest'}-${activeQuery.to ?? 'open'}-${activeQuery.order ?? 'desc'}`,
            action: 'appointment.visited',
            summary,
            source: 'automatic',
            occurredAt: '2026-11-21T18:35:00.000Z',
          },
        ],
      });
    });
    render(<DoctorActivityLog />);
    await screen.findByText('Marked an appointment as visited.');
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-20' } });
    expect(await screen.findByText('Activity since the selected date.')).toBeInTheDocument();
    expect(screen.queryByText('Marked an appointment as visited.')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(fetchDoctorActivity).toHaveBeenLastCalledWith(
        'clinic-1',
        { from: '2026-11-20', order: 'desc' },
        expect.any(AbortSignal),
      ),
    );
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-20' } });
    expect(await screen.findByText('Activity on the selected day.')).toBeInTheDocument();
    expect(screen.queryByText('Activity since the selected date.')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'asc' } });
    expect(await screen.findByText('Oldest matching activity.')).toBeInTheDocument();
    expect(screen.queryByText('Activity on the selected day.')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(fetchDoctorActivity).toHaveBeenLastCalledWith(
        'clinic-1',
        { from: '2026-11-20', to: '2026-11-20', order: 'asc' },
        expect.any(AbortSignal),
      ),
    );
    expect(screen.getByRole('heading', { name: 'Filtered activity' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(await screen.findByText('Marked an appointment as visited.')).toBeInTheDocument();
    await waitFor(() =>
      expect(fetchDoctorActivity).toHaveBeenLastCalledWith(
        'clinic-1',
        { order: 'desc' },
        expect.any(AbortSignal),
      ),
    );
    expect(await screen.findByRole('heading', { name: 'Latest activity' })).toBeInTheDocument();
    expect(screen.getByLabelText('From')).toHaveValue('');
  });

  it('rejects expired dates and a reversed range before requesting more data', async () => {
    render(<DoctorActivityLog />);
    await screen.findByText('Marked an appointment as visited.');
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-08-20' } });
    expect(screen.getByRole('alert')).toHaveTextContent('within the last three months');
    expect(screen.getByLabelText('From')).toHaveValue('20/08/2026');
    expect(fetchDoctorActivity).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-21' } });
    await waitFor(() => expect(fetchDoctorActivity).toHaveBeenCalledTimes(2));
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-20' } });
    expect(screen.getByRole('alert')).toHaveTextContent('From date must be on or before To date.');
    expect(screen.getByLabelText('To')).toHaveValue('20/11/2026');
    expect(fetchDoctorActivity).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByLabelText('From')).toHaveValue('');
    expect(screen.getByLabelText('To')).toHaveValue('');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(fetchDoctorActivity).toHaveBeenLastCalledWith(
        'clinic-1',
        { order: 'desc' },
        expect.any(AbortSignal),
      ),
    );
  });

  it('aborts a stale filter request and keeps the newest selection visible', async () => {
    let resolveStale!: (value: DoctorActivityPage) => void;
    vi.mocked(fetchDoctorActivity)
      .mockResolvedValueOnce(page())
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveStale = resolve;
        }),
      )
      .mockResolvedValueOnce(
        page({
          entries: [
            {
              id: 'newest-filter-result',
              action: 'schedule.updated',
              summary: 'Newest filter result.',
              source: 'automatic',
              occurredAt: '2026-11-21T08:00:00.000Z',
            },
          ],
        }),
      );
    render(<DoctorActivityLog />);
    await screen.findByText('Marked an appointment as visited.');

    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-20' } });
    await waitFor(() => expect(fetchDoctorActivity).toHaveBeenCalledTimes(2));
    const staleSignal = vi.mocked(fetchDoctorActivity).mock.calls[1]![2]!;
    fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'asc' } });

    expect(await screen.findByText('Newest filter result.')).toBeInTheDocument();
    expect(staleSignal.aborted).toBe(true);
    await act(async () =>
      resolveStale(
        page({
          entries: [
            {
              id: 'stale-filter-result',
              action: 'schedule.updated',
              summary: 'Stale filter result.',
              source: 'automatic',
              occurredAt: '2026-11-20T08:00:00.000Z',
            },
          ],
        }),
      ),
    );
    expect(screen.queryByText('Stale filter result.')).not.toBeInTheDocument();
    expect(screen.getByText('Newest filter result.')).toBeInTheDocument();
  });

  it('loads another page without losing entries, and preserves them when loading more fails', async () => {
    vi.mocked(fetchDoctorActivity)
      .mockResolvedValueOnce(page({ nextCursor: 'next-1' }))
      .mockRejectedValueOnce(new Error('unavailable'))
      .mockResolvedValueOnce(
        page({
          entries: [
            {
              id: 'log-2',
              source: 'manual',
              action: 'manual',
              summary: 'Recorded follow-up activity.',
              occurredAt: '2026-11-21T08:00:00.000Z',
            },
          ],
        }),
      );
    render(<DoctorActivityLog />);
    await screen.findByText('Marked an appointment as visited.');
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load more activity.');
    expect(screen.getByText('Marked an appointment as visited.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry loading more' }));
    expect(await screen.findByText('Recorded follow-up activity.')).toBeInTheDocument();
    expect(screen.getByText('Manual activity')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /add activity|save activity/i }),
    ).not.toBeInTheDocument();
    expect(fetchDoctorActivity).toHaveBeenLastCalledWith(
      'clinic-1',
      { order: 'desc', cursor: 'next-1' },
      expect.any(AbortSignal),
    );
    expect(screen.getByText('2 entries shown · 30 per page')).toBeInTheDocument();
  });

  it('shows a load failure separately from an empty log and retries', async () => {
    vi.mocked(fetchDoctorActivity)
      .mockRejectedValueOnce(new Error('unavailable'))
      .mockResolvedValueOnce(page({ entries: [] }));
    render(<DoctorActivityLog />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load activity');
    expect(screen.queryByText('No activity recorded yet')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('No activity recorded yet')).toBeInTheDocument();
  });

  it('can reset a failed date filter without retrying the same invalid query', async () => {
    vi.mocked(fetchDoctorActivity)
      .mockResolvedValueOnce(page())
      .mockRejectedValueOnce(new Error('date window changed'))
      .mockResolvedValueOnce(page());
    render(<DoctorActivityLog />);
    await screen.findByText('Marked an appointment as visited.');
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-08-21' } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load activity');
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(await screen.findByText('Marked an appointment as visited.')).toBeInTheDocument();
    expect(fetchDoctorActivity).toHaveBeenLastCalledWith(
      'clinic-1',
      { order: 'desc' },
      expect.any(AbortSignal),
    );
  });

  it('does not fetch activity without an active doctor link', () => {
    auth.clinicRole.doctor_id = null;
    render(<DoctorActivityLog />);
    expect(screen.getByRole('alert')).toHaveTextContent('Doctor profile not linked');
    expect(fetchDoctorActivity).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /Add activity/ })).not.toBeInTheDocument();
  });

  it('aborts and ignores responses from a previous doctor account', async () => {
    let resolveFirst!: (value: DoctorActivityPage) => void;
    vi.mocked(fetchDoctorActivity)
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveFirst = resolve;
        }),
      )
      .mockResolvedValueOnce(page({ entries: [] }));
    const view = render(<DoctorActivityLog />);
    const signal = vi.mocked(fetchDoctorActivity).mock.calls[0]![2]!;
    auth.clinicRole = { ...auth.clinicRole, clinic_id: 'clinic-2', doctor_id: 'doctor-2' };
    auth.me = { user: { id: 'user-2' } };
    view.rerender(<DoctorActivityLog />);
    expect(signal.aborted).toBe(true);
    expect(await screen.findByText('No activity recorded yet')).toBeInTheDocument();
    await act(async () => resolveFirst(page()));
    expect(
      within(screen.getByRole('region', { name: 'Recorded activity' })).queryByText(
        'Marked an appointment as visited.',
      ),
    ).not.toBeInTheDocument();
  });
});
