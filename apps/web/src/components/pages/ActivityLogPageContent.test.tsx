import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  addClinicActivity,
  fetchClinicActivity,
  type ClinicActivityPage,
} from '@/lib/api/clinic-activity';
import { addDoctorActivity, fetchDoctorActivity } from '@/lib/api/doctor-activity';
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
  addClinicActivity: vi.fn(),
}));
vi.mock('@/lib/api/doctor-activity', () => ({
  fetchDoctorActivity: vi.fn(),
  addDoctorActivity: vi.fn(),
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
        actorName: 'Dr. Asha',
        doctorId: 'doctor-1',
      },
    ],
    doctors: [
      { id: 'doctor-1', name: 'Dr. Asha' },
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
  vi.mocked(addClinicActivity).mockResolvedValue({
    id: 'manual',
    action: 'manual',
    summary: 'Recorded follow-up.',
    source: 'manual',
    occurredAt: '2026-11-22T10:00:00Z',
    actorRole: 'clinic_admin',
    actorName: 'Clinic Manager',
    doctorId: null,
  });
});

afterEach(cleanup);

describe('clinic admin Activity Log', () => {
  it('shows clinic admins and doctors together with actor names and retained doctor options', async () => {
    render(<ActivityLogPageContent />);
    expect(await screen.findByText('Updated clinic information.')).toBeInTheDocument();
    expect(screen.getByText('Updated Wednesday working hours.')).toBeInTheDocument();
    expect(screen.getByText('Clinic Manager')).toBeInTheDocument();
    expect(screen.getByText('· Doctor')).toBeInTheDocument();
    expect(screen.getByText('· Clinic admin')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Dr. Archived' })).toBeInTheDocument();
    expect(fetchClinicActivity).toHaveBeenCalledWith(
      'clinic-1',
      { order: 'desc' },
      expect.any(AbortSignal),
    );
    expect(fetchDoctorActivity).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /edit|delete|remove/i })).not.toBeInTheDocument();
  });

  it('combines a doctor filter with same-day dates and swaps cleanly to clinic-admin-only activity', async () => {
    render(<ActivityLogPageContent />);
    await screen.findByText('Updated clinic information.');
    fireEvent.change(screen.getByLabelText('Activity by'), {
      target: { value: 'doctor-inactive' },
    });
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-11-21' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-11-21' } });
    fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'asc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    await screen.findByText('Updated clinic information.');
    expect(fetchClinicActivity).toHaveBeenLastCalledWith(
      'clinic-1',
      { doctor_id: 'doctor-inactive', from: '2026-11-21', to: '2026-11-21', order: 'asc' },
      expect.any(AbortSignal),
    );
    fireEvent.change(screen.getByLabelText('Activity by'), { target: { value: 'clinic_admin' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    await screen.findByText('Updated clinic information.');
    expect(fetchClinicActivity).toHaveBeenLastCalledWith(
      'clinic-1',
      { actor_role: 'clinic_admin', from: '2026-11-21', to: '2026-11-21', order: 'asc' },
      expect.any(AbortSignal),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    await screen.findByText('Updated clinic information.');
    expect(fetchClinicActivity).toHaveBeenLastCalledWith(
      'clinic-1',
      { order: 'desc' },
      expect.any(AbortSignal),
    );
  });

  it('adds manual activity through the clinic admin endpoint without choosing an actor', async () => {
    render(<ActivityLogPageContent />);
    await screen.findByText('Updated clinic information.');
    fireEvent.click(screen.getByRole('button', { name: '+ Add activity' }));
    fireEvent.change(screen.getByLabelText('Activity details'), {
      target: { value: '  Recorded follow-up.  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save activity' }));
    expect(await screen.findByText('Activity added.')).toBeInTheDocument();
    expect(addClinicActivity).toHaveBeenCalledWith('clinic-1', 'Recorded follow-up.');
    expect(addDoctorActivity).not.toHaveBeenCalled();
    await waitFor(() => expect(fetchClinicActivity).toHaveBeenCalledTimes(2));
  });

  it('blocks doctor credentials from reading the combined clinic log', () => {
    auth.clinicRole = { ...auth.clinicRole, role: 'doctor', doctor_id: 'doctor-1' };
    render(<ActivityLogPageContent />);
    expect(screen.getByRole('alert')).toHaveTextContent('Clinic admin access required');
    expect(fetchClinicActivity).not.toHaveBeenCalled();
    expect(fetchDoctorActivity).not.toHaveBeenCalled();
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
