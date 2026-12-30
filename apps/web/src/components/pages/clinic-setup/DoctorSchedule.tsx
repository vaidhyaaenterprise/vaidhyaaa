'use client';

import { formatDoctorName } from '@/lib/doctor-name';

import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { replaceDoctorSchedulesSchema } from '@vaidya/shared';
import { RemoveIconButton } from '@/components/ui/RemoveIconButton';
import { useAuth } from '@/components/auth/AuthProvider';
import { ErrorState, LoadingState } from '@/components/ui/StateViews';
import { useActiveClinicId } from '@/hooks/useActiveClinicId';
import { ApiRequestError } from '@/lib/api/client';
import {
  fetchAllDoctorSchedules,
  fetchDoctorSchedules,
  fetchDoctors,
  replaceDoctorSchedules,
  replaceAllDoctorSchedules,
} from '@/lib/api/clinic-clinical';
import { conflictsFromApiError } from '@/lib/api/conflict-helpers';
import { dayLabel, getNewWorkingHoursTimes, toWorkingHoursWindows } from '@/lib/clinic-scheduling';
import type { ClinicSetupSnapshot } from '@/lib/clinic-setup-status';
import { ClinicSetupSnapshotContext } from './ClinicSetupSnapshotContext';
import { isAbortError, useAbortableLoad } from './useAbortableLoad';
import { ScheduleConflictPanel } from './ScheduleConflictPanel';
import { notifyClinicSetupUpdated, useClinicDoctorDetailsRefresh } from './clinicSetupEvents';

type DoctorScheduleSlot = {
  id: string;
  doctorId: string;
  day: string;
  startTime: string;
  endTime: string;
  active: boolean;
};

type DoctorOption = {
  id: string;
  name: string;
};

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function normalizeTime(value: string): string {
  return value.slice(0, 5);
}

