'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { ClinicSubscriptionUpgradeRequest } from '@vaidya/shared';
import { useAuth } from '@/components/auth/AuthProvider';
import { formatAgentActivationError } from '@/lib/agent-activation';
import { AgentSubscriptionSettings } from './AgentSubscriptionSettings';
import type { AgentLanguage, AgentSettings, BookingMode } from './types';

function languageLabel(language: AgentLanguage): string {
  return language === 'english' ? 'English' : 'Tanglish';
}

interface AgentSettingsProps {
  settings: AgentSettings;
  planName: string | null;
  onUpdateSettings: (settings: Partial<AgentSettings>) => Promise<void>;
  onRequestNumber: () => Promise<void>;
  onRequestUpgrade?: ((input: ClinicSubscriptionUpgradeRequest) => Promise<void>) | undefined;
}

export function AgentSettings({
  settings,
  planName,
  onUpdateSettings,
  onRequestNumber,
  onRequestUpgrade,
}: AgentSettingsProps) {
  const { effectiveRole } = useAuth();
  const isAdmin = effectiveRole === 'admin';
  const bookingRulesRequired = !settings.bookingRulesConfirmed && !settings.agentEnabled;
  const agentStatus = settings.agentLimitReached
    ? 'Daily limit reached'
    : settings.agentEnabled
      ? 'Active'
      : 'Inactive';

  const [isEditing, setIsEditing] = useState(false);
  const [tempSettings, setTempSettings] = useState<AgentSettings>(settings);
  const [saving, setSaving] = useState(false);
  const saveInProgress = useRef(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [requestError, setRequestError] = useState<string | null>(null);
  const requestInProgress = useRef(false);
  const sectionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (window.location.hash === '#agent-settings') {
      sectionRef.current?.scrollIntoView?.({ block: 'start' });
    }
  }, []);

  const handleRequestNumber = async () => {
    if (requestInProgress.current || settings.agentNumberRequestedAt) return;
    requestInProgress.current = true;
    setRequesting(true);
    setRequestError(null);
    try {
      await onRequestNumber();
    } catch (error) {
      setRequestError(formatAgentActivationError(error));
    } finally {
      requestInProgress.current = false;
      setRequesting(false);
    }
  };

  const handleEdit = () => {
    if (saveInProgress.current) return;
    setTempSettings(settings);
    setSaveError(null);
    setIsEditing(true);
  };

  const handleCancel = () => {
    if (saveInProgress.current) return;
    setIsEditing(false);
    setTempSettings(settings);
    setSaveError(null);
  };

  const handleSave = async () => {
    if (saveInProgress.current) return;
    saveInProgress.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      await onUpdateSettings(tempSettings);
      setIsEditing(false);
    } catch (error) {
      setSaveError(formatAgentActivationError(error));
    } finally {
      saveInProgress.current = false;
      setSaving(false);
    }
  };

  if (!isAdmin) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-4 text-lg font-bold text-slate-900">Agent settings</h2>
        <div className="space-y-3">
          <div className="flex justify-between rounded-lg bg-slate-50 p-3">
            <span className="text-sm font-semibold text-slate-600">Status</span>
            <span
              className={`text-sm font-bold ${settings.agentEnabled ? 'text-green-700' : 'text-slate-500'}`}
            >
              {agentStatus}
            </span>
          </div>
          <div className="flex justify-between rounded-lg bg-slate-50 p-3">
            <span className="text-sm font-semibold text-slate-600">Agent language</span>
            <span className="text-sm font-bold text-slate-900">
              {languageLabel(settings.language)}
            </span>
          </div>
          <div className="flex justify-between rounded-lg bg-slate-50 p-3">
            <span className="text-sm font-semibold text-slate-600">Booking mode</span>
            <span className="text-sm font-bold text-slate-900">
              {settings.bookingMode === 'pending_confirmation'
                ? 'Pending confirmation'
                : 'Auto confirmation'}
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      id="agent-settings"
      ref={sectionRef}
      className="scroll-mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
    >
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-lg font-bold text-slate-900">Agent settings</h2>
        {!isEditing && (
          <button
            onClick={handleEdit}
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800"
          >
            Edit
          </button>
        )}
      </div>

      {settings.agentNumberRequired ? (
        <div className="mb-3 rounded-xl border border-brand-200 bg-brand-50 p-4">
          {settings.agentNumberRequestedAt ? (
            <div role="status">
              <p className="text-sm font-bold text-slate-900">Agent number requested</p>
              <p className="mt-1 text-sm text-slate-600">
                We’ll email you when your agent number is ready.
              </p>
            </div>
          ) : (
            <>
              <p className="text-sm text-slate-600">
                Request an agent number before enabling the AI Voice Agent.
              </p>
              <button
                type="button"
                disabled={requesting}
                onClick={() => void handleRequestNumber()}
                className="mt-3 rounded-xl bg-brand-700 px-4 py-2 text-sm font-bold text-white hover:bg-brand-800 disabled:opacity-50"
              >
                {requesting ? 'Submitting…' : 'Request agent number'}
              </button>
              {requestError && (
                <p role="alert" className="mt-2 text-sm text-red-700">
                  {requestError}
                </p>
              )}
            </>
          )}
        </div>
      ) : settings.agentPhoneNumber ? (
        <div className="mb-3 flex justify-between gap-3 rounded-lg bg-slate-50 p-3 text-sm">
          <span className="font-semibold text-slate-600">Agent number</span>
          <span className="font-bold text-slate-900">{settings.agentPhoneNumber}</span>
        </div>
      ) : null}

      {settings.agentLimitReached && (
        <p className="mb-3 rounded-lg border border-brand-200 bg-brand-50 p-3 text-sm">
          Daily call limit reached. Get back to answering patient calls.
        </p>
      )}
      {bookingRulesRequired && !settings.agentLimitReached && (
        <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p>Review and save your booking rules before enabling the voice agent.</p>
          <Link href="/clinic-setup?section=booking" className="mt-1 inline-block font-bold underline">
            Go to booking rules
          </Link>
        </div>
      )}

      {!isEditing ? (
        <div className="space-y-3">
          <div className="flex justify-between rounded-lg bg-slate-50 p-3">
            <span className="text-sm font-semibold text-slate-600">Status</span>
            <span
              className={`text-sm font-bold ${settings.agentEnabled ? 'text-green-700' : 'text-slate-500'}`}
            >
              {agentStatus}
            </span>
          </div>
          <div className="flex justify-between rounded-lg bg-slate-50 p-3">
            <span className="text-sm font-semibold text-slate-600">Booking mode</span>
            <span className="text-sm font-bold text-slate-900">
              {settings.bookingMode === 'pending_confirmation'
                ? 'Pending confirmation'
                : 'Auto confirmation'}
            </span>
          </div>
          <div className="flex justify-between rounded-lg bg-slate-50 p-3">
            <span className="text-sm font-semibold text-slate-600">Agent language</span>
            <span className="text-sm font-bold text-slate-900">
              {languageLabel(settings.language)}
            </span>
          </div>
        </div>
      ) : (
        <div className="space-y-4" aria-busy={saving}>
          {(!settings.agentNumberRequired || settings.agentEnabled) && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
              <label className="flex cursor-pointer items-center gap-3">
                <input
                  type="checkbox"
                  checked={!settings.agentLimitReached && tempSettings.agentEnabled}
                  onChange={(e) =>
                    setTempSettings({ ...tempSettings, agentEnabled: e.target.checked })
                  }
                  disabled={saving || bookingRulesRequired || settings.agentLimitReached}
                  className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-600"
                />
                <div>
                  <span className="text-sm font-bold text-slate-900">Enable voice agent</span>
                </div>
              </label>
            </div>
          )}

          <div>
            <label
              htmlFor="agent-booking-mode"
              className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500"
            >
              Booking mode
            </label>
            <select
              id="agent-booking-mode"
              disabled={saving}
              value={tempSettings.bookingMode}
              onChange={(e) =>
                setTempSettings({ ...tempSettings, bookingMode: e.target.value as BookingMode })
              }
              className="w-full rounded-xl border-1.5 border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
            >
              <option value="pending_confirmation">Pending confirmation</option>
              <option value="auto_confirm">Auto confirmation</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="agent-language"
              className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500"
            >
              Agent language
            </label>
            <select
              id="agent-language"
              disabled={saving}
              value={tempSettings.language}
              onChange={(event) =>
                setTempSettings({
                  ...tempSettings,
                  language: event.target.value as AgentLanguage,
                })
              }
              className="w-full rounded-xl border-1.5 border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
            >
              <option value="ta_tanglish">Tanglish</option>
              <option value="english">English</option>
            </select>
          </div>

          <div className="flex gap-2">
            {saveError && (
              <p role="alert" className="self-center text-xs font-semibold text-red-600">
                {saveError}
              </p>
            )}
            <button
              onClick={() => void handleSave()}
              disabled={saving}
              className="rounded-xl bg-brand-700 px-4 py-2 text-sm font-bold text-white hover:bg-brand-800 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
            <button
              onClick={handleCancel}
              disabled={saving}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-100"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      <AgentSubscriptionSettings planName={planName} onRequestUpgrade={onRequestUpgrade} />
    </div>
  );
}
