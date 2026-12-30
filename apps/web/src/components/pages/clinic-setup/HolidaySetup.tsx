'use client';

import { formatDoctorName } from '@/lib/doctor-name';

import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { RemoveIconButton } from '@/components/ui/RemoveIconButton';
import { useAuth } from '@/components/auth/AuthProvider';
import { useClinicProfile } from '@/components/clinic/ClinicProfileProvider';
import { DateInput } from '@/components/ui/DateInput';
import { ErrorState, LoadingState } from '@/components/ui/StateViews';
import { useActiveClinicId } from '@/hooks/useActiveClinicId';
import { ApiRequestError } from '@/lib/api/client';
import {
  createHoliday,
  fetchDoctors,
  fetchHolidays,
  patchHoliday,
  type DoctorApiRow,
  type HolidayApiRow,
} from '@/lib/api/clinic-clinical';
import { conflictsFromApiError } from '@/lib/api/conflict-helpers';
import { formatCalendarDate } from '@/lib/clinic-time';
import { getClinicDate } from '@/lib/home-dashboard';
import { ClinicSetupSnapshotContext } from './ClinicSetupSnapshotContext';
import { useClinicDoctorDetailsRefresh } from './clinicSetupEvents';
import { isAbortError, useAbortableLoad } from './useAbortableLoad';
import { ScheduleConflictPanel } from './ScheduleConflictPanel';

type Holiday = {
  id: string;
  date: string;
  reason: string;
  active: boolean;
  appliesToClinic: boolean;
  doctorIds: string[];
};

type DoctorOption = {
  id: string;
  name: string;
};

function normalizeDoctorIds(doctorIds: string[]): string[] {
  return Array.from(new Set(doctorIds.filter((doctorId) => doctorId.trim().length > 0))).sort();
}

function mapHolidayRow(row: HolidayApiRow): Holiday {
  const doctorIds = normalizeDoctorIds(row.doctor_ids ?? []);
  const appliesToClinic =
    row.applies_to_clinic !== undefined ? row.applies_to_clinic : doctorIds.length === 0;

  return {
    id: row.id,
    date: row.holiday_date,
    reason: row.reason ?? '',
    active: row.active,
    appliesToClinic,
    doctorIds: appliesToClinic ? [] : doctorIds,
  };
}

function holidayPayload(holiday: Holiday): {
  holiday_date: string;
  reason?: string;
  active: boolean;
  doctor_ids?: string[];
} {
  const doctorIds = holiday.appliesToClinic ? [] : normalizeDoctorIds(holiday.doctorIds);

  return {
    holiday_date: holiday.date,
    ...(holiday.reason.trim() ? { reason: holiday.reason.trim() } : {}),
    active: holiday.active,
    doctor_ids: doctorIds,
  };
}

function sameHoliday(left: Holiday, right: Holiday): boolean {
  return (
    left.date === right.date &&
    left.reason.trim() === right.reason.trim() &&
    left.active === right.active &&
    left.appliesToClinic === right.appliesToClinic &&
    normalizeDoctorIds(left.doctorIds).join(',') === normalizeDoctorIds(right.doctorIds).join(',')
  );
}

