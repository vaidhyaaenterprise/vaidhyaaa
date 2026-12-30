'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EDITABLE_APPOINTMENT_STATUSES } from '@vaidya/shared';

import { useAuth } from '@/components/auth/AuthProvider';
import { useClinicTimezone } from '@/components/clinic/ClinicProfileProvider';
import { ErrorState, LoadingState } from '@/components/ui/StateViews';
import { useActiveClinicId } from '@/hooks/useActiveClinicId';
import {
  type PatientHistoryApiRow,
  type PatientHistoryItemApiRow,
  searchPatientHistory,
} from '@/lib/api/clinic-clinical';
import { isAbortError } from '@/lib/api/client';
import { updateAppointmentStatus, type EditableAppointmentStatus } from '@/lib/api/appointments';
import { CLINIC_DATE_OPTIONS, formatClinicDateTime } from '@/lib/clinic-time';
import { DateInput } from '@/components/ui/DateInput';
import { formatDoctorName } from '@/lib/doctor-name';
import type { PatientHistoryLookup } from '@/lib/patient-history-navigation';

const STATUS_LABELS: Record<EditableAppointmentStatus, string> = {
  confirmed: 'Confirmed',
  cancelled: 'Cancelled',
  no_show: 'No show',
  visited: 'Visited',
};
const STATUS_OPTIONS = EDITABLE_APPOINTMENT_STATUSES.map((value) => ({
  value,
  label: STATUS_LABELS[value],
}));

function appointmentIdForHistory(row: PatientHistoryItemApiRow): string | null {
  return row.kind === 'appointment' ? row.id : (row.appointment_request_id ?? null);
}

function statusLabel(status: string): string {
  if (status === 'pending_confirmation') return 'Pending confirmation';
  if (status === 'not_confirmed') return 'Not confirmed';
  return (
    STATUS_OPTIONS.find((option) => option.value === status)?.label ?? status.replaceAll('_', ' ')
  );
}

type HistoryFilter = {
  phone: string;
  name: string;
  age: string;
  date: string;
};

