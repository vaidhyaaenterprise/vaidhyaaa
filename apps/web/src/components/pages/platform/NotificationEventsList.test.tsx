import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NotificationEventsList } from './NotificationEventsList';
import { fetchPlatformNotifications } from '@/lib/api/clinic-clinical';
import { retryPlatformNotification } from '@/lib/api/clinic-subscription';

vi.mock('@/hooks/useActiveClinicId', () => ({ useIsPlatformAdmin: () => true }));
vi.mock('@/lib/api/clinic-clinical', () => ({ fetchPlatformNotifications: vi.fn() }));
vi.mock('@/lib/api/clinic-subscription', () => ({
  retryPlatformNotification: vi.fn(),
  cancelPlatformNotification: vi.fn(),
}));
const fetchNotifications = vi.mocked(fetchPlatformNotifications);
const retryNotification = vi.mocked(retryPlatformNotification);
function notification(overrides: Record<string, unknown> = {}) {
  return {
    id: 'notification-1',
    clinic_id: 'clinic-1',
    event_type: 'appointment.created',
    channel: 'whatsapp',
    status: 'uncertain',
    recipient_phone: '919955008811',
    attempt_count: 1,
    last_error: null,
    created_at: '2026-11-27T03:00:00Z',
    provider_message_id: 'message-123',
    provider_status: 'accepted',
    provider_updated_at: '2026-11-27T03:01:00Z',
    payload_json: {
      appointment_id: 'appointment-1',
      appointment_start: '2026-11-28 10:00:00',
      otp: '646464',
      patient_phone: 'private-phone',
      examination_notes: 'private-notes',
      nested: { otp: '123456' },
    },
    provider_response_json: { apikey: 'private-key', body: 'private-body' },
    ...overrides,
  };
}
beforeEach(() => {
  fetchNotifications.mockReset().mockResolvedValue([notification()]);
  retryNotification.mockReset().mockResolvedValue({ notification: {} });
});
afterEach(cleanup);

describe('platform notification delivery monitoring', () => {
  it('shows uncertain delivery honestly without Retry or Cancel actions', async () => {
    render(<NotificationEventsList />);
    const row = await screen.findByRole('row', { name: /appointment.created/ });
    expect(within(row).getByText('Uncertain')).toBeInTheDocument();
    expect(
      within(row).getByText(/automatic retries are paused to avoid duplicate messages/i),
    ).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    expect(retryNotification).not.toHaveBeenCalled();
  });
  it.each([
    { status: 'accepted', label: 'Accepted by provider' },
    { status: 'delivered', label: 'Delivered' },
    { status: 'read', label: 'Read' },
  ])('shows receipt $status and its provider message ID', async ({ status, label }) => {
    fetchNotifications.mockResolvedValue([
      notification({ status: 'sent', provider_status: status }),
    ]);
    render(<NotificationEventsList />);
    expect(await screen.findByText(label)).toBeInTheDocument();
    expect(screen.getByText('message-123')).toBeInTheDocument();
  });
  it('filters uncertain rows and includes all newly supported event types', async () => {
    fetchNotifications.mockResolvedValue([
      notification(),
      notification({ id: 'notification-2', event_type: 'clinic.daily_digest', status: 'failed' }),
    ]);
    render(<NotificationEventsList />);
    await screen.findByText('2 of 2 events');
    for (const name of [
      'appointment.created',
      'clinic.daily_digest',
      'app.major_update',
      'clinic.user_management_updated',
    ])
      expect(screen.getByRole('option', { name })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'Filter by status' }), {
      target: { value: 'uncertain' },
    });
    expect(screen.getByText('1 of 2 events')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });
  it('treats an unknown future status as uncertain instead of permitting another send', async () => {
    fetchNotifications.mockResolvedValue([notification({ status: 'future-provider-state' })]);
    render(<NotificationEventsList />);
    const row = await screen.findByRole('row', { name: /appointment.created/ });
    expect(within(row).getByText('Uncertain')).toBeInTheDocument();
    expect(within(row).queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });
  it('preserves explicit retry for a failed notification', async () => {
    fetchNotifications.mockResolvedValue([notification({ status: 'failed' })]);
    render(<NotificationEventsList />);
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(retryNotification).toHaveBeenCalledWith('notification-1'));
  });
  it('shows only safe operational details without OTPs, raw provider data or medical notes', async () => {
    render(<NotificationEventsList />);
    fireEvent.click(await screen.findByRole('button', { name: 'Payload' }));
    expect(screen.getByText(/"appointment_id": "appointment-1"/)).toBeInTheDocument();
    for (const secret of [
      '646464',
      '123456',
      'private-phone',
      'private-key',
      'private-body',
      'private-notes',
    ])
      expect(document.body.textContent).not.toContain(secret);
  });
  it('never renders a historical OTP payload even if an allowed key contains it', async () => {
    fetchNotifications.mockResolvedValue([
      notification({ event_type: 'patient.otp', payload_json: { appointment_id: '646464' } }),
    ]);
    render(<NotificationEventsList />);
    fireEvent.click(await screen.findByRole('button', { name: 'Payload' }));
    expect(document.body.textContent).not.toContain('646464');
  });
});
