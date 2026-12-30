import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthProvider, useAuth } from './AuthProvider';
import { migratePortalSession } from '@/lib/api/auth';
import { ApiRequestError, apiGet } from '@/lib/api/client';
import type { PortalSession } from '@/lib/api/types';
import {
  getPortalSessionId,
  publishPortalSessionChange,
  SESSION_REVISION_KEY,
} from '@/lib/portal-session';

vi.mock('@/lib/api/auth', () => ({ migratePortalSession: vi.fn() }));
vi.mock('@/lib/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api/client')>()),
  apiGet: vi.fn(),
}));

const adminMembership = {
  clinic_id: 'clinic-1',
  role: 'clinic_admin' as const,
  doctor_id: null,
  active: true,
};
const doctorMembership = {
  clinic_id: 'clinic-2',
  role: 'doctor' as const,
  doctor_id: 'doctor-1',
  active: true,
};
const admin: PortalSession = {
  session_id: 'admin-session',
  user: {
    id: 'admin-id',
    name: 'Clinic Admin',
    email: null,
    phone: null,
    platform_role: null,
    active: true,
  },
  clinics: [adminMembership],
  session_clinic: { clinic_id: adminMembership.clinic_id, role: adminMembership.role },
};
const doctor: PortalSession = {
  session_id: 'doctor-session',
  user: { ...admin.user, id: 'doctor-id', name: 'Doctor' },
  clinics: [adminMembership, doctorMembership],
  session_clinic: { clinic_id: doctorMembership.clinic_id, role: doctorMembership.role },
};
const unauthorized = new ApiRequestError({ code: 'UNAUTHORIZED', message: 'Sign in required.' });

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function SessionProbe() {
  const { status, me, effectiveRole, clinicRole, error, establishSession, refresh } = useAuth();
  return (
    <div>
      <span data-testid="auth-status">{status}</span>
      <span data-testid="auth-user">{me?.user.name ?? 'no user'}</span>
      <span data-testid="auth-role">{effectiveRole}</span>
      <span data-testid="auth-doctor">{clinicRole?.doctor_id ?? 'no doctor'}</span>
      <span data-testid="auth-error">{error ?? 'no error'}</span>
      <button type="button" onClick={() => establishSession(admin)}>
        Establish session
      </button>
      <button
        type="button"
        onClick={() => {
          publishPortalSessionChange(null);
          void refresh();
        }}
      >
        Log out
      </button>
    </div>
  );
}

function renderSession() {
  return render(
    <AuthProvider>
      <SessionProbe />
    </AuthProvider>,
  );
}

async function expectStatus(status: string) {
  await waitFor(() => expect(screen.getByTestId('auth-status')).toHaveTextContent(status));
}

beforeEach(() => {
  vi.mocked(apiGet).mockReset().mockRejectedValue(unauthorized);
  vi.mocked(migratePortalSession).mockReset().mockRejectedValue(unauthorized);
});
afterEach(() => {
  cleanup();
  publishPortalSessionChange(null);
  window.localStorage.clear();
  window.sessionStorage.clear();
});

