import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { recordAdminPortalEvent } from '@/lib/api/clinic-activity';
import { clearDevAuthProfile } from '@/lib/dev-auth/storage';
import { DevAuthSwitcher } from './DevAuthSwitcher';

const { auth, push, refresh, session } = vi.hoisted(() => ({
  auth: { clinicRole: { clinic_id: 'clinic-1', role: 'clinic_admin', active: true } },
  push: vi.fn(),
  refresh: vi.fn(),
  session: { version: 1 },
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/components/auth/AuthProvider', () => ({ useAuth: () => ({ ...auth, refresh }) }));
vi.mock('@/lib/api/clinic-activity', () => ({ recordAdminPortalEvent: vi.fn() }));
vi.mock('@/lib/dev-auth/storage', () => ({
  clearDevAuthProfile: vi.fn(),
  getAuthSessionVersion: () => session.version,
}));

beforeEach(() => {
  vi.clearAllMocks();
  auth.clinicRole = { clinic_id: 'clinic-1', role: 'clinic_admin', active: true };
  session.version = 1;
  refresh.mockResolvedValue(undefined);
  vi.mocked(recordAdminPortalEvent).mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('DevAuthSwitcher activity and sign-out safety', () => {
  it('records admin sign-out before clearing credentials, then refreshes and navigates', async () => {
    let finishLog!: () => void;
    vi.mocked(recordAdminPortalEvent).mockReturnValueOnce(
      new Promise((resolve) => {
        finishLog = resolve;
      }),
    );
    render(<DevAuthSwitcher />);
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(recordAdminPortalEvent).toHaveBeenCalledWith(
      'clinic-1',
      { event: 'portal_signed_out' },
      expect.any(AbortSignal),
    );
    expect(clearDevAuthProfile).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    await act(async () => finishLog());
    await waitFor(() => expect(push).toHaveBeenCalledWith('/login'));
    expect(clearDevAuthProfile).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalledOnce();
    expect(vi.mocked(recordAdminPortalEvent).mock.invocationCallOrder[0]!).toBeLessThan(
      vi.mocked(clearDevAuthProfile).mock.invocationCallOrder[0]!,
    );
    expect(vi.mocked(clearDevAuthProfile).mock.invocationCallOrder[0]!).toBeLessThan(
      refresh.mock.invocationCallOrder[0]!,
    );
  });

  it('ignores duplicate clicks and preserves a new login established while logging sign-out', async () => {
    let finishLog!: () => void;
    vi.mocked(recordAdminPortalEvent).mockReturnValueOnce(
      new Promise((resolve) => {
        finishLog = resolve;
      }),
    );
    const view = render(<DevAuthSwitcher />);
    const signOut = screen.getByRole('button', { name: 'Sign out' });
    fireEvent.click(signOut);
    fireEvent.click(signOut);
    expect(recordAdminPortalEvent).toHaveBeenCalledOnce();
    session.version = 2;
    auth.clinicRole = { ...auth.clinicRole, clinic_id: 'clinic-2' };
    view.rerender(<DevAuthSwitcher />);
    await act(async () => finishLog());
    expect(clearDevAuthProfile).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    // The previous attempt must release its guard so the new account can sign out.
    fireEvent.click(signOut);
    await waitFor(() => expect(push).toHaveBeenCalledWith('/login'));
    expect(recordAdminPortalEvent).toHaveBeenLastCalledWith(
      'clinic-2',
      { event: 'portal_signed_out' },
      expect.any(AbortSignal),
    );
    expect(clearDevAuthProfile).toHaveBeenCalledOnce();
  });

  it('still signs out if the tracking request fails', async () => {
    vi.mocked(recordAdminPortalEvent).mockRejectedValueOnce(new Error('logging unavailable'));
    render(<DevAuthSwitcher />);
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/login'));
    expect(clearDevAuthProfile).toHaveBeenCalledOnce();
  });

  it('aborts a slow tracking request after 1.5 seconds so logout can complete', async () => {
    vi.useFakeTimers();
    vi.mocked(recordAdminPortalEvent).mockImplementationOnce(
      (_clinicId, _input, signal) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener(
            'abort',
            () => reject(new DOMException('Aborted', 'AbortError')),
            { once: true },
          );
        }),
    );
    render(<DevAuthSwitcher />);
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    const signal = vi.mocked(recordAdminPortalEvent).mock.calls[0]![2]!;
    expect(signal.aborted).toBe(false);
    await act(async () => vi.advanceTimersByTimeAsync(1500));
    expect(signal.aborted).toBe(true);
    expect(clearDevAuthProfile).toHaveBeenCalledOnce();
    expect(push).toHaveBeenCalledWith('/login');
  });

  it.each(['doctor', 'inactive clinic admin'])(
    'does not forge an admin sign-out event for %s',
    async (scenario) => {
      if (scenario === 'doctor') auth.clinicRole.role = 'doctor';
      else auth.clinicRole.active = false;
      render(<DevAuthSwitcher />);
      fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
      await waitFor(() => expect(push).toHaveBeenCalledWith('/login'));
      expect(recordAdminPortalEvent).not.toHaveBeenCalled();
      expect(clearDevAuthProfile).toHaveBeenCalledOnce();
    },
  );
});
