'use client';

import { useCallback, useContext, useEffect, useState } from 'react';
import { replaceClinicHoursSchema } from '@vaidya/shared';
import { RemoveIconButton } from '@/components/ui/RemoveIconButton';
import { useAuth } from '@/components/auth/AuthProvider';
import { ErrorState, LoadingState } from '@/components/ui/StateViews';
import { useActiveClinicId } from '@/hooks/useActiveClinicId';
import { fetchClinicHours, replaceClinicHours, type ClinicHoursApiRow } from '@/lib/api/clinic-clinical';
import { ApiRequestError } from '@/lib/api/client';
import { conflictsFromApiError } from '@/lib/api/conflict-helpers';
import { dayLabel, getNewWorkingHoursTimes, toWorkingHoursWindows } from '@/lib/clinic-scheduling';
import { ClinicSetupSnapshotContext } from './ClinicSetupSnapshotContext';
import { isAbortError, useAbortableLoad } from './useAbortableLoad';
import { ScheduleConflictPanel } from './ScheduleConflictPanel';
import { notifyClinicSetupUpdated } from './clinicSetupEvents';

type TimeSlot = {
  id: string;
  day: string;
  startTime: string;
  endTime: string;
  active: boolean;
};

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function mapClinicHours(rows: readonly ClinicHoursApiRow[]): TimeSlot[] {
  return rows.map((row) => ({
    id: row.id,
    day: dayLabel(row.day_of_week),
    startTime: row.start_time,
    endTime: row.end_time,
    active: row.active,
  }));
}

