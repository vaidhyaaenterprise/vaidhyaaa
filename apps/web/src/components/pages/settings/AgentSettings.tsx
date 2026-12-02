'use client';

import { useRef, useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { formatAgentActivationError } from '@/lib/agent-activation';
import type { AgentLanguage, AgentSettings, BookingMode } from './types';

function languageLabel(language: AgentLanguage): string {
  return language === 'english' ? 'English' : 'Tanglish';
}

interface AgentSettingsProps {
  settings: AgentSettings;
  onUpdateSettings: (settings: Partial<AgentSettings>) => Promise<void>;
}

export function AgentSettings({ settings, onUpdateSettings }: AgentSettingsProps) {
  const { effectiveRole } = useAuth();
  const isAdmin = effectiveRole === 'admin';

  const [isEditing, setIsEditing] = useState(false);
  const [tempSettings, setTempSettings] = useState<AgentSettings>(settings);
  const [saving, setSaving] = useState(false);
  const saveInProgress = useRef(false);
  const [saveError, setSaveError] = useState<string | null>(null);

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
    const phone = tempSettings.fallbackPhone?.replace(/[\s().-]/g, '');
    const contactChanged = tempSettings.fallbackPhone !== settings.fallbackPhone;
    if (
      phone &&
      (contactChanged || tempSettings.agentEnabled) &&
      !/^\+?[1-9]\d{7,14}$/.test(phone)
    ) {
      setSaveError('Enter a valid staff contact number.');
      return;
    }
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
        <h3 className="mb-4 text-lg font-bold text-slate-900">Agent settings</h3>
        <div className="space-y-3">
          <div className="flex justify-between rounded-lg bg-slate-50 p-3">
            <span className="text-sm font-semibold text-slate-600">Status</span>
            <span
              className={`text-sm font-bold ${settings.agentEnabled ? 'text-green-600' : 'text-slate-500'}`}
            >
              {settings.agentEnabled ? 'Active' : 'Inactive'}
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
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-lg font-bold text-slate-900">Agent settings</h3>
        {!isEditing && (
          <button
            onClick={handleEdit}
            className="rounded-xl border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-700 hover:bg-amber-100"
          >
            Edit
          </button>
        )}
      </div>

      {!isEditing ? (
        <div className="space-y-3">
          <div className="flex justify-between rounded-lg bg-slate-50 p-3">
            <span className="text-sm font-semibold text-slate-600">Status</span>
            <span
              className={`text-sm font-bold ${settings.agentEnabled ? 'text-green-600' : 'text-slate-500'}`}
            >
              {settings.agentEnabled ? 'Active' : 'Inactive'}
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
          {!settings.onboardingComplete && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
              <p className="text-xs font-bold text-amber-800">
                ⚠ Onboarding incomplete. Agent cannot be enabled until clinic setup is complete.
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4" aria-busy={saving}>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <label className="flex cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                checked={tempSettings.agentEnabled}
                onChange={(e) =>
                  setTempSettings({ ...tempSettings, agentEnabled: e.target.checked })
                }
                disabled={saving || !tempSettings.onboardingComplete}
                className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-600"
              />
              <div>
                <span className="text-sm font-bold text-slate-900">Enable voice agent</span>
                {!tempSettings.onboardingComplete && (
                  <p className="text-xs text-slate-500">Complete onboarding to enable</p>
                )}
              </div>
            </label>
          </div>

          <div>
            <label
              htmlFor="agent-staff-phone"
              className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500"
            >
              Staff contact number
            </label>
            <input
              id="agent-staff-phone"
              type="tel"
              autoComplete="tel"
              value={tempSettings.fallbackPhone ?? ''}
              onChange={(event) =>
                setTempSettings({ ...tempSettings, fallbackPhone: event.target.value })
              }
              disabled={saving}
              placeholder="+91 98765 43210"
              aria-describedby="agent-staff-phone-help"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/12"
            />
            <p id="agent-staff-phone-help" className="mt-1 text-xs text-slate-500">
              Required to enable the agent. Used when clinic staff need to assist a caller.
            </p>
          </div>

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
              className="w-full rounded-xl border-1.5 border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/12"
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
              className="w-full rounded-xl border-1.5 border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/12"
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
              className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed"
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
    </div>
  );
}
