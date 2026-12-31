'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { ClinicDailyVoiceUsageResponse } from '@vaidya/shared';

import { refreshClinicSettings } from '@/lib/api/clinic-settings';
import { fetchTodayVoiceUsage } from '@/lib/api/clinic-subscription';

const USAGE_REFRESH_MS = 60_000;
const INITIAL_USAGE_RECHECK_MS = 4_000;
const minuteFormatter = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
const cardClass = 'w-40 min-w-0 max-w-full rounded-xl border border-brand-200 bg-white px-3 py-1.5';

function formatMinutes(seconds: number, roundWhole = Math.round): string {
  const minutes = seconds / 60;
  if (minutes > 0 && minutes < 0.005) return '<0.01';
  return minuteFormatter.format(minutes >= 1 ? roundWhole(minutes) : minutes);
}

export function VoiceMinutesBalance({
  clinicId,
  initialUsage,
  onUsageChange,
}: {
  clinicId: string;
  initialUsage?: ClinicDailyVoiceUsageResponse | null | undefined;
  onUsageChange?: (status: {
    clinicId: string;
    usage: ClinicDailyVoiceUsageResponse | null;
    reached: boolean | undefined;
  }) => void;
}) {
  const [snapshot, setSnapshot] = useState<{
    clinicId: string;
    usage: ClinicDailyVoiceUsageResponse | null;
    failed: boolean;
    limitReached: boolean | undefined;
  } | null>(() =>
    initialUsage === undefined
      ? null
      : {
          clinicId,
          usage: initialUsage,
          failed: false,
          limitReached: initialUsage?.agent_limit_reached,
        },
  );

  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    let resetTimer: number | undefined;
    let pendingUsageTimer: number | undefined;
    let quickChecks = 0;
    let limitReached = initialUsage?.agent_limit_reached;

    function clearExpiredUsage() {
      setSnapshot((current) =>
        current?.clinicId === clinicId ? { ...current, usage: null } : current,
      );
    }

    function showUsage(usage: ClinicDailyVoiceUsageResponse | null, requestedAt: number) {
      window.clearTimeout(resetTimer);
      window.clearTimeout(pendingUsageTimer);
      if (usage) {
        const resetAt = Date.parse(usage.reset_at);
        const delay = resetAt - Date.now();
        if (delay <= 0) {
          clearExpiredUsage();
          // An in-flight request can finish on the following day.
          if (resetAt > requestedAt) resetTimer = window.setTimeout(refresh, 0);
          return;
        }
        resetTimer = window.setTimeout(() => {
          clearExpiredUsage();
          quickChecks = 0;
          void refresh();
        }, delay);
        if (usage.synced_at === null && !usage.agent_limit_reached && quickChecks < 2) {
          quickChecks += 1;
          pendingUsageTimer = window.setTimeout(refresh, INITIAL_USAGE_RECHECK_MS);
        }
      }

      limitReached = usage?.agent_limit_reached;
      setSnapshot({ clinicId, usage, failed: false, limitReached });
    }

    async function refresh() {
      if (pending || controller.signal.aborted || document.visibilityState === 'hidden') return;
      pending = true;
      const requestedAt = Date.now();
      try {
        const usage = await fetchTodayVoiceUsage(clinicId, controller.signal);
        if (controller.signal.aborted) return;

        if (limitReached && !usage?.agent_limit_reached) {
          // The background pause may have changed the switch since Home last read settings.
          await refreshClinicSettings(clinicId, controller.signal);
          if (controller.signal.aborted) return;
        }
        showUsage(usage, requestedAt);
      } catch {
        if (controller.signal.aborted) return;
        setSnapshot((current) =>
          current?.clinicId === clinicId &&
          current.usage &&
          Date.parse(current.usage.reset_at) > Date.now()
            ? current
            : { clinicId, usage: null, failed: true, limitReached },
        );
      } finally {
        pending = false;
      }
    }

    if (
      initialUsage === undefined ||
      (initialUsage && Date.parse(initialUsage.reset_at) <= Date.now())
    ) {
      void refresh();
    } else {
      showUsage(initialUsage, Date.now());
    }
    const interval = window.setInterval(refresh, USAGE_REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      window.clearTimeout(resetTimer);
      window.clearTimeout(pendingUsageTimer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [clinicId, initialUsage]);

  const current = snapshot?.clinicId === clinicId ? snapshot : null;
  const usage = current?.usage ?? null;
  const limitReached = current?.limitReached;
  useEffect(() => {
    onUsageChange?.({ clinicId, usage, reached: limitReached });
  }, [clinicId, limitReached, onUsageChange, usage]);
  if (!usage) {
    return current?.failed ? (
      <div role="status" className={cardClass}>
        <p className="text-xs font-semibold text-slate-600">AI call minutes</p>
        <p className="text-xs text-slate-600">Temporarily unavailable</p>
      </div>
    ) : null;
  }

  const limitSeconds = usage.included_voice_minutes * 60;
  const remainingSeconds = Math.max(0, limitSeconds - usage.used_voice_seconds);
  const usedMinutes = formatMinutes(usage.used_voice_seconds);
  if (remainingSeconds === 0) {
    return (
      <div className="flex min-w-0 max-w-full flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-brand-200 bg-white px-3 py-2">
        <div role="status" className="min-w-0">
          <p className="text-xs font-bold text-slate-900">
            Daily limit reached · {usedMinutes} min used
          </p>
          <p className="text-xs text-slate-600">Get back to answering patient calls.</p>
        </div>
        <Link
          href="/settings#agent-settings"
          className="rounded-xl bg-brand-700 px-3 py-2 text-xs font-bold text-white hover:bg-brand-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600"
        >
          Upgrade plan <span aria-hidden="true">→</span>
        </Link>
      </div>
    );
  }

  if (usage.synced_at === null) {
    return (
      <div role="status" className={cardClass}>
        <p className="truncate text-xs font-semibold text-slate-600" title={usage.plan_name}>
          {usage.plan_name}
        </p>
        <p className="text-sm font-extrabold text-brand-800">Checking usage…</p>
        <p className="text-xs text-slate-600">{usage.included_voice_minutes} min daily allowance</p>
      </div>
    );
  }

  const remainingMinutes = formatMinutes(remainingSeconds, Math.floor);
  const remainingPercent = (remainingSeconds / limitSeconds) * 100;

  return (
    <div role="status" className={cardClass}>
      <p className="truncate text-xs font-semibold text-slate-600" title={usage.plan_name}>
        {usage.plan_name}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <p className="text-sm font-extrabold tabular-nums text-brand-800">
          {remainingMinutes} min left
        </p>
        <div aria-hidden="true" className="h-1 w-10 rounded-full bg-brand-100">
          <div
            className="h-full rounded-full bg-brand-600"
            style={{ width: `${remainingPercent}%` }}
          />
        </div>
      </div>
      <p className="text-xs tabular-nums text-slate-600">
        {usedMinutes} of {minuteFormatter.format(usage.included_voice_minutes)} min used today
      </p>
    </div>
  );
}
