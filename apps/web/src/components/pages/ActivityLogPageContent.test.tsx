import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { fetchClinicActivity, type ClinicActivityPage } from '@/lib/api/clinic-activity';
import { fetchDoctorActivity } from '@/lib/api/doctor-activity';
import { ActivityLogPageContent } from './ActivityLogPageContent';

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
vi.mock('@/lib/api/clinic-activity', () => ({
  fetchClinicActivity: vi.fn(),
}));
vi.mock('@/lib/api/doctor-activity', () => ({
  fetchDoctorActivity: vi.fn(),
}));

function page(overrides: Partial<ClinicActivityPage> = {}): ClinicActivityPage {
  return {
    entries: [
      {
        id: 'admin-entry',
        action: 'clinic.updated',
        summary: 'Updated clinic information.',
        source: 'automatic',
        occurredAt: '2026-11-22T09:00:00.000Z',
        actorRole: 'clinic_admin',
        actorName: 'Clinic Manager',
        doctorId: null,
      },
      {
        id: 'doctor-entry',
        action: 'schedule.updated',
        summary: 'Updated Wednesday working hours.',
        source: 'automatic',
        occurredAt: '2026-11-21T09:00:00.000Z',
        actorRole: 'doctor',
        actorName: 'Asha',
        doctorId: 'doctor-1',
      },
    ],
    doctors: [
      { id: 'doctor-1', name: 'Asha' },
      { id: 'doctor-inactive', name: 'Dr. Archived' },
    ],
    nextCursor: null,
    timezone: 'Asia/Kolkata',
    earliestDate: '2026-08-22',
    todayDate: '2026-11-22',
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  auth.clinicRole = { clinic_id: 'clinic-1', doctor_id: null, role: 'clinic_admin', active: true };
  auth.me = { user: { id: 'admin-1' } };
  vi.mocked(fetchClinicActivity).mockResolvedValue(page());
});

afterEach(cleanup);

