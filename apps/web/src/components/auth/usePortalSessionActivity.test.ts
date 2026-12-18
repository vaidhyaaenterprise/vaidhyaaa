import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordPortalSessionActivity } from '@/lib/api/auth';
import type { MeResponse } from '@/lib/api/types';
import { usePortalSessionActivity } from './usePortalSessionActivity';

vi.mock('@/lib/api/auth', () => ({ recordPortalSessionActivity: vi.fn() }));
vi.mock('@/lib/dev-auth/storage', () => ({
  getAuthSessionVersion: () => 1,
  readAccessToken: () => 'portal-token',
}));

const timeoutMs = 48 * 60 * 60 * 1000;
const session: MeResponse = {
  user: { id: 'user', name: null, email: null, phone: null, platform_role: null, active: true },
  clinics: [],
  session_expires_in_ms: timeoutMs,
};

describe('portal inactivity deadline', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(recordPortalSessionActivity).mockImplementation(async (_token, idleForMs) => ({
      session_expires_in_ms: timeoutMs - idleForMs,
    }));
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.mocked(recordPortalSessionActivity).mockReset();
    vi.useRealTimers();
  });

  it('revalidates after 48 hours without renewing on focus or scripted input', async () => {
    const refresh = vi.fn().mockResolvedValue(undefined);
    renderHook(() => usePortalSessionActivity(session, refresh));

    await vi.advanceTimersByTimeAsync(timeoutMs - 1);
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(recordPortalSessionActivity).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('sets the deadline from the latest input even when the report is delayed', async () => {
    const refresh = vi.fn().mockResolvedValue(undefined);
    const registrations = vi.spyOn(window, 'addEventListener');
    renderHook(() =>
      usePortalSessionActivity({ ...session, session_expires_in_ms: 40_000 }, refresh),
    );
    // jsdom creates untrusted events, so call the registered input handler directly.
    const onKeyDown = registrations.mock.calls.find(([name]) => name === 'keydown')?.[1];
    if (typeof onKeyDown !== 'function') throw new Error('Key listener is missing');
    const userInput = { isTrusted: true } as Event;

    onKeyDown(userInput);
    expect(recordPortalSessionActivity).toHaveBeenCalledWith('portal-token', 0);
    await vi.advanceTimersByTimeAsync(10_000);
    onKeyDown(userInput);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(recordPortalSessionActivity).toHaveBeenLastCalledWith('portal-token', 20_000);

    await vi.advanceTimersByTimeAsync(timeoutMs - 20_001);
    expect(refresh).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(refresh).toHaveBeenCalledOnce();
  });
});
