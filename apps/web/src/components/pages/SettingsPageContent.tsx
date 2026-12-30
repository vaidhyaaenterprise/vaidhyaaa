'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { PageHeader } from '@/components/layout/PageHeader';
import { AgentSettings } from '@/components/pages/settings/AgentSettings';
import { ClinicAccountSettings } from '@/components/pages/settings/ClinicAccountSettings';
import { NotificationSettings } from '@/components/pages/settings/NotificationSettings';
import { PersonalNotificationPreferences } from '@/components/pages/settings/PersonalNotificationPreferences';
import { PlatformSubscriptionManager } from '@/components/pages/settings/PlatformSubscriptionManager';
import { ErrorState, LoadingState } from '@/components/ui/StateViews';
import { useActiveClinicId } from '@/hooks/useActiveClinicId';
import { ApiRequestError } from '@/lib/api/client';
import {
  changeClinicSubscription,
  fetchClinicLanguages,
  fetchClinicSubscription,
  fetchClinicUsage,
  replaceClinicLanguages,
  requestClinicSubscriptionUpgrade,
} from '@/lib/api/clinic-subscription';
import {
  fetchClinicSettings,
  patchClinicSettings,
  requestClinicAgentNumber,
  subscribeClinicSettings,
  type ClinicSettingsResponse,
} from '@/lib/api/clinic-settings';
import type {
  AgentSettings as AgentSettingsType,
  AgentLanguage,
  SubscriptionPlan,
  PlatformSubscriptionChange,
} from '@/components/pages/settings/types';

function normalizeAgentLanguage(languageCode?: string | null): AgentLanguage {
  return languageCode === 'english' ? 'english' : 'ta_tanglish';
}

function mapSettingsToAgent(
  settings: ClinicSettingsResponse,
  language: AgentLanguage = 'ta_tanglish',
): AgentSettingsType {
  return {
    agentEnabled: settings.agent_enabled,
    agentLimitReached: settings.agent_limit_reached ?? false,
    agentPhoneNumber: settings.agent_phone_number ?? null,
    agentNumberRequired:
      settings.agent_number_required ?? (!settings.agent_phone_number && !settings.agent_enabled),
    agentNumberRequestedAt: settings.agent_number_requested_at ?? null,
    bookingMode: settings.booking_mode as AgentSettingsType['bookingMode'],
    language,
    bookingRulesConfirmed: settings.booking_rules_confirmed ?? false,
  };
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
  );
}

async function readOptional<T>(request: Promise<T>, fallback: T): Promise<T> {
  try {
    return await request;
  } catch (error) {
    if (isAbortError(error)) {
      throw error;
    }
    return fallback;
  }
}

type OptionalSettingsData = {
  subscriptionRow: Awaited<ReturnType<typeof fetchClinicSubscription>> | null;
  usageRow: Awaited<ReturnType<typeof fetchClinicUsage>> | null;
};

async function loadOptionalSettingsData(clinicId: string, isAdmin: boolean, signal: AbortSignal) {
  const result: OptionalSettingsData = {
    subscriptionRow: null,
    usageRow: null,
  };
  const tasks: Array<() => Promise<void>> = isAdmin
    ? [
        async () => {
          result.subscriptionRow = await readOptional(
            fetchClinicSubscription(clinicId, signal),
            null,
          );
        },
        async () => {
          result.usageRow = await readOptional(fetchClinicUsage(clinicId, signal), null);
        },
      ]
    : [];

  // Keep optional reads behind the required settings request and cap their
  // concurrency. A worker starts the next read as soon as its current read
  // settles, avoiding both a serverless request burst and batch head-of-line
  // blocking while preserving the existing optional-data fallbacks.
  let nextTaskIndex = 0;
  const runWorker = async () => {
    while (nextTaskIndex < tasks.length) {
      const task = tasks[nextTaskIndex];
      nextTaskIndex += 1;
      await task?.();
    }
  };
  await Promise.all([runWorker(), runWorker()]);

  return result;
}