describe('clinic admin Activity Log', () => {
  it('shows clinic admins and doctors together with actor names and retained doctor options', async () => {
    render(<ActivityLogPageContent />);
    expect(await screen.findByText('Updated clinic information.')).toBeInTheDocument();
    expect(screen.getByText('22 Nov 2026, 2:30 pm')).toHaveAttribute(
      'datetime',
      '2026-11-22T09:00:00.000Z',
    );
    expect(screen.getByText('Updated Wednesday working hours.')).toBeInTheDocument();
    expect(screen.getByText('Clinic Manager')).toBeInTheDocument();
    expect(
      screen.getByText('Updated Wednesday working hours.').closest('article'),
    ).toHaveTextContent('Dr. Asha');
    expect(screen.queryByText('Dr. Clinic Manager')).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Dr. Asha' })).toBeInTheDocument();
    expect(screen.getByText('· Doctor')).toBeInTheDocument();
    expect(screen.getByText('· Clinic admin')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Dr. Archived' })).toBeInTheDocument();
    expect(fetchClinicActivity).toHaveBeenCalledWith(
      'clinic-1',
      { order: 'desc' },
      expect.any(AbortSignal),
    );
    expect(fetchDoctorActivity).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('button', { name: /edit|delete|remove|add activity|save activity/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Activity details')).not.toBeInTheDocument();
  });

  it('immediately applies actor, date and sort filters and renders only the matching activity', async () => {
    const allActivity = page();
    const adminEntry = allActivity.entries[0]!;
    const doctorEntry = allActivity.entries[1]!;
    vi.mocked(fetchClinicActivity).mockImplementation(async (_clinicId, query) => {
      const activeQuery = query ?? {};
      if (activeQuery.actor_role === 'clinic_admin') return page({ entries: [adminEntry] });
      if (activeQuery.doctor_id) return page({ entries: [doctorEntry] });
      return allActivity;
    });
    render(<ActivityLogPageContent />);
    await screen.findByText('Updated clinic information.');
    fireEvent.change(screen.getByLabelText('Activity by'), {
      target: { value: 'doctor-inactive' },
    });
    await waitFor(() =>
      expect(fetchClinicActivity).toHaveBeenLastCalledWith(
        'clinic-1',
        { doctor_id: 'doctor-inactive', order: 'desc' },
        expect.any(AbortSignal),
      ),
    );
    expect(await screen.findByText('Updated Wednesday working hours.')).toBeInTheDocument();
    expect(screen.queryByText('Updated clinic information.')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-21' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-21' } });
    fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'asc' } });
    await waitFor(() =>
      expect(fetchClinicActivity).toHaveBeenLastCalledWith(
        'clinic-1',
        {
          doctor_id: 'doctor-inactive',
          from: '2026-11-21',
          to: '2026-11-21',
          order: 'asc',
        },
        expect.any(AbortSignal),
      ),
    );
    fireEvent.change(screen.getByLabelText('Activity by'), { target: { value: 'clinic_admin' } });
    expect(await screen.findByText('Updated clinic information.')).toBeInTheDocument();
    expect(screen.queryByText('Updated Wednesday working hours.')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(fetchClinicActivity).toHaveBeenLastCalledWith(
        'clinic-1',
        {
          actor_role: 'clinic_admin',
          from: '2026-11-21',
          to: '2026-11-21',
          order: 'asc',
        },
        expect.any(AbortSignal),
      ),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(await screen.findByText('Updated Wednesday working hours.')).toBeInTheDocument();
    await waitFor(() =>
      expect(fetchClinicActivity).toHaveBeenLastCalledWith(
        'clinic-1',
        { order: 'desc' },
        expect.any(AbortSignal),
      ),
    );
  });

  it('preserves invalid dates and pauses requests until the whole range is valid', async () => {
    const latest = page({ todayDate: '2026-12-25', nextCursor: 'next-page' });
    let resolveFromOnly!: (value: ClinicActivityPage) => void;
    const fetchActivity = vi.mocked(fetchClinicActivity);
    fetchActivity
      .mockResolvedValue(latest)
      .mockResolvedValueOnce(latest)
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveFromOnly = resolve;
        }),
      );
    render(<ActivityLogPageContent />);
    await screen.findByText('Updated clinic information.');

    const from = screen.getByLabelText('From');
    const to = screen.getByLabelText('To');
    fireEvent.change(from, { target: { value: '2026-12-25' } });
    expect(fetchActivity).toHaveBeenCalledTimes(2);
    const fromOnlySignal = fetchActivity.mock.calls[1]![2]!;

    fireEvent.change(to, { target: { value: '2026-12-24' } });
    expect(screen.getByRole('alert')).toHaveTextContent('From date must be on or before To date.');
    expect(from).toHaveValue('2026-12-25');
    expect(to).toHaveValue('2026-12-24');
    expect(fromOnlySignal.aborted).toBe(true);
    expect(screen.getByRole('button', { name: 'Load more' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'asc' } });
    fireEvent.change(screen.getByLabelText('Activity by'), { target: { value: 'clinic_admin' } });
    expect(fetchActivity).toHaveBeenCalledTimes(2);
    await act(async () => resolveFromOnly({ ...latest, entries: [] }));
    expect(screen.getByText('Updated clinic information.')).toBeInTheDocument();

    fireEvent.change(from, { target: { value: '2026-12-26' } });
    expect(screen.getByRole('alert')).toHaveTextContent('cannot be in the future');
    expect(from).toHaveValue('2026-12-26');
    expect(to).toHaveValue('2026-12-24');
    expect(fetchActivity).toHaveBeenCalledTimes(2);

    fireEvent.change(from, { target: { value: '2026-12-24' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(fetchActivity).toHaveBeenLastCalledWith(
        'clinic-1',
        { from: '2026-12-24', to: '2026-12-24', order: 'asc', actor_role: 'clinic_admin' },
        expect.any(AbortSignal),
      ),
    );
    expect(fetchActivity).toHaveBeenCalledTimes(3);
  });

  it('blocks doctor credentials from reading the combined clinic log', () => {
    auth.clinicRole = { ...auth.clinicRole, role: 'doctor', doctor_id: 'doctor-1' };
    render(<ActivityLogPageContent />);
    expect(screen.getByRole('alert')).toHaveTextContent('Clinic admin access required');
    expect(fetchClinicActivity).not.toHaveBeenCalled();
    expect(fetchDoctorActivity).not.toHaveBeenCalled();
  });

  it('keeps historical manual entries visible without allowing new entries', async () => {
    vi.mocked(fetchClinicActivity).mockResolvedValueOnce(
      page({
        entries: [
          {
            ...page().entries[0]!,
            source: 'manual',
            action: 'manual',
            summary: 'Previously recorded activity.',
          },
        ],
      }),
    );
    render(<ActivityLogPageContent />);
    expect(await screen.findByText('Previously recorded activity.')).toBeInTheDocument();
    expect(screen.getByText('Manual activity')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /add activity|save activity/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Activity details')).not.toBeInTheDocument();
  });

  it('ignores a previous clinic response after the active admin membership changes', async () => {
    let resolveFirst!: (value: ClinicActivityPage) => void;
    vi.mocked(fetchClinicActivity)
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveFirst = resolve;
        }),
      )
      .mockResolvedValueOnce(page({ entries: [], doctors: [] }));
    const view = render(<ActivityLogPageContent />);
    const signal = vi.mocked(fetchClinicActivity).mock.calls[0]![2]!;
    auth.clinicRole = { ...auth.clinicRole, clinic_id: 'clinic-2' };
    view.rerender(<ActivityLogPageContent />);
    expect(signal.aborted).toBe(true);
    expect(await screen.findByText('No activity recorded yet')).toBeInTheDocument();
    await act(async () => resolveFirst(page()));
    expect(screen.queryByText('Updated clinic information.')).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Dr. Asha' })).not.toBeInTheDocument();
  });
});
