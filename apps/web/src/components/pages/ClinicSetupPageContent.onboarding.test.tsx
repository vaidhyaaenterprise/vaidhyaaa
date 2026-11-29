import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClinicSetupPageContent } from './ClinicSetupPageContent';

const { state, refresh } = vi.hoisted(() => ({
  refresh: vi.fn(),
  state: {
    role: 'admin',
    clinicId: 'clinic-1',
    status: 'ready',
    data: null as unknown,
    error: null as string | null,
  },
}));
vi.mock('@/components/auth/AuthProvider', () => ({
  useAuth: () => ({ effectiveRole: state.role }),
}));
vi.mock('@/hooks/useActiveClinicId', () => ({ useActiveClinicId: () => state.clinicId }));
vi.mock('@/hooks/useClinicSetupStatus', () => ({
  useClinicSetupStatus: () => ({
    status: state.status,
    data: state.data,
    error: state.error,
    refresh,
  }),
}));
vi.mock('@/components/pages/clinic-setup/DoctorManagement', () => ({
  DoctorManagement: ({ addDoctorRequest = 0 }: { addDoctorRequest?: number }) => (
    <div>
      <h3>Doctor editor</h3>
      <span data-testid="add-doctor-request">{addDoctorRequest}</span>
      <input aria-label="Unsaved doctor name" />
      <button>Edit doctors</button>
    </div>
  ),
}));
vi.mock('@/components/pages/clinic-setup/ClinicHours', () => ({
  ClinicHours: () => (
    <div>
      <h3>Clinic hours editor</h3>
      <button>Edit clinic hours</button>
    </div>
  ),
}));
vi.mock('@/components/pages/clinic-setup/DoctorSchedule', () => ({
  DoctorSchedule: () => (
    <div>
      <h3>Schedule editor</h3>
      <button>Edit schedules</button>
    </div>
  ),
}));
vi.mock('@/components/pages/clinic-setup/BookingRules', () => ({
  BookingRules: () => (
    <div>
      <h3>Booking rules editor</h3>
      <button>Edit booking rules</button>
    </div>
  ),
}));
vi.mock('@/components/pages/clinic-setup/HolidaySetup', () => ({
  HolidaySetup: () => <h3>Holiday editor</h3>,
}));
vi.mock('@/components/pages/clinic-setup/UserManagement', () => ({
  UserManagement: () => <h3>Portal logins editor</h3>,
}));

function progress(completed: string[] = [], guidanceComplete = completed.length === 4) {
  return {
    complete: completed.length === 4,
    guidanceComplete,
    completedCount: completed.length,
    steps: [
      {
        id: 'doctors',
        title: 'Add a doctor',
        description: 'Configure your doctors.',
        href: '/clinic-setup?section=doctors',
      },
      {
        id: 'hours',
        title: 'Set clinic hours',
        description: 'Configure your clinic hours.',
        href: '/clinic-setup?section=hours',
      },
      {
        id: 'schedules',
        title: 'Set doctor schedules',
        description: 'Configure working hours.',
        href: '/clinic-setup?section=schedules',
      },
      {
        id: 'booking',
        title: 'Review booking rules',
        description: 'Review slot settings.',
        href: '/clinic-setup?section=booking',
      },
    ].map((step) => ({ ...step, complete: completed.includes(step.id) })),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  state.role = 'admin';
  state.clinicId = 'clinic-1';
  state.status = 'ready';
  state.data = progress();
  state.error = null;
  window.history.replaceState({}, '', '/clinic-setup');
});
afterEach(cleanup);

