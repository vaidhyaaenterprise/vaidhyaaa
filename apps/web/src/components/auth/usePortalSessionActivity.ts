'use client';

import { useEffect } from 'react';
import { recordPortalSessionActivity } from '@/lib/api/auth';
import { ApiRequestError } from '@/lib/api/client';
import type { MeResponse } from '@/lib/api/types';
import { getAuthSessionVersion, getPortalSessionId } from '@/lib/portal-session';

const ACTIVITY_INTERVAL_MS = 30_000;
const MAX_ACTIVITY_DELAY_MS = 60_000;
const INPUT_EVENTS = ['pointerdown', 'keydown', 'wheel'] as const;

export function usePortalSessionActivity(session: MeResponse | null, refresh: () => Promise<void>) {
  useEffect(() => {
    const remainingMs = session?.session_expires_in_ms;
    if (remainingMs === undefined) return;
    const sessionId = getPortalSessionId();
    if (!sessionId) return;

    const version = getAuthSessionVersion();
    let disposed = false;
    let validating = false;
    let expiresAt = 0;
    let latestInputAt: number | undefined;
    let nextReportAt = 0;
    let expiryTimer: number | undefined;
    let reportTimer: number | undefined;

    const isCurrent = () =>
      !disposed && getPortalSessionId() === sessionId && getAuthSessionVersion() === version;

    const revalidate = () => {
      if (validating || !isCurrent()) return;
      validating = true;
      void refresh();
    };

    const checkExpiry = () => {
      window.clearTimeout(expiryTimer);
      const timeLeft = expiresAt - Date.now();
      if (timeLeft <= 0) revalidate();
      else expiryTimer = window.setTimeout(checkExpiry, timeLeft);
    };

    const setExpiry = (timeLeft: number) => {
      expiresAt = Math.max(expiresAt, Date.now() + timeLeft);
      checkExpiry();
    };

    const reportActivity = () => {
      window.clearTimeout(reportTimer);
      reportTimer = undefined;
      if (latestInputAt === undefined || !isCurrent()) return;
      const now = Date.now();
      const idleForMs = Math.max(0, now - latestInputAt);
      latestInputAt = undefined;
      if (idleForMs > MAX_ACTIVITY_DELAY_MS) return;

      nextReportAt = now + ACTIVITY_INTERVAL_MS;
      void recordPortalSessionActivity(idleForMs)
        .then((result) => {
          if (isCurrent()) setExpiry(result.session_expires_in_ms);
        })
        .catch((error: unknown) => {
          if (
            error instanceof ApiRequestError &&
            (error.apiError.code === 'UNAUTHORIZED' || error.apiError.code === 'FORBIDDEN')
          ) {
            revalidate();
          }
        });
    };

    const onInput = (event: Event) => {
      if (!event.isTrusted || document.hidden) return;
      latestInputAt = Date.now();
      const reportDelay = nextReportAt - latestInputAt;
      if (reportDelay <= 0) reportActivity();
      else reportTimer ??= window.setTimeout(reportActivity, reportDelay);
    };

    const onVisibilityChange = () => {
      if (document.hidden) reportActivity();
      else checkExpiry();
    };

    setExpiry(remainingMs);
    for (const event of INPUT_EVENTS) {
      window.addEventListener(event, onInput, { capture: true, passive: true });
    }
    window.addEventListener('focus', checkExpiry);
    window.addEventListener('pagehide', reportActivity);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      disposed = true;
      window.clearTimeout(expiryTimer);
      window.clearTimeout(reportTimer);
      for (const event of INPUT_EVENTS) window.removeEventListener(event, onInput, true);
      window.removeEventListener('focus', checkExpiry);
      window.removeEventListener('pagehide', reportActivity);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [session, refresh]);
}