export function ClinicHours() {
  const { effectiveRole } = useAuth();
  const clinicId = useActiveClinicId();
  const isAdmin = effectiveRole === 'admin';
  const readSetupSnapshot = useContext(ClinicSetupSnapshotContext);

  const [loading, setLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [clinicHours, setClinicHours] = useState<TimeSlot[]>([]);
  const [tempHours, setTempHours] = useState<TimeSlot[]>([]);
  const [conflicts, setConflicts] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const { beginLoad, cancelLoad, isActive } = useAbortableLoad(clinicId ?? '');
  const windows = toWorkingHoursWindows(tempHours);
  const draft = isEditing
    ? replaceClinicHoursSchema.safeParse({
        windows: windows.filter((window) => window.start_time && window.end_time),
      })
    : null;
  const editorError = error ?? (draft?.success === false ? draft.error.issues[0]?.message : null);

  const loadHours = useCallback(async (initialHours?: readonly ClinicHoursApiRow[]) => {
    const request = beginLoad();
    if (!request) {
      return;
    }
    if (!clinicId) {
      if (request.isCurrent()) {
        setClinicHours([]);
        setTempHours([]);
        setLoading(false);
      }
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const rows = initialHours ?? (await fetchClinicHours(clinicId, request.signal));
      if (!request.isCurrent()) {
        return;
      }
      const mapped = mapClinicHours(rows);
      setClinicHours(mapped);
      setTempHours(mapped);
    } catch (err) {
      if (!request.isCurrent() || isAbortError(err)) {
        return;
      }
      setError(
        err instanceof ApiRequestError ? err.apiError.message : 'Failed to load clinic hours.',
      );
    } finally {
      if (request.isCurrent()) {
        setLoading(false);
      }
    }
  }, [beginLoad, clinicId]);

  useEffect(() => {
    setIsEditing(false);
    setNotice(null);
    setConflicts([]);
    setError(null);
    setSaving(false);
    void loadHours(readSetupSnapshot()?.hours);
    return cancelLoad;
  }, [cancelLoad, loadHours, readSetupSnapshot]);

  const handleEdit = () => {
    setNotice(null);
    setTempHours(clinicHours);
    setConflicts([]);
    setError(null);
    setIsEditing(true);
  };

  const handleCancel = () => {
    setIsEditing(false);
    setConflicts([]);
  };

  const handleSave = async () => {
    if (!clinicId || !isActive()) {
      return;
    }

    const parsed = replaceClinicHoursSchema.safeParse({ windows });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the clinic working hours.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const savedRows = await replaceClinicHours(clinicId, parsed.data.windows);
      if (!isActive()) {
        return;
      }
      const saved = mapClinicHours(savedRows);
      setClinicHours(saved);
      setTempHours(saved);
      setIsEditing(false);
      setConflicts([]);
      setNotice('Clinic hours saved. Appointment slots are updating in the background.');
      notifyClinicSetupUpdated(clinicId);
    } catch (err) {
      if (!isActive()) {
        return;
      }
      const apiConflicts = conflictsFromApiError(err);
      if (apiConflicts) {
        setConflicts(apiConflicts);
        return;
      }
      setError(
        err instanceof ApiRequestError ? err.apiError.message : 'Failed to save clinic hours.',
      );
      return;
    } finally {
      if (isActive()) {
        setSaving(false);
      }
    }
  };

  const addTimeSlot = (day: string) => {
    const id = crypto.randomUUID();
    setConflicts([]);
    setError(null);
    setTempHours((hours) => [
      ...hours,
      { id, day, ...getNewWorkingHoursTimes(day, hours), active: true },
    ]);
  };

  const removeTimeSlot = (id: string) => {
    setConflicts([]);
    setError(null);
    setTempHours(tempHours.filter((h) => h.id !== id));
  };

  const updateTimeSlot = (id: string, field: keyof TimeSlot, value: string) => {
    setConflicts([]);
    setError(null);
    setTempHours(tempHours.map((h) => (h.id === id ? { ...h, [field]: value } : h)));
  };

  const getHoursForDay = (day: string) => {
    return clinicHours.filter((h) => h.day === day && h.active);
  };

  if (!isAdmin) {
    return (
      <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-slate-900">Clinic working hours</h2>
        </div>
        <p className="text-sm text-slate-500">Only admins can edit clinic hours.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <LoadingState title="Loading clinic hours" description="Fetching from the API." />
      </div>
    );
  }

  if (error && !isEditing) {
    return (
      <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <ErrorState title="Could not load clinic hours" description={error}>
          <button
            type="button"
            onClick={() => void loadHours()}
            className="rounded-xl bg-brand-700 px-4 py-2 text-sm font-bold text-white"
          >
            Retry
          </button>
        </ErrorState>
      </div>
    );
  }

  return (
    <div
      data-testid="clinic-hours-card"
      className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-slate-900">Clinic working hours</h2>
        {!isEditing && (
          <button
            onClick={handleEdit}
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800"
          >
            Edit
          </button>
        )}
      </div>

      {notice && (
        <p role="status" className="mb-4 rounded-lg bg-brand-50 p-3 text-sm text-brand-800">
          {notice}
        </p>
      )}
      {!isEditing ? (
        <div className="space-y-2">
          {DAYS.map((day) => {
            const dayHours = getHoursForDay(day);
            if (dayHours.length === 0) return null;

            return (
              <div
                key={day}
                className="flex min-w-0 flex-col gap-1 border-b border-slate-200 py-2.5 last:border-0 sm:flex-row sm:items-start sm:justify-between sm:gap-3"
              >
                <span className="shrink-0 font-bold text-slate-900 sm:w-24">{day}</span>
                <span className="min-w-0 break-words text-sm text-slate-600 sm:text-right">
                  {dayHours.map((h) => `${h.startTime} - ${h.endTime}`).join(', ')}
                </span>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-4">
          {editorError && (
            <p
              role="alert"
              className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700"
            >
              {editorError}
            </p>
          )}
          <ScheduleConflictPanel
            conflicts={conflicts}
            guidance="Doctor working hours must stay within clinic hours. Adjust the affected doctor's schedule, or add a holiday for a date-specific closure. Reschedule affected appointments before saving."
          />

          <div className="space-y-3">
            {DAYS.map((day) => {
              const daySlots = tempHours.filter((h) => h.day === day);

              return (
                <div key={day} className="border-b border-slate-200 px-1 pb-3 last:border-0">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">{day}</span>
                    <button
                      onClick={() => addTimeSlot(day)}
                      className="min-h-9 rounded-lg border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-bold text-brand-800 hover:bg-brand-100"
                    >
                      + Add slot
                    </button>
                  </div>
                  {daySlots.length === 0 ? (
                    <p className="text-sm text-slate-500">No hours set</p>
                  ) : (
                    <div className="space-y-2">
                      {daySlots.map((slot) => (
                        <div
                          key={slot.id}
                          className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end"
                        >
                          <label className="block min-w-0">
                            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                              Start
                            </span>
                            <input
                              type="time"
                              value={slot.startTime}
                              onChange={(e) => updateTimeSlot(slot.id, 'startTime', e.target.value)}
                              className="mt-1 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
                            />
                          </label>
                          <label className="block min-w-0">
                            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                              End
                            </span>
                            <input
                              type="time"
                              value={slot.endTime}
                              onChange={(e) => updateTimeSlot(slot.id, 'endTime', e.target.value)}
                              className="mt-1 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
                            />
                          </label>
                          <RemoveIconButton
                            onClick={() => removeTimeSlot(slot.id)}
                            label={`Remove ${day} clinic hours ${slot.startTime}–${slot.endTime}`}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="flex gap-2">
            <button
              onClick={() => void handleSave()}
              disabled={saving}
              className="rounded-xl bg-brand-700 px-4 py-2 text-sm font-bold text-white hover:bg-brand-800 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saving
                ? conflicts.length > 0
                  ? 'Rechecking…'
                  : 'Saving…'
                : conflicts.length > 0
                  ? 'Recheck and save'
                  : 'Save'}
            </button>
            <button
              onClick={handleCancel}
              disabled={saving}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