export function HolidaySetup() {
  const { effectiveRole, me } = useAuth();
  const clinicId = useActiveClinicId();
  const { profile, status: profileStatus, refresh: refreshProfile } = useClinicProfile();
  const isAdmin = effectiveRole === 'admin';
  const readSetupSnapshot = useContext(ClinicSetupSnapshotContext);
  const authenticatedDoctorId = useMemo(
    () =>
      me?.clinics.find(
        (clinic) => clinic.clinic_id === clinicId && clinic.role === 'doctor' && clinic.active,
      )?.doctor_id ?? null,
    [clinicId, me],
  );
  const [now, setNow] = useState(() => new Date());
  const clinicDate = useMemo(() => {
    if (profileStatus !== 'ready' || !profile?.timezone) return null;
    try {
      return getClinicDate(now, profile.timezone);
    } catch {
      return null;
    }
  }, [now, profile?.timezone, profileStatus]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [tempHolidays, setTempHolidays] = useState<Holiday[]>([]);
  const [editingHolidayIds, setEditingHolidayIds] = useState<string[]>([]);
  const [doctors, setDoctors] = useState<DoctorOption[]>([]);
  const [conflicts, setConflicts] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const { beginLoad, cancelLoad, isActive } = useAbortableLoad(
    JSON.stringify([clinicId, isAdmin, authenticatedDoctorId]),
  );
  const visibleHolidays = clinicDate
    ? holidays.filter((holiday) => holiday.active && holiday.date >= clinicDate)
    : [];
  const canManageHoliday = (holiday: Holiday) =>
    isAdmin ||
    (Boolean(authenticatedDoctorId) &&
      !holiday.appliesToClinic &&
      holiday.doctorIds.length === 1 &&
      holiday.doctorIds[0] === authenticatedDoctorId);
  const editableHolidays = visibleHolidays.filter(canManageHoliday);
  const managedHolidays = visibleHolidays.filter((holiday) => !canManageHoliday(holiday));

  useEffect(() => {
    const refreshDate = () => setNow(new Date());
    refreshDate();
    const interval = window.setInterval(refreshDate, 60_000);
    window.addEventListener('focus', refreshDate);
    document.addEventListener('visibilitychange', refreshDate);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refreshDate);
      document.removeEventListener('visibilitychange', refreshDate);
    };
  }, [clinicId]);

  const doctorNameById = useMemo(
    () => new Map(doctors.map((doctor) => [doctor.id, doctor.name])),
    [doctors],
  );

  const loadHolidays = useCallback(async (preserveDraft = false, initialDoctors?: readonly DoctorApiRow[]) => {
    const request = beginLoad();
    if (!request) {
      return;
    }
    if (!clinicId || (!isAdmin && !authenticatedDoctorId)) {
      if (request.isCurrent()) {
        setDoctors([]);
        setHolidays([]);
        setTempHolidays([]);
        setLoading(false);
      }
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const [holidayRows, doctorRows] = await Promise.all([
        fetchHolidays(clinicId, request.signal),
        initialDoctors ?? fetchDoctors(clinicId, request.signal),
      ]);
      if (!request.isCurrent()) {
        return;
      }

      const mappedDoctors = doctorRows
        .filter((doctor) => doctor.active)
        .filter((doctor) => isAdmin || doctor.id === authenticatedDoctorId)
        .map((doctor) => ({ id: doctor.id, name: doctor.name }));

      const mappedHolidays = holidayRows
        .map(mapHolidayRow)
        .filter((holiday) => holiday.active)
        .filter(
          (holiday) =>
            isAdmin ||
            holiday.appliesToClinic ||
            (authenticatedDoctorId && holiday.doctorIds.includes(authenticatedDoctorId)),
        )
        .sort((left, right) => left.date.localeCompare(right.date));

      setDoctors(mappedDoctors);
      setHolidays(mappedHolidays);
      if (preserveDraft) {
        const activeDoctorIds = new Set(mappedDoctors.map((doctor) => doctor.id));
        setTempHolidays((current) =>
          current.map((holiday) => ({
            ...holiday,
            doctorIds: holiday.doctorIds.filter((doctorId) => activeDoctorIds.has(doctorId)),
          })),
        );
      } else {
        setTempHolidays(mappedHolidays);
      }
    } catch (err) {
      if (!request.isCurrent() || isAbortError(err)) {
        return;
      }
      setError(err instanceof ApiRequestError ? err.apiError.message : 'Failed to load holidays.');
    } finally {
      if (request.isCurrent()) {
        setLoading(false);
      }
    }
  }, [beginLoad, clinicId, isAdmin, authenticatedDoctorId]);

  useEffect(() => {
    setIsEditing(false);
    setNotice(null);
    setConflicts([]);
    setError(null);
    setSaving(false);
    void loadHolidays(false, readSetupSnapshot()?.doctors);
    return cancelLoad;
  }, [cancelLoad, loadHolidays, readSetupSnapshot]);

  useClinicDoctorDetailsRefresh(isAdmin ? clinicId : null, loadHolidays, saving);

  const handleEdit = () => {
    setNotice(null);
    setTempHolidays(editableHolidays);
    setEditingHolidayIds(editableHolidays.map((holiday) => holiday.id));
    setConflicts([]);
    setError(null);
    setIsEditing(true);
  };

  const handleCancel = () => {
    setIsEditing(false);
    setConflicts([]);
  };

  const validateHoliday = (holiday: Holiday): string | null => {
    if (!canManageHoliday(holiday)) {
      return 'You can only manage your own individual holidays.';
    }
    if (!holiday.date) {
      return 'Choose a holiday date for each row before saving.';
    }
    if (!holiday.appliesToClinic && holiday.doctorIds.length === 0) {
      return 'Pick at least one doctor when a holiday is not marked as whole-clinic.';
    }
    return null;
  };

  const handleSave = async () => {
    if (!clinicId || (!isAdmin && !authenticatedDoctorId) || !isActive()) {
      return;
    }

    setError(null);
    setConflicts([]);

    setSaving(true);
    try {
      for (const holiday of tempHolidays) {
        const validationError = validateHoliday(holiday);
        if (validationError) {
          setError(validationError);
          return;
        }
      }

      const existingById = new Map(holidays.map((holiday) => [holiday.id, holiday]));
      const tempIds = new Set(tempHolidays.map((holiday) => holiday.id));

      for (const holiday of holidays.filter(
        (item) => editingHolidayIds.includes(item.id) && !tempIds.has(item.id),
      )) {
        if (!isActive()) {
          return;
        }
        await patchHoliday(clinicId, holiday.id, { active: false });
        if (!isActive()) {
          return;
        }
      }

      // Hidden historical holidays were not removed by the administrator.
      const savedHolidays: Holiday[] = holidays.filter(
        (item) => !editingHolidayIds.includes(item.id),
      );
      for (const holiday of tempHolidays) {
        if (!isActive()) {
          return;
        }
        const original = existingById.get(holiday.id);
        const payload = holidayPayload(holiday);

        if (!original) {
          const created = await createHoliday(clinicId, payload);
          if (!isActive()) {
            return;
          }
          savedHolidays.push(mapHolidayRow(created));
        } else if (sameHoliday(original, holiday)) {
          savedHolidays.push(original);
        } else {
          const updated = await patchHoliday(clinicId, holiday.id, payload);
          if (!isActive()) {
            return;
          }
          savedHolidays.push(mapHolidayRow(updated));
        }
      }

      if (!isActive()) {
        return;
      }
      const saved = savedHolidays
        .filter((holiday) => holiday.active)
        .sort((left, right) => left.date.localeCompare(right.date));
      setHolidays(saved);
      setTempHolidays(saved);

      setIsEditing(false);
      setConflicts([]);
      setNotice('Holidays saved. Appointment slots are updating in the background.');
    } catch (err) {
      if (!isActive()) {
        return;
      }
      const apiConflicts = conflictsFromApiError(err);
      if (apiConflicts) {
        setConflicts(apiConflicts);
        return;
      }

      setError(err instanceof ApiRequestError ? err.apiError.message : 'Failed to save holidays.');
    } finally {
      if (isActive()) {
        setSaving(false);
      }
    }
  };

  const addHoliday = () => {
    setConflicts([]);
    setError(null);
    const newHoliday: Holiday = {
      id: `new-${Date.now()}`,
      date: '',
      reason: '',
      active: true,
      appliesToClinic: isAdmin,
      doctorIds: isAdmin || !authenticatedDoctorId ? [] : [authenticatedDoctorId],
    };
    setTempHolidays([...tempHolidays, newHoliday]);
  };

  const removeHoliday = (id: string) => {
    setConflicts([]);
    setError(null);
    setTempHolidays(tempHolidays.filter((holiday) => holiday.id !== id));
  };

  const updateHoliday = (id: string, patch: Partial<Holiday>) => {
    setConflicts([]);
    setError(null);
    setTempHolidays((prev) =>
      prev.map((holiday) => (holiday.id === id ? { ...holiday, ...patch } : holiday)),
    );
  };

  const toggleDoctorSelection = (holidayId: string, doctorId: string) => {
    const holiday = tempHolidays.find((item) => item.id === holidayId);
    if (!holiday || !canManageHoliday(holiday)) {
      return;
    }
    const selected = new Set(holiday.doctorIds);
    if (selected.has(doctorId)) {
      selected.delete(doctorId);
    } else {
      selected.add(doctorId);
    }
    updateHoliday(holidayId, { doctorIds: Array.from(selected) });
  };

  const removeSavedHoliday = async (id: string) => {
    if (!clinicId || !isActive()) {
      return;
    }
    const holiday = holidays.find((item) => item.id === id);
    if (!holiday || !canManageHoliday(holiday)) {
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await patchHoliday(clinicId, id, { active: false });
      if (!isActive()) {
        return;
      }
      setHolidays((rows) => rows.filter((row) => row.id !== id));
      setNotice('Holiday removed. Appointment slots are updating in the background.');
    } catch (err) {
      if (isActive()) {
        setError(
          err instanceof ApiRequestError ? err.apiError.message : 'Failed to remove holiday.',
        );
      }
    } finally {
      if (isActive()) setSaving(false);
    }
  };

  const scopeLabel = (holiday: Holiday): string => {
    if (holiday.appliesToClinic) {
      return 'Whole clinic';
    }
    const names = normalizeDoctorIds(holiday.doctorIds)
      .map((doctorId) => doctorNameById.get(doctorId))
      .filter((name): name is string => name !== undefined)
      .map((name) => formatDoctorName(name))
      .join(', ');
    return names ? `Doctors: ${names}` : 'No active doctors assigned';
  };

  if (!isAdmin && !authenticatedDoctorId) {
    return (
      <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-slate-900">Holiday setup</h2>
        </div>
        <p className="text-sm text-slate-500">
          Your doctor profile is not linked to this clinic. Contact the clinic administrator.
        </p>
      </div>
    );
  }

  if (loading || profileStatus === 'idle' || profileStatus === 'loading') {
    return (
      <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <LoadingState title="Loading holidays" description="Fetching from the API." />
      </div>
    );
  }

  if (!clinicDate) {
    return (
      <ErrorState
        title="Could not load holidays"
        description="Unable to determine the clinic's current date."
      >
        <button
          type="button"
          onClick={refreshProfile}
          className="rounded-xl bg-brand-700 px-4 py-2 text-sm font-bold text-white"
        >
          Retry
        </button>
      </ErrorState>
    );
  }

  if (error && !isEditing) {
    return (
      <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <ErrorState title="Could not load holidays" description={error}>
          <button
            type="button"
            onClick={() => void loadHolidays()}
            className="rounded-xl bg-brand-700 px-4 py-2 text-sm font-bold text-white"
          >
            Retry
          </button>
        </ErrorState>
      </div>
    );
  }

  return (
    <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-slate-900">Holiday setup</h2>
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
      {managedHolidays.length > 0 && (
        <div className="mb-4 space-y-2 border-y border-slate-200 py-3">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Set by clinic admin · Read only
          </p>
          {managedHolidays.map((holiday) => (
            <div key={holiday.id} className="text-sm text-slate-700">
              <p className="font-semibold">
                {formatCalendarDate(holiday.date)}{' '}
                · {holiday.reason || 'Holiday'}
              </p>
              <p className="text-xs text-slate-500">
                {holiday.appliesToClinic ? 'Whole clinic' : 'Shared holiday including you'}
              </p>
            </div>
          ))}
        </div>
      )}
      {!isEditing ? (
        <div className="space-y-2">
          {editableHolidays.length === 0 ? (
            <p className="text-pretty text-sm text-slate-500">
              {isAdmin
                ? 'No current or upcoming holidays configured.'
                : 'No current or upcoming personal holidays configured.'}
            </p>
          ) : (
            editableHolidays.map((holiday) => (
              <div
                key={holiday.id}
                className="flex min-w-0 flex-col gap-3 border-t border-slate-200 py-3 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <p className="break-words font-bold text-slate-900">
                    {formatCalendarDate(holiday.date)}
                  </p>
                  <p className="break-words text-sm text-slate-500">
                    {holiday.reason || 'No reason set'}
                  </p>
                  <p className="break-words text-xs font-semibold uppercase tracking-wide text-slate-600">
                    {scopeLabel(holiday)}
                  </p>
                </div>
                <button
                  onClick={() => void removeSavedHoliday(holiday.id)}
                  disabled={saving}
                  className="shrink-0 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-100"
                >
                  Remove
                </button>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {error && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">
              {error}
            </p>
          )}

          <ScheduleConflictPanel
            conflicts={conflicts}
            guidance="Reschedule the affected appointments before adding this holiday."
          />

          <div className="space-y-3">
            {tempHolidays.map((holiday) => (
              <div key={holiday.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="mb-3 grid min-w-0 gap-2 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-end">
                  <DateInput
                    value={holiday.date}
                    clearOnInvalid
                    onValueChange={(date) => updateHoliday(holiday.id, { date })}
                    aria-label="Holiday date"
                    className="w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus-within:border-brand-600 focus-within:ring-2 focus-within:ring-brand-600/12"
                  />
                  <input
                    type="text"
                    value={holiday.reason}
                    onChange={(event) => updateHoliday(holiday.id, { reason: event.target.value })}
                    placeholder="Reason"
                    aria-label="Holiday reason"
                    className="w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
                  />
                  <RemoveIconButton
                    onClick={() => removeHoliday(holiday.id)}
                    label={`Remove holiday ${holiday.reason || formatCalendarDate(holiday.date)}`}
                  />
                </div>

                {isAdmin ? (
                  <label className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-700">
                    <input
                      type="checkbox"
                      checked={holiday.appliesToClinic}
                      onChange={(event) =>
                        updateHoliday(holiday.id, {
                          appliesToClinic: event.target.checked,
                          ...(event.target.checked ? { doctorIds: [] } : {}),
                        })
                      }
                    />
                    Applies to whole clinic
                  </label>
                ) : (
                  <p className="text-sm text-slate-500">Applies to your appointments only.</p>
                )}

                {isAdmin && !holiday.appliesToClinic && (
                  <div className="rounded-lg border border-slate-200 bg-white p-3">
                    <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                      Select doctors
                    </p>
                    {doctors.length === 0 ? (
                      <p className="text-sm text-slate-500">No active doctors available.</p>
                    ) : (
                      <div className="grid gap-2 sm:grid-cols-2">
                        {doctors.map((doctor) => (
                          <label
                            key={doctor.id}
                            className="flex items-center gap-2 text-sm text-slate-700"
                          >
                            <input
                              type="checkbox"
                              checked={holiday.doctorIds.includes(doctor.id)}
                              onChange={() => toggleDoctorSelection(holiday.id, doctor.id)}
                            />
                            {formatDoctorName(doctor.name)}
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>

          <button
            onClick={addHoliday}
            className="rounded-lg border border-brand-200 bg-brand-50 px-3 py-1.5 text-xs font-bold text-brand-800 hover:bg-brand-100"
          >
            + Add holiday
          </button>

          <div className="flex gap-2">
            <button
              onClick={() => void handleSave()}
              disabled={saving}
              className="rounded-xl bg-brand-700 px-4 py-2 text-sm font-bold text-white hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? 'Saving…' : conflicts.length > 0 ? 'Recheck and save' : 'Save'}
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