const DEFAULT_SUBSCRIPTION: SubscriptionPlan = {
  planKey: 'pilot',
  planName: 'Pilot',
  status: 'manual_free',
  includedVoiceMinutes: 500,
  usedVoiceMinutes: 0,
  maxConcurrentCalls: 3,
  recordingRetentionDays: 10,
  transcriptRetentionDays: 30,
};

export function SettingsPageContent() {
  const { effectiveRole, clinicRole } = useAuth();
  const clinicId = useActiveClinicId();
  const isAdmin = effectiveRole === 'admin';
  const isDoctor = effectiveRole === 'doctor';

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<{ message: string; requestId?: string } | null>(null);
  const [agentSettings, setAgentSettings] = useState<AgentSettingsType | null>(null);
  const [subscription, setSubscription] = useState<SubscriptionPlan | null>(null);
  const activeLoadControllerRef = useRef<AbortController | null>(null);
  const loadSequenceRef = useRef(0);
  const mountedRef = useRef(true);
  const activeClinicIdRef = useRef(clinicId);
  const postMutationReadAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      postMutationReadAbortRef.current?.abort();
      postMutationReadAbortRef.current = null;
    };
  }, []);

  useEffect(() => {
    activeClinicIdRef.current = clinicId;
    postMutationReadAbortRef.current?.abort();
    postMutationReadAbortRef.current = null;
  }, [clinicId]);

  useEffect(() => {
    if (!isAdmin || !clinicId) return;
    return subscribeClinicSettings((changedClinicId, saved) => {
      if (
        isAdmin &&
        changedClinicId === clinicId &&
        activeClinicIdRef.current === clinicId &&
        mountedRef.current
      ) {
        setAgentSettings((previous) =>
          previous ? mapSettingsToAgent(saved, previous.language) : previous,
        );
      }
    });
  }, [clinicId, isAdmin]);

  const waitingForNumber = Boolean(
    agentSettings?.agentNumberRequired && agentSettings.agentNumberRequestedAt,
  );
  useEffect(() => {
    if (!isAdmin || !clinicId || !waitingForNumber) return;
    const controller = new AbortController();
    const refreshNumber = () => {
      void fetchClinicSettings(clinicId, controller.signal)
        .then((saved) => {
          if (controller.signal.aborted || activeClinicIdRef.current !== clinicId) return;
          setAgentSettings((previous) =>
            previous?.agentNumberRequired
              ? {
                  ...previous,
                  agentPhoneNumber: saved.agent_phone_number ?? null,
                  agentNumberRequired: saved.agent_number_required ?? !saved.agent_phone_number,
                  agentNumberRequestedAt: saved.agent_number_requested_at ?? null,
                  bookingRulesConfirmed:
                    saved.booking_rules_confirmed ?? previous.bookingRulesConfirmed,
                }
              : previous,
          );
        })
        .catch(() => {
          // Keep the most recent state when a background refresh fails.
        });
    };
    const interval = window.setInterval(refreshNumber, 30_000);
    window.addEventListener('focus', refreshNumber);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshNumber);
    };
  }, [clinicId, isAdmin, waitingForNumber]);

  const loadSettings = useCallback(async () => {
    activeLoadControllerRef.current?.abort();
    const controller = new AbortController();
    activeLoadControllerRef.current = controller;
    const loadSequence = ++loadSequenceRef.current;
    const isCurrentLoad = () =>
      !controller.signal.aborted && loadSequence === loadSequenceRef.current;

    if (!clinicId) {
      if (isCurrentLoad()) {
        setAgentSettings(null);
        setSubscription(null);
        setLoading(false);
        activeLoadControllerRef.current = null;
      }
      return;
    }
    setLoading(true);
    setError(null);
    setAgentSettings(null);
    setSubscription(null);
    try {
      // Core settings are required. Give this read priority so an optional
      // request cannot consume the last available upstream/database capacity.
      // The shared API client already applies one bounded retry to GETs. Keep
      // one retry budget here so a persistent outage cannot multiply timeouts.
      const settings = isAdmin ? await fetchClinicSettings(clinicId, controller.signal) : null;

      if (!isCurrentLoad()) {
        return;
      }

      const languagesRow = isAdmin
        ? await readOptional(fetchClinicLanguages(clinicId, controller.signal), null)
        : null;

      if (!isCurrentLoad()) {
        return;
      }

      if (settings) {
        setAgentSettings(
          mapSettingsToAgent(settings, normalizeAgentLanguage(languagesRow?.default_language_code)),
        );
      }

      const { subscriptionRow, usageRow } = await loadOptionalSettingsData(
        clinicId,
        isAdmin,
        controller.signal,
      );

      if (!isCurrentLoad()) {
        return;
      }

      if (subscriptionRow) {
        setSubscription({
          planKey: subscriptionRow.plan_key,
          subscriptionPlan: subscriptionRow.subscription_plan ?? null,
          limits: subscriptionRow.limits ?? null,
          planName: subscriptionRow.plan_name,
          status: subscriptionRow.status as SubscriptionPlan['status'],
          includedVoiceMinutes: subscriptionRow.included_voice_minutes,
          usedVoiceMinutes: usageRow?.used_voice_minutes ?? 0,
          maxConcurrentCalls: subscriptionRow.max_concurrent_calls,
          recordingRetentionDays: subscriptionRow.recording_retention_days,
          transcriptRetentionDays: subscriptionRow.transcript_retention_days,
          ...(subscriptionRow.trial_end ? { trialEnd: subscriptionRow.trial_end } : {}),
          ...(subscriptionRow.notes ? { notes: subscriptionRow.notes } : {}),
        });
      }
    } catch (err) {
      if (!isCurrentLoad() || isAbortError(err)) {
        return;
      }
      const message =
        err instanceof ApiRequestError
          ? err.apiError.message
          : 'Failed to load clinic settings from the API.';
      const requestId = err instanceof ApiRequestError ? err.apiError.requestId : undefined;
      setError({ message, ...(requestId ? { requestId } : {}) });
    } finally {
      if (isCurrentLoad()) {
        setLoading(false);
        if (activeLoadControllerRef.current === controller) {
          activeLoadControllerRef.current = null;
        }
      }
    }
  }, [clinicId, isAdmin]);

  useEffect(() => {
    void loadSettings();
    return () => {
      activeLoadControllerRef.current?.abort();
      activeLoadControllerRef.current = null;
      loadSequenceRef.current += 1;
    };
  }, [loadSettings]);

  const handleUpdateAgentSettings = async (settings: Partial<AgentSettingsType>) => {
    if (!clinicId || !agentSettings) {
      return;
    }
    const targetClinicId = clinicId;
    const next = { ...agentSettings, ...settings };
    const patch: Partial<ClinicSettingsResponse> = {
      ...(next.agentEnabled !== agentSettings.agentEnabled
        ? { agent_enabled: next.agentEnabled }
        : {}),
      ...(next.bookingMode !== agentSettings.bookingMode ? { booking_mode: next.bookingMode } : {}),
    };
    const settingsChanged = Object.keys(patch).length > 0;
    let confirmed = agentSettings;
    if (settingsChanged) {
      const saved = await patchClinicSettings(targetClinicId, patch);
      confirmed = mapSettingsToAgent(saved, agentSettings.language);
      if (mountedRef.current && activeClinicIdRef.current === targetClinicId) {
        // The toggle may already have changed the live agent. Preserve the
        // acknowledged status even if the separate language save later fails.
        setAgentSettings(confirmed);
      }
    }

    if (!mountedRef.current || activeClinicIdRef.current !== targetClinicId) return;
    if (next.language !== agentSettings.language) {
      try {
        const savedLanguages = await replaceClinicLanguages(targetClinicId, {
          default_language_code: next.language,
          languages: [
            {
              language_code: 'ta_tanglish',
              enabled: true,
              is_default: next.language === 'ta_tanglish',
            },
            {
              language_code: 'english',
              enabled: true,
              is_default: next.language === 'english',
            },
          ],
        });
        if (mountedRef.current && activeClinicIdRef.current === targetClinicId) {
          setAgentSettings({
            ...confirmed,
            language: normalizeAgentLanguage(savedLanguages.default_language_code),
          });
        }
      } catch (error) {
        if (!settingsChanged) throw error;
        const message = error instanceof Error ? error.message : 'Please try again.';
        throw new Error(
          `Agent settings were saved, but the language could not be updated. ${message}`,
        );
      }
    }
  };

  const handlePlanChange = async (change: PlatformSubscriptionChange) => {
    if (!clinicId) {
      return;
    }
    const targetClinicId = clinicId;
    await changeClinicSubscription(targetClinicId, {
      plan_key: change.planKey,
      status: change.status,
      trial_end: change.trialEnd ?? null,
      notes: change.notes ?? null,
      ...(change.limits ? { limits: change.limits } : {}),
    });
    if (!mountedRef.current || activeClinicIdRef.current !== targetClinicId) {
      return;
    }
    postMutationReadAbortRef.current?.abort();
    const controller = new AbortController();
    postMutationReadAbortRef.current = controller;
    let saved: Awaited<ReturnType<typeof fetchClinicSubscription>>;
    try {
      saved = await fetchClinicSubscription(targetClinicId, controller.signal);
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error)) {
        return;
      }
      throw error;
    } finally {
      if (postMutationReadAbortRef.current === controller) {
        postMutationReadAbortRef.current = null;
      }
    }
    if (!mountedRef.current || activeClinicIdRef.current !== targetClinicId) {
      return;
    }
    setSubscription((previous) => ({
      planKey: saved.plan_key,
      subscriptionPlan: saved.subscription_plan ?? null,
      limits: saved.limits ?? null,
      planName: saved.plan_name,
      status: saved.status as SubscriptionPlan['status'],
      includedVoiceMinutes: saved.included_voice_minutes,
      usedVoiceMinutes: previous?.usedVoiceMinutes ?? 0,
      maxConcurrentCalls: saved.max_concurrent_calls,
      recordingRetentionDays: saved.recording_retention_days,
      transcriptRetentionDays: saved.transcript_retention_days,
      ...(saved.trial_end ? { trialEnd: saved.trial_end } : {}),
      ...(saved.notes ? { notes: saved.notes } : {}),
    }));
  };

  if (loading) {
    return (
      <LoadingState title="Loading settings" description="Fetching clinic settings from the API." />
    );
  }

  if (error) {
    return (
      <ErrorState
        title="Could not load settings"
        description={`${error.message}${error.requestId ? ` Reference ID: ${error.requestId}.` : ''}`}
      >
        <button
          type="button"
          onClick={() => void loadSettings()}
          className="rounded-xl bg-brand-700 px-4 py-2 text-sm font-bold text-white"
        >
          Retry
        </button>
      </ErrorState>
    );
  }

  return (
    <>
      <PageHeader
        title="Settings"
        description={
          isDoctor ? 'View clinic settings.' : 'Configure agent behavior and notifications.'
        }
        actions={
          clinicId && clinicRole?.role === 'clinic_admin' ? (
            <ClinicAccountSettings key={clinicId} clinicId={clinicId} />
          ) : undefined
        }
      />

      <div className="portal-card-grid gap-4">
        {!isAdmin && <PersonalNotificationPreferences />}
        {isAdmin && agentSettings && (
          <>
            <AgentSettings
              key={clinicId}
              settings={agentSettings}
              planName={subscription?.planName ?? null}
              onUpdateSettings={handleUpdateAgentSettings}
              onRequestNumber={async () => {
                if (!clinicId) return;
                const saved = await requestClinicAgentNumber(clinicId);
                if (mountedRef.current && activeClinicIdRef.current === clinicId) {
                  setAgentSettings((previous) =>
                    previous ? mapSettingsToAgent(saved, previous.language) : previous,
                  );
                }
              }}
              onRequestUpgrade={
                clinicId && clinicRole?.role === 'clinic_admin'
                  ? async (input) => {
                      await requestClinicSubscriptionUpgrade(clinicId, input);
                    }
                  : undefined
              }
            />
            <NotificationSettings>
              <PersonalNotificationPreferences embedded />
            </NotificationSettings>
          </>
        )}

        {isAdmin && (
          <PlatformSubscriptionManager
            subscription={subscription ?? DEFAULT_SUBSCRIPTION}
            onPlanChange={handlePlanChange}
          />
        )}
      </div>
    </>
  );
}