export function DoctorSchedule() {
  const { effectiveRole, me } = useAuth();
  const clinicId = useActiveClinicId();
  const isAdmin = effectiveRole === 'admin';
  const readSetupSnapshot = useContext(ClinicSetupSnapshotContext);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [selectedDoctorId, setSelectedDoctorId] = useState<string>('all');
  const [doctors, setDoctors] = useState<DoctorOption[]>([]);
  const [schedules, setSchedules] = useState<DoctorScheduleSlot[]>([]);
  const [tempSchedules, setTempSchedules] = useState<DoctorScheduleSlot[]>([]);
  const [conflicts, setConflicts] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const authenticatedDoctorId = useMemo(
    () =>
      me?.clinics.find(
        (clinic) => clinic.clinic_id === clinicId && clinic.role === 'doctor' && clinic.active,
      )?.doctor_id ?? null,
    [clinicId, me],
  );
  const currentDoctorId = isAdmin ? selectedDoctorId : authenticatedDoctorId;
  const hasDoctorSelection = doctors.some(
    (doctor) => currentDoctorId === 'all' || doctor.id === currentDoctorId,
  );
  const editingSchedules = tempSchedules.filter((slot) => slot.doctorId === currentDoctorId);
  const windows = toWorkingHoursWindows(editingSchedules);
  const draft = isEditing
    ? replaceDoctorSchedulesSchema.safeParse({
        windows: windows.filter((window) => window.start_time && window.end_time),
      })
    : null;
  const editorError = error ?? (draft?.success === false ? draft.error.issues[0]?.message : null);
  const { beginLoad, cancelLoad, isActive } = useAbortableLoad(
    JSON.stringify([clinicId, isAdmin, authenticatedDoctorId]),
  );

  const loadSchedules = useCallback(async (preserveDraft = false, snapshot?: ClinicSetupSnapshot) => {
    const request = beginLoad();
    if (!request) {
      return;
    }
    if (!clinicId || (!isAdmin && !authenticatedDoctorId)) {
      if (request.isCurrent()) {
        setDoctors([]);
        setSchedules([]);
        setTempSchedules([]);
        setLoading(false);
      }
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const scheduleRequest = snapshot?.schedules ?? (
        isAdmin
          ? fetchAllDoctorSchedules(clinicId, request.signal)
          : authenticatedDoctorId
            ? fetchDoctorSchedules(clinicId, authenticatedDoctorId, request.signal)
            : []
      );
      const [doctorRows, scheduleRows] = await Promise.all([
        snapshot?.doctors ?? fetchDoctors(clinicId, request.signal),
        scheduleRequest,
      ]);
      if (!request.isCurrent()) {
        return;
      }
      const doctorOptions = doctorRows
        .filter((row) => row.active)
        .filter((row) => isAdmin || row.id === authenticatedDoctorId)
        .map((row) => ({ id: row.id, name: row.name }));
      setDoctors(doctorOptions);

      const mapped = scheduleRows
        .filter((row) => isAdmin || row.doctor_id === authenticatedDoctorId)
        .map((row) => ({
          id: row.id,
          doctorId: row.doctor_id,
          day: dayLabel(row.day_of_week),
          startTime: normalizeTime(row.start_time),
          endTime: normalizeTime(row.end_time),
          active: row.active,
        }));
      setSchedules(mapped);
      if (!preserveDraft) setTempSchedules(mapped);
    } catch (err) {
      if (!request.isCurrent() || isAbortError(err)) {
        return;
      }
      setError(
        err instanceof ApiRequestError ? err.apiError.message : 'Failed to load doctor schedules.',
      );
    } finally {
      if (request.isCurrent()) {
        setLoading(false);
      }
    }
  }, [authenticatedDoctorId, beginLoad, clinicId, isAdmin]);

  useEffect(() => {
    setIsEditing(false);
    setSelectedDoctorId('all');
    setConflicts([]);
    setError(null);
    setSaving(false);
    setNotice(null);
    void loadSchedules(false, readSetupSnapshot());
    return cancelLoad;
  }, [cancelLoad, loadSchedules, readSetupSnapshot]);

  useClinicDoctorDetailsRefresh(isAdmin ? clinicId : null, loadSchedules, saving);

  useEffect(() => {
    if (!isAdmin || hasDoctorSelection) return;
    setSelectedDoctorId('all');
    setIsEditing(false);
    setConflicts([]);
  }, [hasDoctorSelection, isAdmin, selectedDoctorId]);

  const handleEdit = () => {
    setTempSchedules(
      currentDoctorId === 'all'
        ? schedules
            .filter((row) => row.doctorId === doctors[0]?.id)
            .map((row) => ({ ...row, doctorId: 'all' }))
        : schedules,
    );
    setNotice(null);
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
    const doctorId = currentDoctorId;
    if (!doctorId || !hasDoctorSelection) {
      return;
    }

    const parsed = replaceDoctorSchedulesSchema.safeParse({ windows });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the doctor working hours.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const updatedRows =
        doctorId === 'all'
          ? await replaceAllDoctorSchedules(clinicId, parsed.data.windows)
          : await replaceDoctorSchedules(clinicId, doctorId, parsed.data.windows);
      if (!isActive()) {
        return;
      }
      const updated = updatedRows.map((row) => ({
        id: row.id,
        doctorId: row.doctor_id,
        day: dayLabel(row.day_of_week),
        startTime: normalizeTime(row.start_time),
        endTime: normalizeTime(row.end_time),
        active: row.active,
      }));
      const nextSchedules =
        doctorId === 'all'
          ? updated
          : [...schedules.filter((row) => row.doctorId !== doctorId), ...updated];
      setSchedules(nextSchedules);
      setTempSchedules(nextSchedules);
      setIsEditing(false);
      setConflicts([]);
      setNotice('Working hours saved. Appointment slots are updating in the background.');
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
        err instanceof ApiRequestError ? err.apiError.message : 'Failed to save doctor schedules.',
      );
    } finally {
      if (isActive()) {
        setSaving(false);
      }
    }
  };

  const addScheduleSlot = (day: string) => {
    const doctorId = currentDoctorId;
    if (!doctorId) {
      return;
    }

    const id = crypto.randomUUID();
    setConflicts([]);
    setError(null);
    setTempSchedules((slots) => [
      ...slots,
      {
        id,
        doctorId,
        day,
        ...getNewWorkingHoursTimes(day, slots.filter((slot) => slot.doctorId === doctorId)),
        active: true,
      },
    ]);
  };

  const removeScheduleSlot = (id: string) => {
    setConflicts([]);
    setError(null);
    setTempSchedules(tempSchedules.filter((s) => s.id !== id));
  };

  const updateScheduleSlot = (id: string, field: keyof DoctorScheduleSlot, value: string) => {
    setConflicts([]);
    setError(null);
    setTempSchedules(tempSchedules.map((s) => (s.id === id ? { ...s, [field]: value } : s)));
  };

  const getScheduleForDoctor = (doctorId: string) => {
    return schedules.filter((s) => s.doctorId === doctorId && s.active);
  };

  const getHoursForDay = (doctorId: string, day: string) => {
    return schedules.filter((s) => s.doctorId === doctorId && s.day === day && s.active);
  };

  if (loading) {
    return (
      <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <LoadingState title="Loading doctor schedules" description="Fetching from the API." />
      </div>
    );
  }

  if (error && !isEditing) {
    return (
      <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <ErrorState title="Could not load doctor schedules" description={error}>
          <button
            type="button"
            onClick={() => void loadSchedules()}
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
      data-testid="doctor-schedule-card"
      className="min-w-0 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-slate-900">Doctor schedules</h2>
        {!isEditing && hasDoctorSelection && (
          <button
            onClick={handleEdit}
            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800"
          >
            Edit
          </button>
        )}
      </div>

      {isAdmin && (
        <div className="mb-4">
          <label htmlFor="doctor-schedule-select" className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
            Select doctor
          </label>
          <select
            id="doctor-schedule-select"
            disabled={isEditing || saving}
            value={selectedDoctorId}
            onChange={(e) => {
              setSelectedDoctorId(e.target.value);
              setConflicts([]);
              setError(null);
            }}
            className="w-full rounded-xl border-1.5 border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
          >
            <option value="all">All doctors</option>
            {doctors.map((doctor) => (
              <option key={doctor.id} value={doctor.id}>
                {formatDoctorName(doctor.name)}
              </option>
            ))}
          </select>
        </div>
      )}

      {notice && (
        <p role="status" className="mb-4 rounded-lg bg-brand-50 p-3 text-sm text-brand-800">
          {notice}
        </p>
      )}

      {!isEditing ? (
        <div className="space-y-4">
          {currentDoctorId === 'all' || !isAdmin ? (
            doctors.map((doctor) => {
              const doctorSchedule = getScheduleForDoctor(doctor.id);
              if (doctorSchedule.length === 0) return null;

              return (
                <div key={doctor.id} className="border-b border-slate-200 pb-4 last:border-0 last:pb-0">
                  <h3 className="mb-3 font-bold text-slate-900">{formatDoctorName(doctor.name)}</h3>
                  <div className="space-y-2">
                    {DAYS.map((day) => {
                      const dayHours = getHoursForDay(doctor.id, day);
                      if (dayHours.length === 0) return null;

                      return (
                        <div
                          key={day}
                          className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-3"
                        >
                          <span className="shrink-0 text-sm font-semibold text-slate-700 sm:w-24">
                            {day}
                          </span>
                          <span className="min-w-0 break-words text-sm text-slate-600 sm:text-right">
                            {dayHours.map((h) => `${h.startTime} - ${h.endTime}`).join(', ')}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          ) : (
            <div className="space-y-2">
              {DAYS.map((day) => {
                const dayHours = getHoursForDay(currentDoctorId ?? '', day);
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
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {currentDoctorId === 'all' && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              Start with the first doctor’s hours, then edit below. Saving replaces the existing
              weekly schedules of all {doctors.length} active doctors. To change only one doctor,
              cancel and select that doctor first.
            </p>
          )}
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
            guidance="Choose doctor working hours within clinic hours and reschedule any affected appointments before saving."
          />

          <div className="space-y-3">
            {DAYS.map((day) => {
              const daySlots = editingSchedules.filter((slot) => slot.day === day);

              return (
                <div key={day} className="border-b border-slate-200 px-1 pb-3 last:border-0">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">{day}</span>
                    <button
                      onClick={() => addScheduleSlot(day)}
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
                              onChange={(e) =>
                                updateScheduleSlot(slot.id, 'startTime', e.target.value)
                              }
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
                              onChange={(e) =>
                                updateScheduleSlot(slot.id, 'endTime', e.target.value)
                              }
                              className="mt-1 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/12"
                            />
                          </label>
                          <RemoveIconButton
                            onClick={() => removeScheduleSlot(slot.id)}
                            label={`Remove ${day} doctor schedule ${slot.startTime}–${slot.endTime}`}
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
              className="rounded-xl bg-brand-700 px-4 py-2 text-sm font-bold text-white hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-50"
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
