import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PersonalNotificationPreferences } from './PersonalNotificationPreferences';
import {
  fetchPersonalNotificationPreferences,
  updatePersonalNotificationPreferences,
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
  updatePersonalNotificationPreferences: vi.fn(),
  requestPhoneVerification: vi.fn(),
  verifyPhoneVerification: vi.fn(),
}));
const fetchPreferences = vi.mocked(fetchPersonalNotificationPreferences);
const updatePreferences = vi.mocked(updatePersonalNotificationPreferences);
const requestPhone = vi.mocked(requestPhoneVerification);
const verifyPhone = vi.mocked(verifyPhoneVerification);
const defaults = { major_updates_opt_in: false, whatsapp_phone: '9876543210' };
beforeEach(() => {
  session.clinicId = 'clinic-1';
  session.userId = 'user-1';
  fetchPreferences.mockReset().mockResolvedValue(defaults);
  updatePreferences.mockReset().mockResolvedValue({ ...defaults, major_updates_opt_in: true });
  requestPhone
    .mockReset()
    .mockResolvedValue({ challenge_id: 'phone-challenge-1', expires_at: '2026-11-27T08:10:00Z' });
  verifyPhone.mockReset().mockResolvedValue({ verified: true, phone: '+919876543211' });
});
afterEach(cleanup);

describe('personal major app update preferences', () => {
  it('requires phone verification before enabling updates and sends only challenge plus code when verifying', async () => {
    fetchPreferences.mockResolvedValueOnce({ major_updates_opt_in: false, whatsapp_phone: null });
    render(<PersonalNotificationPreferences />);
    const consent = await screen.findByRole('checkbox');
    expect(consent).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'WhatsApp number' }), {
      target: { value: '9876543211' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    const code = await screen.findByRole('textbox', { name: 'Verification code' });
    expect(consent).toBeDisabled();
    expect(requestPhone).toHaveBeenCalledWith('9876543211');
    fireEvent.change(code, { target: { value: '482913' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify number' }));
    expect(
      await screen.findByText('Your WhatsApp number was verified and saved.'),
    ).toBeInTheDocument();
    expect(verifyPhone).toHaveBeenCalledWith('phone-challenge-1', '482913');
    expect(screen.getByText('Account number: +919876543211')).toBeInTheDocument();
    expect(consent).toBeEnabled();
    expect(consent).not.toBeChecked();
    expect(updatePreferences).not.toHaveBeenCalled();
  });

  it('does not save a candidate phone or enable updates when code delivery fails', async () => {
    fetchPreferences.mockResolvedValueOnce({ major_updates_opt_in: false, whatsapp_phone: null });
    requestPhone.mockRejectedValueOnce(new Error('Provider unavailable'));
    render(<PersonalNotificationPreferences />);
    await screen.findByRole('checkbox');
    fireEvent.change(screen.getByRole('textbox', { name: 'WhatsApp number' }), {
      target: { value: '9876543211' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send code' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not send a verification code',
    );
    expect(screen.queryByRole('textbox', { name: 'Verification code' })).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox')).toBeDisabled();
    expect(screen.queryByText('Account number: +919876543211')).not.toBeInTheDocument();
    expect(verifyPhone).not.toHaveBeenCalled();
  });
  it('requires explicit consent and saves the current user’s choice without editing clinic settings', async () => {
    render(<PersonalNotificationPreferences />);
    const consent = await screen.findByRole('checkbox', {
      name: 'Send major app updates to my WhatsApp number',
    });
    expect(consent).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Save preference' })).toBeDisabled();
    fireEvent.click(consent);
    fireEvent.click(screen.getByRole('button', { name: 'Save preference' }));
    expect(await screen.findByText('Your preference was saved.')).toBeInTheDocument();
    expect(updatePreferences).toHaveBeenCalledTimes(1);
    expect(updatePreferences).toHaveBeenCalledWith('clinic-1', true);
  });

  it('does not imply consent while loading and explains a missing account phone', async () => {
    let resolve!: (value: typeof defaults) => void;
    fetchPreferences.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    render(<PersonalNotificationPreferences />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading your preferences');
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    await act(async () => resolve({ major_updates_opt_in: false, whatsapp_phone: '' }));
    expect(screen.getByRole('checkbox')).toBeDisabled();
    expect(screen.getByText(/Add and verify a WhatsApp number below/)).toBeInTheDocument();
    expect(updatePreferences).not.toHaveBeenCalled();
  });

  it('keeps a rejected preference edit available without displaying a success claim', async () => {
    updatePreferences.mockRejectedValueOnce(new Error('Unavailable'));
    render(<PersonalNotificationPreferences />);
    fireEvent.click(await screen.findByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Save preference' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save');
    expect(screen.queryByText('Your preference was saved.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save preference' })).toBeEnabled();
  });

  it('clears a former account’s preferences and ignores its late save after switching clinics', async () => {
    let finishSave!: (value: typeof defaults) => void;
    updatePreferences.mockImplementationOnce(
      () =>
        new Promise((done) => {
          finishSave = done;
        }),
    );
    const { rerender } = render(<PersonalNotificationPreferences />);
    fireEvent.click(await screen.findByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Save preference' }));
    session.clinicId = 'clinic-2';
    session.userId = 'user-2';
    fetchPreferences.mockResolvedValueOnce({
      major_updates_opt_in: false,
      whatsapp_phone: '9876543211',
    });
    rerender(<PersonalNotificationPreferences />);
    await screen.findByText('Account number: 9876543211');
    await act(async () => finishSave({ ...defaults, major_updates_opt_in: true }));
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(screen.queryByText('Your preference was saved.')).not.toBeInTheDocument();
    expect(screen.queryByText('Account number: 9876543210')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(fetchPreferences).toHaveBeenLastCalledWith('clinic-2', expect.any(AbortSignal)),
    );
  });
});