describe('Clinic setup first-use guidance', () => {
  it('opens one useful first step and keeps optional settings collapsed for an empty clinic', () => {
    render(<ClinicSetupPageContent />);
    expect(
      screen.getByRole('heading', { name: 'Add your doctors and services' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit doctors' })).toBeInTheDocument();
    expect(
      screen.getByText('Complete these setup steps to start accepting appointments.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Clinic hours editor' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Holiday editor' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Portal logins editor' })).not.toBeInTheDocument();
    expect(screen.getByText('Step 1 of 4')).toBeInTheDocument();
  });

  it('uses the continue action to request one new doctor draft', () => {
    render(<ClinicSetupPageContent />);

    fireEvent.click(screen.getByRole('button', { name: 'Continue: Add a doctor' }));

    expect(screen.getByTestId('add-doctor-request')).toHaveTextContent('1');
    expect(window.location.search).toBe('?section=doctors');

    fireEvent.click(screen.getByRole('button', { name: 'Set clinic hours' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add a doctor' }));
    expect(screen.getByTestId('add-doctor-request')).toHaveTextContent('0');
  });

  it('consumes an external add-doctor intent without changing ordinary doctor links', () => {
    window.history.replaceState({}, '', '/clinic-setup?section=doctors&action=add-doctor');
    const { unmount } = render(
      <StrictMode>
        <ClinicSetupPageContent />
      </StrictMode>,
    );

    expect(screen.getByTestId('add-doctor-request')).toHaveTextContent('1');
    expect(window.location.search).toBe('?section=doctors');

    unmount();
    window.history.replaceState({}, '', '/clinic-setup?section=doctors');
    render(<ClinicSetupPageContent />);
    expect(screen.getByTestId('add-doctor-request')).toHaveTextContent('0');
  });

  it('uses the checklist action to open the existing clinic-hours editor and records the deep link', () => {
    render(<ClinicSetupPageContent />);
    fireEvent.click(screen.getByRole('button', { name: /set clinic hours/i }));
    expect(screen.getByRole('button', { name: 'Edit clinic hours' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Doctor editor' })).not.toBeInTheDocument();
    expect(window.location.search).toBe('?section=hours');
    expect(screen.getByText('Step 2 of 4')).toBeInTheDocument();
  });

  it('offers the prerequisite editor when a later step needs a doctor first', () => {
    render(<ClinicSetupPageContent />);
    fireEvent.click(screen.getByRole('button', { name: 'Set doctor schedules' }));
    expect(
      screen.getByText('Add a doctor and service before continuing with this step.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Add doctors and services first' }));
    expect(screen.getByRole('button', { name: 'Edit doctors' })).toBeInTheDocument();
  });

  it('honors an explicit section deep link when mounting', async () => {
    state.data = progress(['doctors', 'hours']);
    window.history.replaceState({}, '', '/clinic-setup?section=schedules');
    render(<ClinicSetupPageContent />);
    expect(await screen.findByRole('button', { name: 'Edit schedules' })).toBeInTheDocument();
    expect(screen.getByText('Step 3 of 4')).toBeInTheDocument();
  });

  it('starts at the next incomplete step and retains the same editor while progress refreshes', () => {
    state.data = progress(['doctors']);
    const { rerender } = render(<ClinicSetupPageContent />);
    expect(screen.getByRole('button', { name: 'Edit clinic hours' })).toBeInTheDocument();
    state.status = 'loading';
    rerender(<ClinicSetupPageContent />);
    expect(screen.getByRole('button', { name: 'Edit clinic hours' })).toBeInTheDocument();
    expect(screen.queryByText('Checking clinic setup')).not.toBeInTheDocument();
  });

  it('keeps unsaved input during a same-clinic readiness refresh and failure', () => {
    const { rerender } = render(<ClinicSetupPageContent />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Unsaved doctor name' }), {
      target: { value: 'Draft doctor' },
    });
    state.status = 'loading';
    rerender(<ClinicSetupPageContent />);
    expect(screen.getByRole('textbox', { name: 'Unsaved doctor name' })).toHaveValue(
      'Draft doctor',
    );
    state.status = 'error';
    state.error = 'Setup status unavailable';
    rerender(<ClinicSetupPageContent />);
    expect(screen.getByRole('textbox', { name: 'Unsaved doctor name' })).toHaveValue(
      'Draft doctor',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('reveals the existing holiday and user-management forms on request', async () => {
    render(<ClinicSetupPageContent />);
    fireEvent.click(screen.getByText('Review all settings'));
    expect(await screen.findByRole('heading', { name: 'Holiday editor' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Portal logins editor' })).toBeInTheDocument();
  });

  it('retains the complete settings grid and stable section targets for configured clinics', () => {
    state.data = progress(['doctors', 'hours', 'schedules', 'booking']);
    render(<ClinicSetupPageContent />);
    for (const name of [
      'Doctor editor',
      'Clinic hours editor',
      'Schedule editor',
      'Booking rules editor',
      'Holiday editor',
      'Portal logins editor',
    ])
      expect(screen.getByRole('heading', { name })).toBeInTheDocument();
    for (const id of ['doctors', 'hours', 'schedules', 'booking'])
      expect(document.getElementById(`clinic-setup-${id}`)).not.toBeNull();
    expect(screen.queryByText('Step 1 of 4')).not.toBeInTheDocument();
  });

  it('does not restart first-use guidance after a completed clinic later has no doctors', () => {
    state.data = progress(['doctors', 'hours', 'schedules', 'booking']);
    const { rerender } = render(<ClinicSetupPageContent />);

    state.data = progress([], true);
    rerender(<ClinicSetupPageContent />);

    expect(screen.queryByLabelText('Clinic getting started')).not.toBeInTheDocument();
    expect(screen.queryByText('Step 1 of 4')).not.toBeInTheDocument();
    for (const name of [
      'Doctor editor',
      'Clinic hours editor',
      'Schedule editor',
      'Booking rules editor',
      'Holiday editor',
      'Portal logins editor',
    ]) {
      expect(screen.getByRole('heading', { name })).toBeInTheDocument();
    }
  });

  it('shows a loading state until readiness is known instead of treating a failed load as an empty clinic', () => {
    state.status = 'loading';
    state.data = null;
    const { rerender } = render(<ClinicSetupPageContent />);
    expect(screen.getByText('Checking clinic setup')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Doctor editor' })).not.toBeInTheDocument();
    state.status = 'error';
    state.error = 'Network unavailable';
    rerender(<ClinicSetupPageContent />);
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Doctor editor' })).toBeInTheDocument();
    expect(screen.queryByText('Step 1 of 4')).not.toBeInTheDocument();
  });

  it('preserves the doctor-role view without displaying administrator onboarding', () => {
    state.role = 'doctor';
    render(<ClinicSetupPageContent />);
    expect(screen.getByRole('heading', { name: 'Schedule editor' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Booking rules editor' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Doctor editor' })).not.toBeInTheDocument();
    expect(screen.queryByText('Step 1 of 4')).not.toBeInTheDocument();
  });

  it('follows browser navigation to a different section', async () => {
    render(<ClinicSetupPageContent />);
    act(() => {
      window.history.pushState({}, '', '/clinic-setup?section=hours');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Edit clinic hours' })).toBeInTheDocument(),
    );
  });
});
