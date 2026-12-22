'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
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

type AgentAction = 'pause' | 'request-number';

const actionClassName =
  'rounded-full bg-brand-700 px-3 py-1.5 text-center text-xs font-bold text-white hover:bg-brand-800 disabled:opacity-50';

function agentSnapshot(clinicId: string, settings: ClinicSettingsResponse) {
  return {
    clinicId,
    enabled: settings.agent_enabled,
    numberRequired:
      settings.agent_number_required ?? (!settings.agent_phone_number && !settings.agent_enabled),
    numberRequested: Boolean(settings.agent_number_requested_at),
  };
}

export function AgentToggle() {
  const { effectiveRole } = useAuth();
  const clinicId = useActiveClinicId();
  const isAdmin = canToggleAgent(effectiveRole);
  const [snapshot, setSnapshot] = useState<ReturnType<typeof agentSnapshot> | null>(null);
  const [loading, setLoading] = useState(true);
  const [pendingAction, setPendingAction] = useState<AgentAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [readAttempt, setReadAttempt] = useState(0);
  const mountedRef = useRef(true);
  const scopeRef = useRef({ clinicId, isAdmin });
  const pendingMutationRef = useRef<symbol | null>(null);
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
    setSnapshot(null);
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
    setLoading(true);
    const unsubscribe = subscribeClinicSettings((updatedClinicId, settings) => {
      if (updatedClinicId !== targetClinicId || !isCurrent()) return;
      receivedUpdate = true;
      controller.abort();
      setSnapshot(agentSnapshot(targetClinicId, settings));
      setLoading(false);
      setError(null);
    });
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
    return () => {
      current = false;
      controller.abort();
      unsubscribe();
    };
  }, [clinicId, isAdmin, readAttempt]);

  const saved = snapshot?.clinicId === clinicId ? snapshot : null;
  const enabled = saved?.enabled ?? false;
  const canRequestNumber = saved?.numberRequired && !saved.numberRequested && !enabled;
  const saving = pendingAction !== null;
  const handleAction = async (action: AgentAction) => {
    if (!isAdmin || !clinicId || !saved || loading || pendingMutationRef.current) return;
    if (action === 'request-number' ? !canRequestNumber : !enabled) return;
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
          : await patchClinicSettings(targetClinicId, { agent_enabled: false });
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
            type="button"
            disabled={saving}
            onClick={() => void handleAction('request-number')}
            className={actionClassName}
          >
            {saving ? 'Submitting…' : 'Request agent number'}
          </button>
        ) : saved && !enabled && !saving && !loading ? (
          <Link href="/settings#agent-settings" className={actionClassName}>
            {saved.numberRequired ? 'Agent settings' : 'Enable in settings'}
          </Link>
        ) : (
          <button
            type="button"
            role="switch"
            aria-label="AI Voice Agent"
            aria-checked={enabled}
            disabled={!clinicId || !saved || loading || saving}
            onClick={() => void handleAction('pause')}
            className={`relative h-[26px] w-[46px] rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
              enabled ? 'bg-brand-700' : 'bg-slate-400'
            }`}
            title="Pause AI voice agent"
          >
            <span
              className={`absolute top-[3px] h-5 w-5 rounded-full bg-white shadow-sm ${
                enabled ? 'right-[3px]' : 'left-[3px]'
              }`}
            />
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="max-w-md text-xs font-semibold text-red-600">
          {error}
        </p>
      )}
      {clinicId && !loading && !saved && (
        <button
          type="button"
          onClick={() => setReadAttempt((attempt) => attempt + 1)}
          className="text-xs font-bold text-brand-700 underline hover:text-brand-800"
        >
          Retry voice agent status
        </button>
      )}
    </div>
  );
}
