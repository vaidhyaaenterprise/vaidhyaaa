import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { revokePortalSession } from '@/lib/api/auth';
import { publishPortalSessionChange } from '@/lib/portal-session';
import { DevAuthSwitcher } from './DevAuthSwitcher';

const { push, refresh, session } = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
  session: { version: 1 },
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
vi.mock('@/components/auth/AuthProvider', () => ({ useAuth: () => ({ refresh }) }));
vi.mock('@/lib/api/auth', () => ({ revokePortalSession: vi.fn() }));
vi.mock('@/lib/portal-session', () => ({
  publishPortalSessionChange: vi.fn(),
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
    expect(revokePortalSession).toHaveBeenCalledWith(expect.any(AbortSignal));
    expect(publishPortalSessionChange).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    await act(async () => finishRevocation());
    await waitFor(() => expect(push).toHaveBeenCalledWith('/login'));
    expect(publishPortalSessionChange).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalledOnce();
    expect(vi.mocked(revokePortalSession).mock.invocationCallOrder[0]!).toBeLessThan(
      vi.mocked(publishPortalSessionChange).mock.invocationCallOrder[0]!,
    );
    expect(vi.mocked(publishPortalSessionChange).mock.invocationCallOrder[0]!).toBeLessThan(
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
    expect(publishPortalSessionChange).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    // The previous attempt must release its guard so the new account can sign out.
    fireEvent.click(signOut);
    await waitFor(() => expect(push).toHaveBeenCalledWith('/login'));
    expect(revokePortalSession).toHaveBeenLastCalledWith(expect.any(AbortSignal));
    expect(publishPortalSessionChange).toHaveBeenCalledOnce();
  });

  it('offers a retry if the browser cannot reach the logout route', async () => {
    vi.mocked(revokePortalSession).mockRejectedValueOnce(new Error('connection unavailable'));
    render(<DevAuthSwitcher />);
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not sign out. Please try again.',
    );
    expect(push).not.toHaveBeenCalled();
    expect(publishPortalSessionChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/login'));
    expect(publishPortalSessionChange).toHaveBeenCalledWith(null);
  });
});
