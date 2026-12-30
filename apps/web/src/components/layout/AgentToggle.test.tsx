import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentToggle } from './AgentToggle';
import type { ClinicSettingsResponse } from '@/lib/api/clinic-settings';
import { formatAgentActivationError } from '@/lib/agent-activation';

const FIRST = '00000000-0000-0000-0000-000000000001';
const SECOND = '00000000-0000-0000-0000-000000000002';
const state = vi.hoisted(() => ({
  clinicId: '00000000-0000-0000-0000-000000000001' as string | null,
  role: 'admin' as 'admin' | 'doctor',
  fetch: vi.fn(),
  patch: vi.fn(),
  requestNumber: vi.fn(),
  subscribe: vi.fn(),
}));
const listeners = new Set<(clinicId: string, settings: ClinicSettingsResponse) => void>();

vi.mock('@/components/auth/AuthProvider', () => ({
  useAuth: () => ({ effectiveRole: state.role }),
}));
vi.mock('@/hooks/useActiveClinicId', () => ({ useActiveClinicId: () => state.clinicId }));
vi.mock('@/lib/api/clinic-settings', () => ({
  fetchClinicSettings: state.fetch,
  patchClinicSettings: state.patch,
  requestClinicAgentNumber: state.requestNumber,
  subscribeClinicSettings: state.subscribe,
}));
vi.mock('@/lib/agent-activation', () => ({
  formatAgentActivationError: vi.fn((error: unknown) =>
    error instanceof Error ? error.message : 'Voice agent change failed.',
  ),
}));