function formatDateTime(row: PatientHistoryItemApiRow, timezone: string): string {
  return formatClinicDateTime(row.at_local ?? row.at, timezone, {
    ...CLINIC_DATE_OPTIONS,
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatClinicalField(value?: string): string {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : 'Not recorded';
}

function hasClinicalDetails(row: PatientHistoryItemApiRow): boolean {
  return Boolean(row.examination_notes?.trim() || row.diagnosis?.trim() || row.advice?.trim());
}

function latestVisitedAt(history: PatientHistoryItemApiRow[], timezone: string): string | null {
  const latestVisit = history.find(
    (row) =>
      row.status === 'visited' ||
      (row.kind === 'visit' && !row.appointment_request_id && !row.status),
  );
  return latestVisit ? formatDateTime(latestVisit, timezone) : null;
}

export function DoctorPatientHistory({
  initialLookup,
}: {
  initialLookup?: PatientHistoryLookup | undefined;
} = {}) {
  const { effectiveRole, clinicRole } = useAuth();
  const clinicTimezone = useClinicTimezone();
  const clinicId = useActiveClinicId();
  const currentDoctorId =
    effectiveRole === 'doctor' && clinicRole?.role === 'doctor' && clinicRole.active
      ? clinicRole.doctor_id
      : null;
  const [filter, setFilter] = useState<HistoryFilter>({ phone: '', name: '', age: '', date: '' });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [patients, setPatients] = useState<PatientHistoryApiRow[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [selectedPatient, setSelectedPatient] = useState<PatientHistoryApiRow | null>(null);
  const activeSearchControllerRef = useRef<AbortController | null>(null);
  const [editingRowKey, setEditingRowKey] = useState<string | null>(null);
  const [draftStatus, setDraftStatus] = useState<EditableAppointmentStatus>('confirmed');
  const [savingStatus, setSavingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusSuccess, setStatusSuccess] = useState<string | null>(null);
  const statusEditSequenceRef = useRef(0);
  const statusSaveRef = useRef<number | null>(null);
  const lookupWasAppliedRef = useRef(false);
  const hasInitialLookup = initialLookup !== undefined;
  const initialPhone = initialLookup?.phone.trim() ?? '';
  const initialAppointmentId = initialLookup?.appointmentId?.trim() || undefined;
  const initialClinicId = initialLookup?.clinicId?.trim() || undefined;

  const resetStatusEditor = useCallback(() => {
    statusEditSequenceRef.current += 1;
    statusSaveRef.current = null;
    setEditingRowKey(null);
    setSavingStatus(false);
    setStatusError(null);
    setStatusSuccess(null);
  }, []);

  const closeDetails = useCallback(() => {
    resetStatusEditor();
    setSelectedPatient(null);
  }, [resetStatusEditor]);

  const isSearchDisabled = useMemo(() => {
    return !filter.phone.trim() && !filter.name.trim() && !filter.age.trim() && !filter.date;
  }, [filter]);

  useEffect(() => {
    if (!selectedPatient) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (editingRowKey) {
          resetStatusEditor();
          return;
        }
        closeDetails();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedPatient, editingRowKey, closeDetails, resetStatusEditor]);

  function canEditStatus(row: PatientHistoryItemApiRow): boolean {
    if (!appointmentIdForHistory(row)) return false;
    if (effectiveRole === 'admin') return true;
    return (
      effectiveRole === 'doctor' && Boolean(currentDoctorId && row.doctor_id === currentDoctorId)
    );
  }

  const runSearch = useCallback(
    async (searchFilter: HistoryFilter, autoOpen?: { appointmentId?: string | undefined }) => {
      if (!clinicId) {
        setError('Clinic context is missing. Please sign out and sign in again.');
        return;
      }

      activeSearchControllerRef.current?.abort();
      closeDetails();
      const controller = new AbortController();
      activeSearchControllerRef.current = controller;
      setLoading(true);
      setError(null);

      try {
        const ageInput = searchFilter.age.trim();
        const age = ageInput ? Number.parseInt(ageInput, 10) : undefined;
        if (ageInput && Number.isNaN(age)) {
          setError('Age must be a valid integer.');
          setPatients([]);
          setHasSearched(true);
          return;
        }

        const rows = await searchPatientHistory(
          clinicId,
          {
            ...(searchFilter.phone.trim() ? { phone: searchFilter.phone.trim() } : {}),
            ...(searchFilter.name.trim() ? { name: searchFilter.name.trim() } : {}),
            ...(age !== undefined ? { age } : {}),
            ...(searchFilter.date ? { date: searchFilter.date } : {}),
          },
          controller.signal,
        );

        if (controller.signal.aborted || activeSearchControllerRef.current !== controller) {
          return;
        }

        setPatients(rows);
        const matchingPatients = autoOpen
          ? autoOpen.appointmentId
            ? rows.filter((patient) =>
                patient.history.some(
                  (row) => appointmentIdForHistory(row) === autoOpen.appointmentId,
                ),
              )
            : rows
          : [];
        setSelectedPatient(matchingPatients.length === 1 ? matchingPatients[0]! : null);
        setHasSearched(true);
      } catch (err) {
        if (
          isAbortError(err) ||
          controller.signal.aborted ||
          activeSearchControllerRef.current !== controller
        ) {
          return;
        }
        setPatients([]);
        setSelectedPatient(null);
        setHasSearched(true);
        setError(err instanceof Error ? err.message : 'Unable to fetch patient history.');
      } finally {
        if (activeSearchControllerRef.current === controller) {
          activeSearchControllerRef.current = null;
          setLoading(false);
        }
      }
    },
    [clinicId, closeDetails],
  );

  useEffect(() => {
    activeSearchControllerRef.current?.abort();
    activeSearchControllerRef.current = null;
    setLoading(false);
    setError(null);
    setPatients([]);
    setHasSearched(false);
    setSelectedPatient(null);
    resetStatusEditor();

    const matchesClinic = !initialClinicId || initialClinicId === clinicId;
    const initialFilter = {
      phone: matchesClinic ? initialPhone : '',
      name: '',
      age: '',
      date: '',
    };
    if (hasInitialLookup || lookupWasAppliedRef.current) {
      setFilter(initialFilter);
    }
    lookupWasAppliedRef.current = hasInitialLookup;
    if (
      clinicId &&
      matchesClinic &&
      initialPhone &&
      (effectiveRole === 'admin' || effectiveRole === 'doctor')
    ) {
      void runSearch(initialFilter, { appointmentId: initialAppointmentId });
    }

    return () => {
      activeSearchControllerRef.current?.abort();
      activeSearchControllerRef.current = null;
      statusEditSequenceRef.current += 1;
      statusSaveRef.current = null;
    };
  }, [
    clinicId,
    currentDoctorId,
    effectiveRole,
    hasInitialLookup,
    initialPhone,
    initialAppointmentId,
    initialClinicId,
    resetStatusEditor,
    runSearch,
  ]);

  async function onSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runSearch(filter);
  }

  function startStatusEdit(row: PatientHistoryItemApiRow) {
    if (!canEditStatus(row) || statusSaveRef.current !== null) return;
    resetStatusEditor();
    setEditingRowKey(`${row.kind}-${row.id}`);
    setDraftStatus(
      STATUS_OPTIONS.find((option) => option.value === row.status)?.value ?? 'confirmed',
    );
  }

  async function saveStatus(row: PatientHistoryItemApiRow) {
    const appointmentId = appointmentIdForHistory(row);
    if (!canEditStatus(row) || !clinicId || !appointmentId || statusSaveRef.current !== null)
      return;
    const sequence = statusEditSequenceRef.current;
    statusSaveRef.current = sequence;
    setSavingStatus(true);
    setStatusError(null);
    setStatusSuccess(null);
    try {
      const result = await updateAppointmentStatus(clinicId, appointmentId, draftStatus);
      if (statusEditSequenceRef.current !== sequence) return;
      const updatePatient = (patient: PatientHistoryApiRow): PatientHistoryApiRow => ({
        ...patient,
        history: patient.history.map((item) =>
          appointmentIdForHistory(item) === appointmentId
            ? { ...item, status: result.appointment.status }
            : item,
        ),
      });
      setPatients((current) => current.map(updatePatient));
      setSelectedPatient((current) => (current ? updatePatient(current) : current));
      setEditingRowKey(null);
      setStatusSuccess('Appointment status updated.');
    } catch (err) {
      if (statusEditSequenceRef.current === sequence) {
        setStatusError(err instanceof Error ? err.message : 'Unable to update appointment status.');
      }
    } finally {
      if (statusEditSequenceRef.current === sequence) {
        statusSaveRef.current = null;
        setSavingStatus(false);
      }
    }
  }

  return (
    <>
      <div className="mb-5">
        <h1 className="text-[26px] font-black tracking-tight text-slate-900">Patient History</h1>
        <p className="mt-1 text-sm text-slate-500">
          Search by phone number, patient name, age, or appointment date. Click a patient name bar
          to open full history.
        </p>
      </div>

      <form
        onSubmit={onSearch}
        className="mb-5 rounded-[22px] border border-slate-200 bg-white p-5 shadow-sm"
      >
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <label
            className="text-xs font-bold uppercase tracking-wide text-slate-500"
            htmlFor="history-phone"
          >
            Phone
            <input
              id="history-phone"
              value={filter.phone}
              onChange={(e) => setFilter((prev) => ({ ...prev, phone: e.target.value }))}
              placeholder="e.g. 9876055810"
              className="mt-1.5 w-full rounded-[12px] border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
            />
          </label>

          <label
            className="text-xs font-bold uppercase tracking-wide text-slate-500"
            htmlFor="history-name"
          >
            Patient Name
            <input
              id="history-name"
              value={filter.name}
              onChange={(e) => setFilter((prev) => ({ ...prev, name: e.target.value }))}
              placeholder="e.g. Ramesh"
              className="mt-1.5 w-full rounded-[12px] border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
            />
          </label>

          <label
            className="text-xs font-bold uppercase tracking-wide text-slate-500"
            htmlFor="history-age"
          >
            Age
            <input
              id="history-age"
              value={filter.age}
              onChange={(e) => setFilter((prev) => ({ ...prev, age: e.target.value }))}
              placeholder="e.g. 38"
              inputMode="numeric"
              className="mt-1.5 w-full rounded-[12px] border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
            />
          </label>

          <div className="min-w-0">
            <label className="text-xs font-bold uppercase tracking-wide text-slate-500" htmlFor="history-date">
              Date
            </label>
            <DateInput
              id="history-date"
              value={filter.date}
              onValueChange={(date) => setFilter((prev) => ({ ...prev, date }))}
              className="mt-1.5 w-full rounded-[12px] border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 focus-within:border-brand-600 focus-within:ring-2 focus-within:ring-brand-600/20"
            />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-slate-500">
            Enter any field to search. Date finds appointments in any status.
          </p>
          <button
            type="submit"
            disabled={loading || isSearchDisabled}
            className="rounded-[12px] bg-brand-700 px-4 py-2.5 text-sm font-extrabold text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? 'Searching...' : 'Search History'}
          </button>
        </div>
      </form>

      {loading ? (
        <LoadingState
          title="Searching patient history"
          description="Fetching records from clinic database."
        />
      ) : null}

      {!loading && error ? <ErrorState title="Search failed" description={error} /> : null}

      {!loading && !error && hasSearched && patients.length === 0 ? (
        <div className="rounded-[22px] border border-dashed border-slate-300 bg-slate-50 px-8 py-12 text-center">
          <p className="text-base font-bold text-slate-900">No patient records found</p>
          <p className="mt-2 text-sm text-slate-500">
            Try a different phone, name, age, or appointment date.
          </p>
        </div>
      ) : null}

      {!loading && !error && patients.length > 0 ? (
        <div className="grid gap-3">
          {patients.map((patient) => {
            const latestVisit = latestVisitedAt(patient.history, clinicTimezone);

            return (
              <button
                key={patient.id}
                type="button"
                onClick={() => {
                  resetStatusEditor();
                  setSelectedPatient(patient);
                }}
                className="w-full rounded-[18px] border border-slate-200 bg-white p-4 text-left shadow-sm transition hover:border-brand-200 hover:bg-brand-50/40"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-extrabold text-slate-900">{patient.name}</h2>
                    <p className="mt-1 text-sm text-slate-500">
                      {patient.phone ?? 'No phone'}
                      {patient.age !== null ? ` · ${patient.age} yrs` : ''}
                      {patient.gender ? ` · ${patient.gender}` : ''}
                    </p>
                    <p
                      className={`mt-1 text-xs font-semibold ${latestVisit ? 'text-brand-700' : 'text-slate-400'}`}
                    >
                      {latestVisit ? `Last visited: ${latestVisit}` : 'No completed visit yet'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-bold text-slate-600">
                      {patient.history.length} {patient.history.length === 1 ? 'record' : 'records'}
                    </span>
                    <span className="rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-bold text-brand-700">
                      View details
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      ) : null}

      {selectedPatient ? (
        <div
          className="fixed inset-0 z-20 grid place-items-center bg-slate-900/55 p-3 sm:p-5"
          role="dialog"
          aria-modal="true"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              closeDetails();
            }
          }}
        >
          <div className="max-h-[88vh] w-full max-w-[1200px] overflow-hidden rounded-[22px] bg-white shadow-2xl">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="text-xl font-black text-slate-900">{selectedPatient.name}</h2>
                <p className="mt-1 text-sm text-slate-500">
                  {selectedPatient.phone ?? 'No phone'}
                  {selectedPatient.age !== null ? ` · ${selectedPatient.age} yrs` : ''}
                  {selectedPatient.gender ? ` · ${selectedPatient.gender}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-bold text-slate-600">
                  {selectedPatient.history.length}{' '}
                  {selectedPatient.history.length === 1 ? 'record' : 'records'}
                </span>
                <button
                  type="button"
                  onClick={closeDetails}
                  className="rounded-[11px] border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-extrabold text-slate-600 hover:bg-slate-100"
                >
                  Close
                </button>
              </div>
            </div>

            <div className="max-h-[70vh] overflow-auto p-5">
              {statusError ? (
                <p
                  role="alert"
                  className="mb-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-700"
                >
                  {statusError}
                </p>
              ) : null}
              {statusSuccess ? (
                <p
                  role="status"
                  className="mb-3 rounded-xl bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-800"
                >
                  {statusSuccess}
                </p>
              ) : null}
              {selectedPatient.history.length === 0 ? (
                <p className="text-sm text-slate-500">No appointments or visits recorded yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-[1040px] w-full border-collapse">
                    <thead>
                      <tr>
                        <th className="border-b border-slate-100 px-2 py-2 text-left text-[11px] font-extrabold uppercase tracking-wide text-slate-400">
                          Date
                        </th>
                        <th className="border-b border-slate-100 px-2 py-2 text-left text-[11px] font-extrabold uppercase tracking-wide text-slate-400">
                          Phone
                        </th>
                        <th className="border-b border-slate-100 px-2 py-2 text-left text-[11px] font-extrabold uppercase tracking-wide text-slate-400">
                          Type
                        </th>
                        <th className="border-b border-slate-100 px-2 py-2 text-left text-[11px] font-extrabold uppercase tracking-wide text-slate-400">
                          Doctor
                        </th>
                        <th className="border-b border-slate-100 px-2 py-2 text-left text-[11px] font-extrabold uppercase tracking-wide text-slate-400">
                          Service
                        </th>
                        <th className="border-b border-slate-100 px-2 py-2 text-left text-[11px] font-extrabold uppercase tracking-wide text-slate-400">
                          Reason
                        </th>
                        <th className="border-b border-slate-100 px-2 py-2 text-left text-[11px] font-extrabold uppercase tracking-wide text-slate-400">
                          Examination
                        </th>
                        <th className="sticky right-0 z-10 border-b border-slate-100 bg-white px-2 py-2 text-left text-[11px] font-extrabold uppercase tracking-wide text-slate-400 shadow-[-8px_0_12px_-12px_rgba(15,23,42,0.35)]">
                          Status
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedPatient.history.map((row) => (
                        <tr key={`${row.kind}-${row.id}`} className="group even:bg-slate-50">
                          <td className="px-2 py-2 text-sm text-slate-700">
                            {formatDateTime(row, clinicTimezone)}
                          </td>
                          <td className="whitespace-nowrap px-2 py-2 text-sm text-slate-700">
                            {selectedPatient.phone ?? 'No phone'}
                          </td>
                          <td className="px-2 py-2 text-sm font-semibold text-slate-900">
                            {row.kind === 'visit' ? 'Visit' : 'Appointment'}
                          </td>
                          <td className="px-2 py-2 text-sm text-slate-700">
                            {formatDoctorName(row.doctor_name)}
                          </td>
                          <td className="px-2 py-2 text-sm text-slate-700">
                            {row.clinic_service_name}
                          </td>
                          <td className="px-2 py-2 text-sm text-slate-700">
                            {row.reason_for_visit}
                          </td>
                          <td className="px-2 py-2 text-sm text-slate-700">
                            {row.kind === 'visit' ||
                            row.status === 'visited' ||
                            hasClinicalDetails(row) ? (
                              <div className="space-y-1">
                                <p>
                                  <span className="font-semibold text-slate-900">Notes:</span>{' '}
                                  {formatClinicalField(row.examination_notes)}
                                </p>
                                <p>
                                  <span className="font-semibold text-slate-900">Diagnosis:</span>{' '}
                                  {formatClinicalField(row.diagnosis)}
                                </p>
                                <p>
                                  <span className="font-semibold text-slate-900">Advice:</span>{' '}
                                  {formatClinicalField(row.advice)}
                                </p>
                              </div>
                            ) : (
                              <span className="text-xs font-semibold text-slate-400">
                                No examination recorded
                              </span>
                            )}
                          </td>
                          <td className="sticky right-0 bg-white px-2 py-2 text-sm text-slate-700 shadow-[-8px_0_12px_-12px_rgba(15,23,42,0.35)] group-even:bg-slate-50">
                            {canEditStatus(row) && editingRowKey === `${row.kind}-${row.id}` ? (
                              <div className="min-w-[160px] space-y-2">
                                <select
                                  autoFocus
                                  aria-label={`Appointment status for ${formatDateTime(row, clinicTimezone)}`}
                                  value={draftStatus}
                                  disabled={savingStatus}
                                  onChange={(event) =>
                                    setDraftStatus(event.target.value as EditableAppointmentStatus)
                                  }
                                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-600 focus:ring-2 focus:ring-brand-600/20"
                                >
                                  {STATUS_OPTIONS.map((option) => (
                                    <option key={option.value} value={option.value}>
                                      {option.label}
                                    </option>
                                  ))}
                                </select>
                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    aria-label="Save appointment status"
                                    disabled={savingStatus || draftStatus === row.status}
                                    onClick={() => void saveStatus(row)}
                                    className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-brand-800 disabled:opacity-50"
                                  >
                                    {savingStatus ? 'Saving…' : 'Save'}
                                  </button>
                                  <button
                                    type="button"
                                    aria-label="Cancel editing status"
                                    disabled={savingStatus}
                                    onClick={resetStatusEditor}
                                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex min-w-[120px] items-center justify-between gap-3">
                                <span>{statusLabel(row.status ?? 'visited')}</span>
                                {canEditStatus(row) ? (
                                  <button
                                    type="button"
                                    aria-label={`Edit appointment status for ${formatDateTime(row, clinicTimezone)}`}
                                    title="Edit appointment status"
                                    disabled={savingStatus}
                                    onClick={() => startStatusEdit(row)}
                                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 focus:outline-none focus:ring-2 focus:ring-brand-600/20 disabled:opacity-50"
                                  >
                                    <svg
                                      aria-hidden="true"
                                      className="h-4 w-4"
                                      viewBox="0 0 20 20"
                                      fill="none"
                                    >
                                      <path
                                        d="M4 13.75V16h2.25L14.4 7.85l-2.25-2.25L4 13.75Zm6.9-6.9 2.25 2.25"
                                        stroke="currentColor"
                                        strokeWidth="1.6"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                      />
                                    </svg>
                                  </button>
                                ) : null}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
