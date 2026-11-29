import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationSettings } from './NotificationSettings';
import {
  fetchAppointmentNotificationSettings,
  updateAppointmentNotificationSettings,
  type AppointmentNotificationMatrix,
} from '@/lib/api/notification-preferences';

let clinicId: string | null = 'clinic-1';
vi.mock('@/hooks/useActiveClinicId', () => ({ useActiveClinicId: () => clinicId }));
vi.mock('@/lib/api/notification-preferences', () => ({
  fetchAppointmentNotificationSettings: vi.fn(),
  updateAppointmentNotificationSettings: vi.fn(),
}));

const fetchSettings = vi.mocked(fetchAppointmentNotificationSettings);
const updateSettings = vi.mocked(updateAppointmentNotificationSettings);
const defaultMatrix: AppointmentNotificationMatrix = {
  pending_appointment: { clinic_admin: false, doctor: false },
  confirmed_appointment: { clinic_admin: true, doctor: true },
  cancelled_appointment: { clinic_admin: true, doctor: true },
  missed_appointment_actions: { clinic_admin: false, doctor: false },
  visited_appointment: { clinic_admin: false, doctor: false },
  reschedule_cancel_requests: { clinic_admin: true, doctor: true },
};
const response = () => ({
  appointment_notifications: structuredClone(defaultMatrix),
});

beforeEach(() => {
  clinicId = 'clinic-1';
  fetchSettings.mockReset().mockResolvedValue(response());
  updateSettings.mockReset().mockImplementation(async (_clinic, matrix) => ({
    appointment_notifications: structuredClone(matrix),
  }));
});
afterEach(cleanup);

describe('appointment notification settings', () => {
  it('shows six appointment events for administrators and doctors with server defaults', async () => {
    render(<NotificationSettings />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    const table = await screen.findByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(7);
    expect(within(table).getAllByRole('switch')).toHaveLength(12);

    for (const event of [
      'Confirmed appointment',
      'Cancelled appointment',
      'Reschedule or cancel requests',
    ]) {
      expect(
        screen.getByRole('switch', { name: `${event} notifications for clinic admins` }),
      ).toBeChecked();
      expect(
        screen.getByRole('switch', { name: `${event} notifications for doctors` }),
      ).toBeChecked();
    }
    for (const event of [
      'Pending appointment',
      'Missed appointment actions',
      'Visited appointment',
    ]) {
      expect(
        screen.getByRole('switch', { name: `${event} notifications for clinic admins` }),
      ).not.toBeChecked();
      expect(
        screen.getByRole('switch', { name: `${event} notifications for doctors` }),
      ).not.toBeChecked();
    }
    expect(screen.getByRole('button', { name: 'Save notification settings' })).toBeDisabled();
  });

  it('saves independent administrator and doctor choices and resets the dirty state', async () => {
    render(<NotificationSettings />);
    fireEvent.click(
      await screen.findByRole('switch', {
        name: 'Pending appointment notifications for clinic admins',
      }),
    );
    fireEvent.click(
      screen.getByRole('switch', { name: 'Confirmed appointment notifications for doctors' }),
    );
    const save = screen.getByRole('button', { name: 'Save notification settings' });
    expect(save).toBeEnabled();
    fireEvent.click(save);

    expect(await screen.findByText('Appointment notification settings saved.')).toBeInTheDocument();
    expect(updateSettings).toHaveBeenCalledWith('clinic-1', {
      ...defaultMatrix,
      pending_appointment: { clinic_admin: true, doctor: false },
      confirmed_appointment: { clinic_admin: true, doctor: false },
    });
    expect(save).toBeDisabled();
  });

  it('shows a load failure and retries without exposing stale switches', async () => {
    fetchSettings.mockRejectedValueOnce(new Error('Unavailable'));
    render(<NotificationSettings />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load appointment notification settings.',
    );
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry notification settings' }));
    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(fetchSettings).toHaveBeenCalledTimes(2);
  });

  it('keeps unsaved choices available when saving fails', async () => {
    updateSettings.mockRejectedValueOnce(new Error('Unavailable'));
    render(<NotificationSettings />);
    const pendingDoctor = await screen.findByRole('switch', {
      name: 'Pending appointment notifications for doctors',
    });
    fireEvent.click(pendingDoctor);
    fireEvent.click(screen.getByRole('button', { name: 'Save notification settings' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not save appointment notification settings.',
    );
    expect(pendingDoctor).toBeChecked();
    expect(screen.getByRole('button', { name: 'Save notification settings' })).toBeEnabled();
    expect(screen.queryByText('Appointment notification settings saved.')).not.toBeInTheDocument();
  });

  it('clears the former clinic and ignores its late response after switching clinics', async () => {
    let finishFirst!: (value: ReturnType<typeof response>) => void;
    fetchSettings.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishFirst = resolve;
        }),
    );
    const { rerender } = render(<NotificationSettings />);
    clinicId = 'clinic-2';
    rerender(<NotificationSettings />);
    await screen.findByRole('table');
    await act(async () => finishFirst(response()));
    await waitFor(() =>
      expect(fetchSettings).toHaveBeenLastCalledWith('clinic-2', expect.any(AbortSignal)),
    );
    expect(screen.getAllByRole('switch')).toHaveLength(12);
  });
});