function settings(enabled: boolean, clinicId = FIRST): ClinicSettingsResponse {
  return {
    clinic_id: clinicId,
    agent_enabled: enabled,
    agent_phone_number: '+918064264948',
    agent_number_required: false,
    answering_mode: 'off',
    fallback_phone: '9876543210',
    overflow_after_rings: null,
    booking_mode: 'pending_confirmation',
    max_concurrent_calls: 1,
    recording_retention_days: 10,
    transcript_retention_days: 30,
    notify_staff_on_pending_appointment: true,
    pending_appointment_notification_channel: null,
    allow_doctor_service_edit: false,
    allow_patient_auto_cancel: false,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (cause: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.clearAllMocks();
  state.clinicId = FIRST;
  state.role = 'admin';
  state.fetch.mockReset().mockResolvedValue(settings(false));
  state.patch.mockReset().mockResolvedValue(settings(true));
  state.requestNumber.mockReset();
  state.subscribe.mockReset().mockImplementation((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  });
});
afterEach(() => {
  cleanup();
  listeners.clear();
});

describe('AgentToggle', () => {
  it('enables the voice agent from Home and waits for acknowledgement', async () => {
    const change = deferred<ClinicSettingsResponse>();
    state.patch.mockReturnValue(change.promise);
    render(<AgentToggle setupStatus="complete" />);
    await screen.findByText('Inactive');
    const toggle = screen.getByRole('switch', { name: 'AI Voice Agent' });
    expect(toggle).not.toBeChecked();
    expect(toggle).toBeEnabled();
    expect(state.fetch).toHaveBeenCalledWith(FIRST, expect.any(AbortSignal));
    act(() => {
      fireEvent.click(toggle);
      fireEvent.click(toggle);
    });
    expect(state.patch).toHaveBeenCalledOnce();
    expect(state.patch).toHaveBeenCalledWith(FIRST, { agent_enabled: true });
    expect(toggle).toBeDisabled();
    expect(toggle).not.toBeChecked();
    expect(screen.getByText('Enabling…')).toBeInTheDocument();
    await act(async () => change.resolve(settings(true)));
    expect(toggle).toBeChecked();
    expect(toggle).toBeEnabled();
  });

  it('keeps enable disabled until the four-step clinic setup is complete', async () => {
    const view = render(<AgentToggle setupStatus="incomplete" />);
    await screen.findByText('Inactive');
    const toggle = screen.getByRole('switch', { name: 'AI Voice Agent' });
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveAccessibleDescription(
      'Complete the setup steps below to enable the voice agent.',
    );
    fireEvent.click(toggle);
    expect(state.patch).not.toHaveBeenCalled();

    view.rerender(<AgentToggle setupStatus="complete" />);
    expect(toggle).toBeEnabled();
    expect(
      screen.queryByText('Complete the setup steps below to enable the voice agent.'),
    ).not.toBeInTheDocument();
  });

  it('shows an unknown loading status instead of a false Inactive state', async () => {
    const read = deferred<ClinicSettingsResponse>();
    state.fetch.mockReturnValue(read.promise);
    render(<AgentToggle setupStatus="complete" />);
    expect(screen.getByText('Loading…')).toBeInTheDocument();
    expect(screen.queryByText('Inactive')).not.toBeInTheDocument();
    expect(screen.getByRole('switch')).toBeDisabled();
    await act(async () => read.resolve(settings(true)));
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
  });

  it('pauses and resumes the agent using the same switch', async () => {
    state.fetch.mockResolvedValue(settings(true));
    const change = deferred<ClinicSettingsResponse>();
    state.patch.mockReturnValue(change.promise);
    render(<AgentToggle setupStatus="complete" />);
    await screen.findByText('Active');
    const toggle = screen.getByRole('switch');
    act(() => {
      fireEvent.click(toggle);
      fireEvent.click(toggle);
    });
    expect(state.patch).toHaveBeenCalledOnce();
    expect(state.patch).toHaveBeenCalledWith(FIRST, { agent_enabled: false });
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('Pausing…')).toBeInTheDocument();
    await act(async () => change.resolve(settings(false)));
    expect(screen.getByText('Inactive')).toBeInTheDocument();
    expect(toggle).not.toBeChecked();
    expect(toggle).toBeEnabled();

    state.patch.mockResolvedValue(settings(true));
    fireEvent.click(toggle);
    expect(state.patch).toHaveBeenCalledTimes(2);
    expect(state.patch).toHaveBeenLastCalledWith(FIRST, { agent_enabled: true });
    await screen.findByText('Active');
    expect(toggle).toBeChecked();
  });

  it('requests a number from the Home card and waits for acknowledgement', async () => {
    const unassigned = {
      ...settings(false),
      agent_phone_number: null,
      agent_number_required: true,
    };
    state.fetch.mockResolvedValue(unassigned);
    const request = deferred<ClinicSettingsResponse>();
    state.requestNumber.mockReturnValue(request.promise);
    render(<AgentToggle setupStatus="complete" />);

    const button = await screen.findByRole('button', { name: 'Request agent number' });
    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
    });
    expect(state.requestNumber).toHaveBeenCalledOnce();
    expect(state.requestNumber).toHaveBeenCalledWith(FIRST);
    expect(state.patch).not.toHaveBeenCalled();
    expect(button).toBeDisabled();
    await act(async () =>
      request.resolve({
        ...unassigned,
        agent_number_requested_at: '2026-12-21T16:00:00.000Z',
      }),
    );
    expect(await screen.findByText('Number requested')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Agent settings' })).toHaveAttribute(
      'href',
      '/settings#agent-settings',
    );
    state.fetch.mockResolvedValue(settings(false));
    fireEvent.focus(window);
    await screen.findByText('Inactive');
    expect(screen.getByRole('switch', { name: 'AI Voice Agent' })).toBeEnabled();
  });

  it('keeps the pending action label when the settings event arrives before the request resolves', async () => {
    state.fetch.mockResolvedValue(settings(true));
    const change = deferred<ClinicSettingsResponse>();
    state.patch.mockReturnValue(change.promise);
    render(<AgentToggle setupStatus="complete" />);
    await screen.findByText('Active');
    fireEvent.click(screen.getByRole('switch'));
    act(() => listeners.forEach((listener) => listener(FIRST, settings(false))));
    expect(screen.getByText('Pausing…')).toBeInTheDocument();
    await act(async () => change.resolve(settings(false)));
    expect(screen.getByText('Inactive')).toBeInTheDocument();
  });

  it('retains the active state after a failed pause', async () => {
    const failure = new Error('Could not pause the agent.');
    state.fetch.mockResolvedValue(settings(true));
    state.patch.mockRejectedValue(failure);
    render(<AgentToggle setupStatus="complete" />);
    await screen.findByText('Active');
    fireEvent.click(screen.getByRole('switch'));
    expect(await screen.findByRole('alert')).toHaveTextContent(failure.message);
    expect(formatAgentActivationError).toHaveBeenCalledWith(failure);
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('switch')).toBeEnabled();
    expect(screen.getByText('Active')).toBeInTheDocument();
  });

  it('allows retrying a failed status read without making a mutation', async () => {
    state.fetch.mockRejectedValueOnce(new Error('Status temporarily unavailable.'));
    render(<AgentToggle setupStatus="complete" />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load voice agent status.',
    );
    expect(screen.getByText('Unavailable')).toBeInTheDocument();
    expect(screen.getByRole('switch')).toBeDisabled();
    state.fetch.mockResolvedValueOnce(settings(true));
    fireEvent.click(screen.getByRole('button', { name: 'Retry voice agent status' }));
    await screen.findByText('Active');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(state.fetch).toHaveBeenCalledTimes(2);
    expect(state.patch).not.toHaveBeenCalled();
  });

  it('does not render or load the control for a doctor', () => {
    state.role = 'doctor';
    render(<AgentToggle setupStatus="complete" />);
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(state.fetch).not.toHaveBeenCalled();
    expect(state.subscribe).not.toHaveBeenCalled();
  });

  it('requires a selected clinic before allowing activation', () => {
    state.clinicId = null;
    render(<AgentToggle setupStatus="complete" />);
    expect(screen.getByText('Select a clinic')).toBeInTheDocument();
    expect(screen.getByRole('switch')).toBeDisabled();
    expect(state.fetch).not.toHaveBeenCalled();
  });

  it('uses external acknowledged settings and ignores an older status read', async () => {
    const read = deferred<ClinicSettingsResponse>();
    state.fetch.mockReturnValue(read.promise);
    render(<AgentToggle setupStatus="complete" />);
    act(() => listeners.forEach((listener) => listener(FIRST, settings(true))));
    expect(screen.getByText('Active')).toBeInTheDocument();
    await act(async () => read.resolve(settings(false)));
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
  });

  it('ignores updates for a different clinic', async () => {
    render(<AgentToggle setupStatus="complete" />);
    await screen.findByText('Inactive');
    act(() => listeners.forEach((listener) => listener(SECOND, settings(true, SECOND))));
    expect(screen.getByText('Inactive')).toBeInTheDocument();
  });

  it('ignores a previous clinic status response after clinic selection changes', async () => {
    const oldRead = deferred<ClinicSettingsResponse>();
    state.fetch.mockImplementation((id) =>
      id === FIRST ? oldRead.promise : Promise.resolve(settings(false, SECOND)),
    );
    const view = render(<AgentToggle setupStatus="complete" />);
    state.clinicId = SECOND;
    view.rerender(<AgentToggle setupStatus="complete" />);
    await screen.findByText('Inactive');
    await act(async () => oldRead.resolve(settings(true)));
    expect(screen.getByText('Inactive')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'AI Voice Agent' })).toBeEnabled();
  });

  it('ignores a previous clinic mutation response and allows the next clinic to be controlled', async () => {
    state.fetch.mockResolvedValue(settings(true));
    const oldChange = deferred<ClinicSettingsResponse>();
    state.patch.mockReturnValue(oldChange.promise);
    const view = render(<AgentToggle setupStatus="complete" />);
    await screen.findByText('Active');
    fireEvent.click(screen.getByRole('switch'));
    state.clinicId = SECOND;
    state.fetch.mockResolvedValue(settings(true, SECOND));
    view.rerender(<AgentToggle setupStatus="complete" />);
    await screen.findByText('Active');
    await act(async () => oldChange.resolve(settings(false)));
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('switch')).toBeEnabled();
    expect(screen.queryByText('Inactive')).not.toBeInTheDocument();
  });

  it('unsubscribes and ignores in-flight changes after unmount', async () => {
    state.fetch.mockResolvedValue(settings(true));
    const change = deferred<ClinicSettingsResponse>();
    state.patch.mockReturnValue(change.promise);
    const view = render(<AgentToggle setupStatus="complete" />);
    await screen.findByText('Active');
    fireEvent.click(screen.getByRole('switch'));
    view.unmount();
    expect(listeners.size).toBe(0);
    await act(async () => change.reject(new Error('Late failure')));
    expect(formatAgentActivationError).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });
});