describe('AuthProvider cookie session', () => {
  it('hydrates the selected login without a duplicate identity request or a stored credential', async () => {
    renderSession();
    await expectStatus('unauthenticated');
    fireEvent.click(screen.getByRole('button', { name: 'Establish session' }));
    await expectStatus('authenticated');
    expect(screen.getByTestId('auth-user')).toHaveTextContent('Clinic Admin');
    expect(apiGet).toHaveBeenCalledOnce();
    expect(getPortalSessionId()).toBe(admin.session_id);
    expect(Object.keys(localStorage)).toEqual([SESSION_REVISION_KEY]);
    expect(sessionStorage.length).toBe(0);
  });

  it('restores the selected doctor membership in a new tab with empty web storage', async () => {
    vi.mocked(apiGet).mockResolvedValue(doctor);
    renderSession();
    await expectStatus('authenticated');
    expect(apiGet).toHaveBeenCalledWith('/v1/me', expect.any(AbortSignal));
    expect(screen.getByTestId('auth-role')).toHaveTextContent('doctor');
    expect(screen.getByTestId('auth-doctor')).toHaveTextContent('doctor-1');
  });

  it('cleans legacy credentials and migrates only after the current cookie is checked', async () => {
    localStorage.setItem(
      'vaidya_shared_auth_session_v1',
      JSON.stringify({ version: 1, token: 'legacy-token' }),
    );
    sessionStorage.setItem('vaidya_access_token', 'copied-token');
    sessionStorage.setItem('vaidya_dev_auth', '{"role":"clinic_admin"}');
    sessionStorage.setItem('vaidhyaa_tab_session_id', 'legacy-tab');
    const pending = deferred<PortalSession>();
    vi.mocked(migratePortalSession).mockReturnValue(pending.promise);
    renderSession();
    await waitFor(() =>
      expect(migratePortalSession).toHaveBeenCalledWith('legacy-token', expect.any(AbortSignal)),
    );
    await expectStatus('loading');
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    await act(async () => pending.resolve(doctor));
    await expectStatus('authenticated');
    expect(screen.getByTestId('auth-user')).toHaveTextContent('Doctor');
    expect(Object.keys(localStorage)).toEqual([SESSION_REVISION_KEY]);
  });

  it.each([
    ['profile without a credential', null, null],
    ['copied credential after sign-out', '{"signed_out":true}', 'copied-token'],
  ])('rejects a legacy %s', async (_label, shared, token) => {
    if (shared !== null) localStorage.setItem('vaidya_shared_auth_session_v1', shared);
    if (token !== null) sessionStorage.setItem('vaidya_access_token', token);
    sessionStorage.setItem('vaidya_dev_auth', '{"role":"clinic_admin"}');
    renderSession();
    await expectStatus('unauthenticated');
    expect(migratePortalSession).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBe(0);
  });

  it('rejects an expired migration and discards its credential', async () => {
    sessionStorage.setItem('vaidya_access_token', 'expired-token');
    renderSession();
    await expectStatus('unauthenticated');
    expect(migratePortalSession).toHaveBeenCalledOnce();
    expect(getPortalSessionId()).toBeNull();
    expect(sessionStorage.length).toBe(0);
  });

  it('uses the existing cookie instead of migrating stale web storage', async () => {
    sessionStorage.setItem('vaidya_access_token', 'older-token');
    vi.mocked(apiGet).mockResolvedValue(doctor);
    renderSession();
    await expectStatus('authenticated');
    expect(migratePortalSession).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBe(0);
  });

  it('fails closed when the returned session scope has no matching membership', async () => {
    vi.mocked(apiGet).mockResolvedValue({ ...doctor, clinics: [adminMembership] });
    renderSession();
    await expectStatus('unauthenticated');
    expect(getPortalSessionId()).toBeNull();
  });

  it('does not guess a clinic from multiple memberships without a server scope', async () => {
    const { session_clinic: _scope, ...unscoped } = doctor;
    vi.mocked(apiGet).mockResolvedValue(unscoped);
    renderSession();
    await expectStatus('unauthenticated');
  });

  it('refreshes on a cross-tab sign-out notification', async () => {
    vi.mocked(apiGet).mockResolvedValueOnce(admin);
    renderSession();
    await expectStatus('authenticated');
    localStorage.setItem(SESSION_REVISION_KEY, 'sign-out');
    fireEvent(window, new StorageEvent('storage', { key: SESSION_REVISION_KEY }));
    await expectStatus('unauthenticated');
    expect(getPortalSessionId()).toBeNull();
  });

  it('ignores an old identity response when the cross-tab event was missed', async () => {
    const pending = deferred<PortalSession>();
    vi.mocked(apiGet).mockReturnValueOnce(pending.promise).mockResolvedValueOnce(admin);
    renderSession();
    localStorage.setItem(SESSION_REVISION_KEY, 'replaced');
    await act(async () => pending.resolve(doctor));
    await expectStatus('authenticated');
    expect(screen.getByTestId('auth-user')).toHaveTextContent('Clinic Admin');
  });

  it('does not authenticate from legacy storage after an API failure', async () => {
    sessionStorage.setItem('vaidya_access_token', 'old-token');
    vi.mocked(apiGet).mockRejectedValue(
      new ApiRequestError({ code: 'INTERNAL_ERROR', message: 'API unavailable' }),
    );
    renderSession();
    await expectStatus('error');
    expect(screen.getByTestId('auth-user')).toHaveTextContent('no user');
    expect(screen.getByTestId('auth-error')).toHaveTextContent('API unavailable');
  });

  it('does not restore an old identity response after local sign-out', async () => {
    const pending = deferred<PortalSession>();
    vi.mocked(apiGet).mockReturnValueOnce(pending.promise);
    renderSession();
    const signal = vi.mocked(apiGet).mock.calls[0]?.[1];
    fireEvent.click(screen.getByRole('button', { name: 'Log out' }));
    await expectStatus('unauthenticated');
    expect(signal?.aborted).toBe(true);
    await act(async () => pending.resolve(doctor));
    await expectStatus('unauthenticated');
  });

  it('does not let a late unauthorized response clear a newer login', async () => {
    const pending = deferred<PortalSession>();
    vi.mocked(apiGet).mockReturnValueOnce(pending.promise);
    renderSession();
    fireEvent.click(screen.getByRole('button', { name: 'Establish session' }));
    await act(async () => pending.reject(unauthorized));
    await expectStatus('authenticated');
    expect(getPortalSessionId()).toBe(admin.session_id);
  });

  it('revalidates the cookie when a document is restored from the back-forward cache', async () => {
    vi.mocked(apiGet).mockResolvedValueOnce(admin);
    renderSession();
    await expectStatus('authenticated');
    const event = new Event('pageshow');
    Object.defineProperty(event, 'persisted', { value: true });
    fireEvent(window, event);
    await expectStatus('unauthenticated');
    expect(apiGet).toHaveBeenCalledTimes(2);
  });
});
