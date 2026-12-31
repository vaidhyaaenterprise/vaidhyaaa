'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { useActiveClinicId } from '@/hooks/useActiveClinicId';
import {
  fetchClinicSettings,
  patchClinicSettings,
  requestClinicAgentNumber,
  subscribeClinicSettings,
  type ClinicSettingsResponse,
} from '@/lib/api/clinic-settings';
import { formatAgentActivationError } from '@/lib/agent-activation';
import { canToggleAgent } from '@/lib/navigation';

type AgentAction = 'enable' | 'pause' | 'request-number';
type SetupStatus = 'loading' | 'complete' | 'incomplete' | 'error';

const actionClassName =
  'rounded-full bg-brand-700 px-3 py-1.5 text-center text-xs font-bold text-white hover:bg-brand-800 disabled:opacity-50';

function agentSnapshot(clinicId: string, settings: ClinicSettingsResponse) {
  return {
    clinicId,
    enabled: settings.agent_enabled,
    limitReached: settings.agent_limit_reached,
    numberRequired:
      settings.agent_number_required ?? (!settings.agent_phone_number && !settings.agent_enabled),
    numberRequested: Boolean(settings.agent_number_requested_at),
  };
}

export function AgentToggle({
  setupStatus,
  onRetrySetup,
  agentLimitReached,
  initialSettings,
}: {
  setupStatus: SetupStatus;
  onRetrySetup?: () => void;
  agentLimitReached?: boolean | undefined;
  initialSettings?: ClinicSettingsResponse | undefined;
}) {
  const { effectiveRole } = useAuth();
  const clinicId = useActiveClinicId();
  const isAdmin = canToggleAgent(effectiveRole);
  const initial = clinicId && initialSettings?.clinic_id === clinicId ? initialSettings : null;
  const [snapshot, setSnapshot] = useState<ReturnType<typeof agentSnapshot> | null>(() =>
    initial ? agentSnapshot(initial.clinic_id, initial) : null,
  );
  const [loading, setLoading] = useState(!initial);
  const [pendingAction, setPendingAction] = useState<AgentAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [readAttempt, setReadAttempt] = useState(0);
  const actionButtonRef = useRef<HTMLButtonElement>(null);
  const mountedRef = useRef(true);
  const scopeRef = useRef({ clinicId, isAdmin });
  const pendingMutationRef = useRef<symbol | null>(null);
  const setupMessageId = useId();
  const errorMessageId = useId();
  scopeRef.current = { clinicId, isAdmin };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      pendingMutationRef.current = null;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    let receivedUpdate = false;
    pendingMutationRef.current = null;
    const prefetched = readAttempt === 0 ? initial : null;
    setSnapshot(prefetched ? agentSnapshot(prefetched.clinic_id, prefetched) : null);
    setPendingAction(null);
    setError(null);
    if (!isAdmin || !clinicId) {
      setLoading(false);
      return () => controller.abort();
    }
    const targetClinicId = clinicId;
    const isCurrent = () =>
      current &&
      mountedRef.current &&
      scopeRef.current.isAdmin &&
      scopeRef.current.clinicId === targetClinicId;
    setLoading(!prefetched);
    const unsubscribe = subscribeClinicSettings((updatedClinicId, settings) => {
      if (updatedClinicId !== targetClinicId || !isCurrent()) return;
      receivedUpdate = true;
      controller.abort();
      setSnapshot(agentSnapshot(targetClinicId, settings));
      setLoading(false);
      setError(null);
    });
    if (!prefetched) {
      void fetchClinicSettings(targetClinicId, controller.signal)
        .then((settings) => {
          if (!isCurrent() || receivedUpdate) return;
          setSnapshot(agentSnapshot(targetClinicId, settings));
        })
        .catch((cause: unknown) => {
          if (!isCurrent() || receivedUpdate || controller.signal.aborted) return;
          setError(`Could not load voice agent status. ${formatAgentActivationError(cause)}`);
        })
        .finally(() => {
          if (isCurrent() && !receivedUpdate) setLoading(false);
        });
    }
    return () => {
      current = false;
      controller.abort();
      unsubscribe();
    };
  }, [clinicId, initial, isAdmin, readAttempt]);

  const saved = snapshot?.clinicId === clinicId ? snapshot : null;
  const limitReached = agentLimitReached ?? saved?.limitReached ?? false;
  const enabled = !limitReached && (saved?.enabled ?? false);
  const canRequestNumber =
    !limitReached && saved?.numberRequired && !saved.numberRequested && !enabled;
  const waitingForNumber = Boolean(
    !limitReached && saved?.numberRequired && saved.numberRequested && !enabled,
  );
  const needsActivation = Boolean(!limitReached && saved && !enabled && !saved.numberRequired);
  const canEnable = needsActivation && setupStatus === 'complete';
  const saving = pendingAction !== null;

  useEffect(() => {
    if (!isAdmin || !clinicId || !waitingForNumber) return;
    const controller = new AbortController();
    const refreshNumber = async () => {
      try {
        const settings = await fetchClinicSettings(clinicId, controller.signal);
        if (
          controller.signal.aborted ||
          scopeRef.current.clinicId !== clinicId ||
          !scopeRef.current.isAdmin
        )
          return;
        setSnapshot((previous) =>
          previous?.clinicId === clinicId && previous.numberRequired && previous.numberRequested
            ? agentSnapshot(clinicId, settings)
            : previous,
        );
      } catch {
        // Keep the request state visible and try again on the next refresh.
      }
    };
    window.addEventListener('focus', refreshNumber);
    const interval = window.setInterval(refreshNumber, 30_000);
    return () => {
      controller.abort();
      window.removeEventListener('focus', refreshNumber);
      window.clearInterval(interval);
    };
  }, [clinicId, isAdmin, waitingForNumber]);

  const handleAction = async (action: AgentAction) => {
    if (!isAdmin || !clinicId || !saved || loading || pendingMutationRef.current) return;
    if (action === 'request-number' && !canRequestNumber) return;
    if (action === 'enable' && !canEnable) return;
    if (action === 'pause' && !enabled) return;
    const targetClinicId = clinicId;
    const token = Symbol('agent-change');
    pendingMutationRef.current = token;
    const isCurrent = () =>
      mountedRef.current &&
      pendingMutationRef.current === token &&
      scopeRef.current.isAdmin &&
      scopeRef.current.clinicId === targetClinicId;
    setPendingAction(action);
    setError(null);
    try {
      const settings =
        action === 'request-number'
          ? await requestClinicAgentNumber(targetClinicId)
          : await patchClinicSettings(targetClinicId, { agent_enabled: action === 'enable' });
      if (isCurrent()) {
        setSnapshot(agentSnapshot(targetClinicId, settings));
      }
    } catch (cause) {
      if (isCurrent()) setError(formatAgentActivationError(cause));
    } finally {
      if (isCurrent()) {
        pendingMutationRef.current = null;
        setPendingAction(null);
      }
    }
  };

  if (!isAdmin) return null;

  const status = !clinicId
    ? 'Select a clinic'
    : limitReached
      ? 'Daily limit reached'
      : pendingAction === 'enable'
        ? 'Enabling…'
        : pendingAction === 'pause'
          ? 'Pausing…'
          : loading
            ? 'Loading…'
            : !saved
              ? 'Unavailable'
              : enabled
                ? 'Active'
                : saved.numberRequired
                  ? saved.numberRequested
                    ? 'Number requested'
                    : 'Agent number needed'
                  : 'Inactive';
  const showSetupMessage = needsActivation && !loading && !saving && setupStatus !== 'complete';
  const canRetryStatus = Boolean(clinicId && !loading && !saved);

  return (
    <div className="flex flex-col items-start gap-2">
      <div
        className={`flex items-center gap-3 rounded-full border-2 px-4 py-2.5 ${
          enabled ? 'border-brand-300 bg-brand-50' : 'border-slate-300 bg-slate-100'
        }`}
        aria-label="AI Voice Agent status"
        aria-busy={loading || saving}
      >
        <span className={`h-2.5 w-2.5 rounded-full ${enabled ? 'bg-brand-700' : 'bg-slate-400'}`} />
        <div className="mr-2">
          <p className="text-sm font-bold text-slate-900">AI Voice Agent</p>
          <p
            className={`text-xs font-bold ${enabled ? 'text-brand-800' : 'text-slate-500'}`}
            aria-live="polite"
          >
            {status}
          </p>
        </div>
        {canRequestNumber || pendingAction === 'request-number' ? (
          <button
            ref={actionButtonRef}
            type="button"
            aria-describedby={error ? errorMessageId : undefined}
            disabled={saving}
            onClick={() => void handleAction('request-number')}
            className={actionClassName}
          >
            {saving ? 'Submitting…' : 'Request agent number'}
          </button>
        ) : waitingForNumber && !saving && !loading ? (
          <Link href="/settings#agent-settings" className={actionClassName}>
            Agent settings
          </Link>
        ) : (
          <button
            ref={actionButtonRef}
            type="button"
            role="switch"
            aria-label="AI Voice Agent"
            aria-checked={enabled}
            aria-describedby={
              error ? errorMessageId : showSetupMessage ? setupMessageId : undefined
            }
            disabled={
              limitReached || !clinicId || !saved || loading || saving || (!enabled && !canEnable)
            }
            onClick={() => void handleAction(enabled ? 'pause' : 'enable')}
            className={`relative h-[26px] w-[46px] rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
              enabled ? 'bg-brand-700' : 'bg-slate-400'
            }`}
            title={
              limitReached
                ? 'Upgrade your plan to enable the AI Voice Agent'
                : enabled
                  ? 'Pause AI voice agent'
                  : 'Enable AI voice agent'
            }
          >
            <span
              className={`absolute top-[3px] h-5 w-5 rounded-full bg-white shadow-sm ${
                enabled ? 'right-[3px]' : 'left-[3px]'
              }`}
            />
          </button>
        )}
      </div>
      {showSetupMessage && (
        <p
          id={setupMessageId}
          className="max-w-xs text-xs font-semibold text-slate-600"
          role="status"
        >
          {setupStatus === 'incomplete'
            ? 'Complete the setup steps below to enable the voice agent.'
            : setupStatus === 'error'
              ? 'Could not check clinic setup.'
              : 'Checking clinic setup…'}
          {setupStatus === 'error' && onRetrySetup && (
            <button
              type="button"
              onClick={onRetrySetup}
              className="ml-2 font-bold text-brand-700 underline"
            >
              Retry
            </button>
          )}
        </p>
      )}
      {/* The Home action row anchors feedback below both controls when they wrap. */}
      {(error || canRetryStatus) && (
        <div className="absolute inset-x-0 top-full z-10 mt-2 max-w-md rounded-xl border border-red-200 bg-white px-3 py-2.5 text-xs shadow-card">
          <div className="flex items-start gap-3">
            {error && (
              <p
                id={errorMessageId}
                role="alert"
                className="min-w-0 flex-1 break-words font-semibold text-red-700"
              >
                {error}
              </p>
            )}
            {!canRetryStatus && (
              <button
                type="button"
                aria-label="Dismiss voice agent error"
                onClick={() => {
                  setError(null);
                  actionButtonRef.current?.focus();
                }}
                className="font-bold text-slate-600 hover:text-slate-900 hover:underline"
              >
                Dismiss
              </button>
            )}
          </div>
          {canRetryStatus && (
            <button
              type="button"
              onClick={() => setReadAttempt((attempt) => attempt + 1)}
              className="mt-2 font-bold text-brand-700 underline hover:text-brand-800"
            >
              Retry voice agent status
            </button>
          )}
        </div>
      )}
    </div>
  );
}
