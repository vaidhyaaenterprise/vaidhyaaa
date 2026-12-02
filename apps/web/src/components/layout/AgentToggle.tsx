'use client';

import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { useActiveClinicId } from '@/hooks/useActiveClinicId';
import {
  fetchClinicSettings,
  patchClinicSettings,
  subscribeClinicSettings,
} from '@/lib/api/clinic-settings';
import { formatAgentActivationError } from '@/lib/agent-activation';
import { canToggleAgent } from '@/lib/navigation';

type AgentSnapshot = { clinicId: string; enabled: boolean };

export function AgentToggle() {
  const { effectiveRole } = useAuth();
  const clinicId = useActiveClinicId();
  const isAdmin = canToggleAgent(effectiveRole);
  const [snapshot, setSnapshot] = useState<AgentSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [pendingEnabled, setPendingEnabled] = useState<boolean | null>(null);
  const saving = pendingEnabled !== null;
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
    setPendingEnabled(null);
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
      setSnapshot({ clinicId: targetClinicId, enabled: settings.agent_enabled });
      setLoading(false);
      setError(null);
    });
    void fetchClinicSettings(targetClinicId, controller.signal)
      .then((settings) => {
        if (!isCurrent() || receivedUpdate) return;
        setSnapshot({ clinicId: targetClinicId, enabled: settings.agent_enabled });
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
  const handleToggle = async () => {
    if (!isAdmin || !clinicId || !saved || loading || pendingMutationRef.current) return;
    const targetClinicId = clinicId;
    const token = Symbol('agent-change');
    const nextEnabled = !saved.enabled;
    pendingMutationRef.current = token;
    const isCurrent = () =>
      mountedRef.current &&
      pendingMutationRef.current === token &&
      scopeRef.current.isAdmin &&
      scopeRef.current.clinicId === targetClinicId;
    setPendingEnabled(nextEnabled);
    setError(null);
    try {
      const settings = await patchClinicSettings(targetClinicId, { agent_enabled: nextEnabled });
      if (isCurrent()) {
        setSnapshot({ clinicId: targetClinicId, enabled: settings.agent_enabled });
      }
    } catch (cause) {
      if (isCurrent()) setError(formatAgentActivationError(cause));
    } finally {
      if (isCurrent()) {
        pendingMutationRef.current = null;
        setPendingEnabled(null);
      }
    }
  };

  if (!isAdmin) return null;

  const status = !clinicId
    ? 'Select a clinic'
    : saving
      ? pendingEnabled
        ? 'Enabling…'
        : 'Pausing…'
      : loading
        ? 'Loading…'
        : !saved
          ? 'Unavailable'
          : enabled
            ? 'Active'
            : 'Inactive';

  return (
    <div className="flex flex-col items-start gap-2">
      <div
        className={`flex items-center gap-3 rounded-full border-2 px-4 py-2.5 ${
          enabled ? 'border-emerald-300 bg-emerald-50' : 'border-slate-300 bg-slate-100'
        }`}
        aria-label="AI Voice Agent status"
        aria-busy={loading || saving}
      >
        <span
          className={`h-2.5 w-2.5 rounded-full ${enabled ? 'bg-emerald-600' : 'bg-slate-400'}`}
        />
        <div className="mr-2">
          <p className="text-sm font-bold text-slate-900">AI Voice Agent</p>
          <p
            className={`text-xs font-bold ${enabled ? 'text-emerald-700' : 'text-slate-500'}`}
            aria-live="polite"
          >
            {status}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-label="AI Voice Agent"
          aria-checked={enabled}
          disabled={!clinicId || !saved || loading || saving}
          onClick={() => void handleToggle()}
          className={`relative h-[26px] w-[46px] rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
            enabled ? 'bg-emerald-600' : 'bg-slate-400'
          }`}
          title={enabled ? 'Pause AI voice agent' : 'Enable AI voice agent'}
        >
          <span
            className={`absolute top-[3px] h-5 w-5 rounded-full bg-white shadow-sm ${
              enabled ? 'right-[3px]' : 'left-[3px]'
            }`}
          />
        </button>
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
          className="text-xs font-bold text-teal-700 underline hover:text-teal-800"
        >
          Retry voice agent status
        </button>
      )}
    </div>
  );
}
