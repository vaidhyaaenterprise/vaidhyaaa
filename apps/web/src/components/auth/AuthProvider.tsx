'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { migratePortalSession } from '@/lib/api/auth';
import { ApiRequestError, apiGet } from '@/lib/api/client';
import type { MeResponse, PortalSession } from '@/lib/api/types';
import {
  collectLegacyPortalSession,
  getAuthSessionVersion,
  publishPortalSessionChange,
  SESSION_REVISION_KEY,
  setPortalSessionId,
  takeLegacyPortalToken,
  updateBrowserSession,
} from '@/lib/portal-session';
import { resolveEffectiveRole, type EffectiveRole } from '@/lib/navigation';
import { usePortalSessionActivity } from './usePortalSessionActivity';

type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'inactive' | 'error';
type AuthContextValue = {
  status: AuthStatus;
  me: MeResponse | null;
  effectiveRole: EffectiveRole;
  clinicRole: MeResponse['clinics'][number] | null;
  error: string | null;
  errorCode: string | null;
  refresh: () => Promise<void>;
  establishSession: (session: PortalSession) => void;
};

const AUTH_REVALIDATE_EVENT = 'vaidhyaa:revalidate-session';
const AuthContext = createContext<AuthContextValue | null>(null);

function selectedMembership(session: PortalSession) {
  const profiles = session.clinics.filter(
    (row) => row.active && (row.role !== 'doctor' || Boolean(row.doctor_id)),
  );
  const scope = session.session_clinic;
  return scope
    ? (profiles.find((row) => row.clinic_id === scope.clinic_id && row.role === scope.role) ?? null)
    : profiles.length === 1
      ? profiles[0]!
      : null;
}

function isValidSession(session: PortalSession): boolean {
  return Boolean(
    session.session_id &&
    (session.user.platform_role === 'platform_admin' ||
      (!session.user.platform_role && selectedMembership(session))),
  );
}

function isSignedOut(error: unknown): boolean {
  return (
    error instanceof ApiRequestError &&
    (error.apiError.code === 'UNAUTHORIZED' || error.apiError.code === 'FORBIDDEN')
  );
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [me, setMe] = useState<PortalSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const sequenceRef = useRef(0);
  const requestRef = useRef<AbortController | null>(null);
  const versionRef = useRef(0);

  const invalidateRequest = useCallback(() => {
    sequenceRef.current += 1;
    requestRef.current?.abort();
    requestRef.current = null;
  }, []);

  const applySession = useCallback((session: PortalSession | null, announce = false) => {
    const id = session?.session_id ?? null;
    if (announce) publishPortalSessionChange(id);
    else setPortalSessionId(id);
    versionRef.current = getAuthSessionVersion();
    setMe(session);
    setError(null);
    setErrorCode(null);
    setStatus(!session ? 'unauthenticated' : session.user.active ? 'authenticated' : 'inactive');
  }, []);

  const loadMe = useCallback(async () => {
    invalidateRequest();
    const sequence = sequenceRef.current;
    setStatus('loading');
    setMe(null);
    setError(null);
    setErrorCode(null);
    collectLegacyPortalSession();
    const version = getAuthSessionVersion();
    versionRef.current = version;
    const controller = new AbortController();
    requestRef.current = controller;
    const isCurrent = () => {
      if (!mountedRef.current || controller.signal.aborted || sequenceRef.current !== sequence)
        return false;
      if (getAuthSessionVersion() !== version) {
        window.dispatchEvent(new Event(AUTH_REVALIDATE_EVENT));
        return false;
      }
      return true;
    };
    try {
      let response: PortalSession;
      let migrated = false;
      try {
        response = await apiGet<PortalSession>('/v1/me', controller.signal);
      } catch (failure) {
        if (!isCurrent()) return;
        const token = isSignedOut(failure) ? takeLegacyPortalToken() : null;
        if (!token) throw failure;
        response = await updateBrowserSession(() => {
          if (!isCurrent()) throw new DOMException('The session changed.', 'AbortError');
          return migratePortalSession(token, controller.signal);
        });
        migrated = true;
      }
      if (!isCurrent()) return;
      takeLegacyPortalToken();
      applySession(isValidSession(response) ? response : null, migrated);
    } catch (failure) {
      if (!isCurrent()) return;
      if (isSignedOut(failure)) {
        takeLegacyPortalToken();
        applySession(null);
        return;
      }
      if (failure instanceof ApiRequestError) {
        setError(failure.apiError.message);
        setErrorCode(failure.apiError.code);
      } else {
        setError('Unable to reach the API. Please check your connection and try again.');
        setErrorCode('INTERNAL_ERROR');
      }
      setStatus('error');
    } finally {
      if (requestRef.current === controller) requestRef.current = null;
    }
  }, [applySession, invalidateRequest]);

  const establishSession = useCallback(
    (session: PortalSession) => {
      if (!isValidSession(session)) {
        throw new Error('The login session does not match this account. Please sign in again.');
      }
      invalidateRequest();
      takeLegacyPortalToken();
      applySession(session, true);
    },
    [applySession, invalidateRequest],
  );

  useEffect(() => {
    mountedRef.current = true;
    const onChange = () => {
      void loadMe();
    };
    const onPageHide = () => {
      invalidateRequest();
      setMe(null);
      setStatus('loading');
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) void loadMe();
    };
    const onFocus = () => {
      if (getAuthSessionVersion() !== versionRef.current) void loadMe();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === SESSION_REVISION_KEY) void loadMe();
    };
    window.addEventListener(AUTH_REVALIDATE_EVENT, onChange);
    window.addEventListener('storage', onStorage);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('focus', onFocus);
    void loadMe();
    return () => {
      mountedRef.current = false;
      invalidateRequest();
      window.removeEventListener(AUTH_REVALIDATE_EVENT, onChange);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('focus', onFocus);
    };
  }, [loadMe, invalidateRequest]);

  usePortalSessionActivity(status === 'authenticated' ? me : null, loadMe);

  const clinicRole = useMemo(() => (me ? selectedMembership(me) : null), [me]);
  const effectiveRole = resolveEffectiveRole({
    platformRole: me?.user.platform_role ?? null,
    clinicRole: clinicRole?.role ?? null,
  });
  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      me,
      effectiveRole,
      clinicRole,
      error,
      errorCode,
      refresh: loadMe,
      establishSession,
    }),
    [status, me, effectiveRole, clinicRole, error, errorCode, loadMe, establishSession],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}
