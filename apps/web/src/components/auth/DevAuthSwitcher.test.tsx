import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { revokePortalSession } from '@/lib/api/auth';
import { clearDevAuthProfile } from '@/lib/dev-auth/storage';
import { DevAuthSwitcher } from './DevAuthSwitcher';

const { push, refresh, session } = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
  session: { version: 1 },
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/components/auth/AuthProvider', () => ({ useAuth: () => ({ refresh }) }));
vi.mock('@/lib/api/auth', () => ({ revokePortalSession: vi.fn() }));
vi.mock('@/lib/dev-auth/storage', () => ({
  clearDevAuthProfile: vi.fn(),
  getAuthSessionVersion: () => session.version,
}));

beforeEach(() => {
  vi.clearAllMocks();
  session.version = 1;
  refresh.mockResolvedValue(undefined);
  vi.mocked(revokePortalSession).mockReset().mockResolvedValue({ ok: true });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('DevAuthSwitcher sign-out safety', () => {
  it('revokes the session before clearing credentials, then refreshes and navigates', async () => {
    let finishRevocation!: () => void;
    vi.mocked(revokePortalSession).mockReturnValueOnce(
      new Promise((resolve) => {
        finishRevocation = () => resolve({ ok: true });
      }),
    );
    render(<DevAuthSwitcher />);
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(revokePortalSession).toHaveBeenCalledWith(
      expect.any(AbortSignal),
    );
    expect(clearDevAuthProfile).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    await act(async () => finishRevocation());
    await waitFor(() => expect(push).toHaveBeenCalledWith('/login'));
    expect(clearDevAuthProfile).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalledOnce();
    expect(vi.mocked(revokePortalSession).mock.invocationCallOrder[0]!).toBeLessThan(
      vi.mocked(clearDevAuthProfile).mock.invocationCallOrder[0]!,
    );
    expect(vi.mocked(clearDevAuthProfile).mock.invocationCallOrder[0]!).toBeLessThan(
      refresh.mock.invocationCallOrder[0]!,
    );
  });

  it('ignores duplicate clicks and preserves a new login established while signing out', async () => {
    let finishRevocation!: () => void;
    vi.mocked(revokePortalSession).mockReturnValueOnce(
      new Promise((resolve) => {
        finishRevocation = () => resolve({ ok: true });
      }),
    );
    const view = render(<DevAuthSwitcher />);
    const signOut = screen.getByRole('button', { name: 'Sign out' });
    fireEvent.click(signOut);
    fireEvent.click(signOut);
    expect(revokePortalSession).toHaveBeenCalledOnce();
    session.version = 2;
    view.rerender(<DevAuthSwitcher />);
    await act(async () => finishRevocation());
    expect(clearDevAuthProfile).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    // The previous attempt must release its guard so the new account can sign out.
    fireEvent.click(signOut);
    await waitFor(() => expect(push).toHaveBeenCalledWith('/login'));
    expect(revokePortalSession).toHaveBeenLastCalledWith(
      expect.any(AbortSignal),
    );
    expect(clearDevAuthProfile).toHaveBeenCalledOnce();
  });

  it('still signs out if the revocation request fails', async () => {
    vi.mocked(revokePortalSession).mockRejectedValueOnce(new Error('revocation unavailable'));
    render(<DevAuthSwitcher />);
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/login'));
    expect(clearDevAuthProfile).toHaveBeenCalledOnce();
  });

  it('aborts a slow revocation request after 1.5 seconds so logout can complete', async () => {
    vi.useFakeTimers();
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementationOnce((ms) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(), ms);
      return controller.signal;
    });
    vi.mocked(revokePortalSession).mockImplementationOnce(
      (signal) =>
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
    const signal = vi.mocked(revokePortalSession).mock.calls[0]![0];
    expect(timeout).toHaveBeenCalledWith(1500);
    expect(signal.aborted).toBe(false);
    await act(async () => vi.advanceTimersByTimeAsync(1500));
    expect(signal.aborted).toBe(true);
    expect(clearDevAuthProfile).toHaveBeenCalledOnce();
    expect(push).toHaveBeenCalledWith('/login');
  });

});
