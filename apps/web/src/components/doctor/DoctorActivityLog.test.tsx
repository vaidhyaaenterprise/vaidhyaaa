import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  addDoctorActivity,
  fetchDoctorActivity,
  type DoctorActivityPage,
} from '@/lib/api/doctor-activity';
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
  addDoctorActivity: vi.fn(),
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
  vi.mocked(addDoctorActivity).mockResolvedValue({
    id: 'manual-1',
    action: 'manual',
    source: 'manual',
    summary: 'Discussed follow-up arrangements.',
    occurredAt: '2026-11-22T08:00:00.000Z',
  });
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
    expect(screen.getByRole('heading', { name: '22 Nov 2026' })).toBeInTheDocument();
    expect(screen.getByText('22 Nov 2026, 12:05 am')).toBeInTheDocument();
    expect(screen.getByLabelText('From')).toHaveAttribute('min', '2026-08-21');
    expect(screen.getByLabelText('To')).toHaveAttribute('max', '2026-11-22');
    expect(screen.queryByRole('button', { name: /edit/i })).not.toBeInTheDocument();
  });

  it('sends inclusive same-day filters and selected sort, then resets to the latest page', async () => {
    render(<DoctorActivityLog />);
    await screen.findByText('Marked an appointment as visited.');
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-20' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-20' } });
    fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'asc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    await waitFor(() =>
      expect(fetchDoctorActivity).toHaveBeenLastCalledWith(
        'clinic-1',
        { from: '2026-11-20', to: '2026-11-20', order: 'asc' },
        expect.any(AbortSignal),
      ),
    );
    expect(await screen.findByRole('heading', { name: 'Filtered activity' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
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
    const form = screen.getByRole('button', { name: 'Apply filters' }).closest('form')!;
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-08-20' } });
    fireEvent.submit(form);
    expect(screen.getByRole('alert')).toHaveTextContent('within the last three months');
    expect(fetchDoctorActivity).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-21' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-20' } });
    fireEvent.submit(form);
    expect(screen.getByRole('alert')).toHaveTextContent('From date must be on or before To date.');
    expect(fetchDoctorActivity).toHaveBeenCalledTimes(1);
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
    expect(fetchDoctorActivity).toHaveBeenLastCalledWith(
      'clinic-1',
      { order: 'desc', cursor: 'next-1' },
      expect.any(AbortSignal),
    );
    expect(screen.getByText('2 entries shown · 30 per page')).toBeInTheDocument();
  });

  it('adds a trimmed manual entry once and refreshes the latest activity', async () => {
    let completeSave!: Awaited<ReturnType<typeof addDoctorActivity>>;
    let resolveSave!: (entry: typeof completeSave) => void;
    vi.mocked(addDoctorActivity).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveSave = resolve;
      }),
    );
    render(<DoctorActivityLog />);
    await screen.findByText('Marked an appointment as visited.');
    fireEvent.click(screen.getByRole('button', { name: /Add activity/ }));
    const details = screen.getByLabelText('Activity details');
    expect(details).toHaveAttribute('maxlength', '1000');
    fireEvent.change(details, { target: { value: '  Discussed follow-up arrangements.  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save activity' }));
    expect(addDoctorActivity).toHaveBeenCalledWith('clinic-1', 'Discussed follow-up arrangements.');
    expect(screen.getByRole('button', { name: 'Adding…' })).toBeDisabled();
    fireEvent.submit(details.closest('form')!);
    expect(addDoctorActivity).toHaveBeenCalledTimes(1);
    await act(async () =>
      resolveSave({
        id: 'manual-1',
        action: 'manual',
        source: 'manual',
        summary: 'Discussed follow-up arrangements.',
        occurredAt: '2026-11-22T08:00:00.000Z',
      }),
    );
    expect(await screen.findByText('Activity added.')).toBeInTheDocument();
    await waitFor(() => expect(fetchDoctorActivity).toHaveBeenCalledTimes(2));
    expect(screen.queryByLabelText('Activity details')).not.toBeInTheDocument();
  });

  it('keeps manual text after a failed save so the doctor can retry', async () => {
    vi.mocked(addDoctorActivity).mockRejectedValueOnce(new Error('unavailable'));
    render(<DoctorActivityLog />);
    await screen.findByText('Marked an appointment as visited.');
    fireEvent.click(screen.getByRole('button', { name: /Add activity/ }));
    fireEvent.change(screen.getByLabelText('Activity details'), {
      target: { value: 'My activity' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save activity' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not add the activity.');
    expect(screen.getByLabelText('Activity details')).toHaveValue('My activity');
    expect(fetchDoctorActivity).toHaveBeenCalledTimes(1);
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
    fireEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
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
