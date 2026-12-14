import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PersonalNotificationPreferences } from './PersonalNotificationPreferences';
import {
  fetchPersonalNotificationPreferences,
  requestPhoneVerification,
  verifyPhoneVerification,
} from '@/lib/api/notification-preferences';
const session = { clinicId: 'clinic-1', userId: 'user-1' };
vi.mock('@/components/auth/AuthProvider', () => ({
  useAuth: () => ({ me: { user: { id: session.userId } } }),
}));
vi.mock('@/hooks/useActiveClinicId', () => ({ useActiveClinicId: () => session.clinicId }));
vi.mock('@/lib/api/notification-preferences', () => ({
  fetchPersonalNotificationPreferences: vi.fn(),
  requestPhoneVerification: vi.fn(),
  verifyPhoneVerification: vi.fn(),
}));
const fetchNumber = vi.mocked(fetchPersonalNotificationPreferences);
const requestPhone = vi.mocked(requestPhoneVerification);
const verifyPhone = vi.mocked(verifyPhoneVerification);
const defaults = { major_updates_opt_in: true, whatsapp_phone: '9876543210' };
beforeEach(() => {
  session.clinicId = 'clinic-1';
  session.userId = 'user-1';
  fetchNumber.mockReset().mockResolvedValue(defaults);
  requestPhone
    .mockReset()
    .mockResolvedValue({ challenge_id: 'challenge-1', expires_at: '2026-12-03T08:10:00Z' });
  verifyPhone.mockReset().mockResolvedValue({ verified: true, phone: '+919876543211' });
});
afterEach(cleanup);
describe('personal notification number', () => {
  it('shows the saved number without an app-update section or subscription controls', async () => {
    render(<PersonalNotificationPreferences />);
    expect(await screen.findByText('9876543210')).toBeInTheDocument();
    expect(screen.queryByText('Your WhatsApp app updates')).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save preference' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Update number' })).toBeInTheDocument();
  });
  it('saves a new notification number only through successful code verification', async () => {
    fetchNumber.mockResolvedValueOnce({ ...defaults, whatsapp_phone: null });
    render(<PersonalNotificationPreferences />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add number' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'WhatsApp number' }), {
      target: { value: '9876543211' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));
    const code = await screen.findByRole('textbox', { name: 'Verification code' });
    expect(requestPhone).toHaveBeenCalledWith('9876543211');
    fireEvent.change(code, { target: { value: '482913' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify and save' }));
    expect(await screen.findByText('+919876543211')).toBeInTheDocument();
    expect(verifyPhone).toHaveBeenCalledWith('challenge-1', '482913');
    expect(screen.queryByRole('textbox', { name: 'Verification code' })).not.toBeInTheDocument();
  });
  it('prompts for verification and accepts the existing notification number', async () => {
    fetchNumber.mockResolvedValueOnce({ ...defaults, whatsapp_phone_verified: false });
    verifyPhone.mockResolvedValueOnce({ verified: true, phone: defaults.whatsapp_phone });
    const prompt = 'Verify your WhatsApp number to receive appointment notifications.';
    render(<PersonalNotificationPreferences embedded />);
    expect(await screen.findByText(prompt)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Update number' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));
    const code = await screen.findByRole('textbox', { name: 'Verification code' });
    expect(requestPhone).toHaveBeenCalledWith(defaults.whatsapp_phone);
    fireEvent.change(code, { target: { value: '482913' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify and save' }));
    await waitFor(() => expect(screen.queryByText(prompt)).not.toBeInTheDocument());
  });
  it('can be embedded in appointment settings without a separate card heading', async () => {
    render(<PersonalNotificationPreferences embedded />);
    await screen.findByText('9876543210');
    expect(
      screen.queryByRole('heading', { name: 'WhatsApp notifications' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Update number' })).toBeInTheDocument();
  });
  it('shows a number loading failure and allows retry', async () => {
    fetchNumber.mockRejectedValueOnce(new Error('Unavailable'));
    render(<PersonalNotificationPreferences />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load your notification number.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Retry number' }));
    expect(await screen.findByText('9876543210')).toBeInTheDocument();
    expect(fetchNumber).toHaveBeenCalledTimes(2);
  });
  it('ignores a late response from a previous account or clinic', async () => {
    let finish!: (value: typeof defaults) => void;
    fetchNumber.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { rerender } = render(<PersonalNotificationPreferences />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading notification number');
    session.clinicId = 'clinic-2';
    session.userId = 'user-2';
    fetchNumber.mockResolvedValueOnce({ ...defaults, whatsapp_phone: '9876543211' });
    rerender(<PersonalNotificationPreferences />);
    await screen.findByText('9876543211');
    await act(async () => finish(defaults));
    expect(screen.queryByText('9876543210')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(fetchNumber).toHaveBeenLastCalledWith('clinic-2', expect.any(AbortSignal)),
    );
  });
});
