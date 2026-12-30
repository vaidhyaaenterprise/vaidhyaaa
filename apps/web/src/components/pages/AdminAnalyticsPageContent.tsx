'use client';

import { formatDoctorName } from '@/lib/doctor-name';

import { useEffect, useId, useMemo, useRef, useState } from 'react';

import { AnalyticsDashboard } from '@/components/AnalyticsDashboard';
import { useAuth } from '@/components/auth/AuthProvider';
import { DateInput } from '@/components/ui/DateInput';
import { ErrorState, LoadingState } from '@/components/ui/StateViews';
import {
  fetchAdminAnalytics,
  type AdminAnalyticsQuery,
  type AdminAnalyticsResponse,
} from '@/lib/api/admin-analytics';
import { formatCalendarDate } from '@/lib/clinic-time';
import { getClinicDate } from '@/lib/home-dashboard';

const RANGE_PRESETS = [
  { value: 'week', label: '7 days' },
  { value: 'month', label: '1 month' },
  { value: 'year', label: '1 year' },
] as const;

type RangePreset = (typeof RANGE_PRESETS)[number]['value'];

type Filters = {
  doctorId: string;
  from: string;
  to: string;
  preset: RangePreset | null;
};

type LoadState =
  | { status: 'loading' }
  | { status: 'error' }
  | {
      status: 'ready';
      identity: string;
      response: AdminAnalyticsResponse;
      refreshing: boolean;
      updateFailed: boolean;
    };

const DEFAULT_FILTERS: Filters = { doctorId: 'all', from: '', to: '', preset: 'month' };
const INPUT_CLASS =
  'mt-1.5 block min-h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100 disabled:bg-slate-50 disabled:text-slate-400';
const PRIMARY_BUTTON =
  'rounded-xl bg-brand-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-50';
const SECONDARY_BUTTON =
  'rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';

function queryFor(filters: Filters): AdminAnalyticsQuery {
  return {
    ...(filters.doctorId !== 'all' ? { doctor_id: filters.doctorId } : {}),
    ...(filters.from && filters.to ? { from: filters.from, to: filters.to } : {}),
  };
}

function sameFilters(left: Filters, right: Filters) {
  return left.doctorId === right.doctorId && left.from === right.from && left.to === right.to;
}

function inclusiveRangeDays(from: string, to: string) {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  return Math.floor((end - start) / 86_400_000) + 1;
}

function datesForPreset(preset: RangePreset, timezone: string | undefined) {
  // With no dates the API uses the clinic's current calendar month.
  if (preset === 'month') return { from: '', to: '' };
  if (!timezone) return null;

  const today = getClinicDate(new Date(), timezone);
  if (preset === 'year') {
    const year = today.slice(0, 4);
    return { from: `${year}-01-01`, to: `${year}-12-31` };
  }

  const from = new Date(`${today}T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - 6);
  return { from: from.toISOString().slice(0, 10), to: today };
}

export function AdminAnalyticsPageContent() {
  const { clinicRole, me } = useAuth();
  const clinicId =
    clinicRole?.active && clinicRole.role === 'clinic_admin' ? clinicRole.clinic_id : null;
  const authorized = Boolean(clinicId);
  const identity = JSON.stringify([me?.user.id, clinicId, clinicRole?.role, clinicRole?.active]);
  const [filtersIdentity, setFiltersIdentity] = useState(identity);
  const [draftFilters, setDraftFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [dateFieldVersion, setDateFieldVersion] = useState(0);
  const [appliedFilters, setAppliedFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [filterError, setFilterError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [loadState, setLoadState] = useState<LoadState>({ status: 'loading' });
  const generation = useRef(0);
  const dateFieldId = useId();

  useEffect(() => {
    setFiltersIdentity(identity);
    setDraftFilters(DEFAULT_FILTERS);
    setAppliedFilters(DEFAULT_FILTERS);
    setFilterError('');
  }, [identity]);

  const requestFilters = filtersIdentity === identity ? appliedFilters : DEFAULT_FILTERS;

  useEffect(() => {
    generation.current += 1;
    const requestGeneration = generation.current;

    if (!clinicId || !authorized) {
      setLoadState({ status: 'error' });
      return;
    }

    const controller = new AbortController();
    setLoadState((previous) =>
      previous.status === 'ready' && previous.identity === identity
        ? { ...previous, refreshing: true, updateFailed: false }
        : { status: 'loading' },
    );

    void fetchAdminAnalytics(clinicId, queryFor(requestFilters), controller.signal)
      .then((response) => {
        if (!controller.signal.aborted && generation.current === requestGeneration) {
          setLoadState({
            status: 'ready',
            identity,
            response,
            refreshing: false,
            updateFailed: false,
          });
        }
      })
      .catch(() => {
        if (controller.signal.aborted || generation.current !== requestGeneration) return;
        setLoadState((previous) =>
          previous.status === 'ready' && previous.identity === identity
            ? { ...previous, refreshing: false, updateFailed: true }
            : { status: 'error' },
        );
      });

    return () => controller.abort();
  }, [
    clinicId,
    authorized,
    identity,
    requestFilters.doctorId,
    requestFilters.from,
    requestFilters.to,
    reloadKey,
  ]);

  const readyState =
    loadState.status === 'ready' && loadState.identity === identity ? loadState : null;
  const response = readyState?.response ?? null;
  const refreshing = readyState?.refreshing ?? false;
  const timezone = response?.filters.timezone;
  const doctors = useMemo(
    () =>
      [...(response?.doctors ?? [])].sort(
        (left, right) =>
          Number(right.active) - Number(left.active) || left.name.localeCompare(right.name),
      ),
    [response?.doctors],
  );

  function applySelection(filters: Filters) {
    setFilterError('');
    setDraftFilters(filters);
    if (sameFilters(filters, appliedFilters)) {
      setReloadKey((value) => value + 1);
    } else {
      setAppliedFilters(filters);
    }
  }

  function selectPreset(preset: RangePreset) {
    const dates = datesForPreset(preset, timezone);
    if (dates) {
      setDateFieldVersion((version) => version + 1);
      applySelection({ ...draftFilters, ...dates, preset });
    }
  }

  function applyFilters() {
    if (Boolean(draftFilters.from) !== Boolean(draftFilters.to)) {
      setFilterError('Select both From and To dates, or leave both blank for the current month.');
      return;
    }
    if (draftFilters.from && draftFilters.to && draftFilters.from > draftFilters.to) {
      setFilterError('From date must be on or before To date.');
      return;
    }
    if (
      draftFilters.from &&
      draftFilters.to &&
      inclusiveRangeDays(draftFilters.from, draftFilters.to) > 366
    ) {
      setFilterError('Select a date range of 366 days or less.');
      return;
    }

    applySelection(draftFilters.from ? draftFilters : { ...draftFilters, preset: 'month' });
  }

  function resetFilters() {
    setDateFieldVersion((version) => version + 1);
    setDraftFilters(DEFAULT_FILTERS);
    setFilterError('');
    if (sameFilters(appliedFilters, DEFAULT_FILTERS)) {
      if (loadState.status === 'error' || readyState?.updateFailed) {
        setReloadKey((value) => value + 1);
      }
    } else {
      setAppliedFilters(DEFAULT_FILTERS);
    }
  }

  const selectedDoctor = response?.filters.doctor_id
    ? doctors.find((doctor) => doctor.id === response.filters.doctor_id)
    : null;
  const scopeLabel = response
    ? `${
        selectedDoctor
          ? formatDoctorName(selectedDoctor.name)
          : response.filters.doctor_id
            ? 'Selected doctor'
            : 'All doctors'
      } · ${
        response.filters.defaulted_to_current_month
          ? 'Current month'
          : `${formatCalendarDate(response.filters.from ?? appliedFilters.from)} to ${formatCalendarDate(response.filters.to ?? appliedFilters.to)}`
      }`
    : null;

  return (
    <div className="min-w-0 space-y-5">
      <div>
        <h1 className="text-[26px] font-black tracking-tight text-slate-900">Clinic Analytics</h1>
        <p className="mt-1 text-sm text-slate-500">
          Review confirmed and visited appointment analytics across doctors in your clinic.
        </p>
      </div>

      {!authorized ? (
        <ErrorState
          title="Clinic admin access required"
          description="Sign in as an active clinic administrator to view clinic analytics."
        />
      ) : (
        <>
          <section
            aria-label="Analytics filters"
            className="rounded-[22px] border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-100 pb-4">
              <span className="text-xs font-extrabold uppercase tracking-wide text-slate-500">
                Date range
              </span>
              <div
                role="group"
                aria-label="Date range presets"
                className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1"
              >
                {RANGE_PRESETS.map(({ value, label }) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={draftFilters.preset === value}
                    disabled={!timezone && value !== 'month'}
                    onClick={() => selectPreset(value)}
                    className={`min-h-9 rounded-[10px] border px-3 text-sm font-bold transition-colors disabled:opacity-50 max-sm:min-h-11 ${
                      draftFilters.preset === value
                        ? 'border-brand-600 bg-brand-50 text-brand-700'
                        : 'border-transparent bg-white text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <form
              className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-[minmax(12rem,1.2fr)_1fr_1fr_auto] xl:items-end"
              onSubmit={(event) => {
                event.preventDefault();
                applyFilters();
              }}
            >
              <label className="min-w-0 text-xs font-extrabold uppercase tracking-wide text-slate-500">
                Doctor
                <select
                  value={draftFilters.doctorId}
                  onChange={(event) =>
                    setDraftFilters((current) => ({
                      ...current,
                      doctorId: event.target.value,
                    }))
                  }
                  className={`${INPUT_CLASS} normal-case`}
                >
                  <option value="all">All doctors</option>
                  {doctors.map((doctor) => (
                    <option key={doctor.id} value={doctor.id}>
                      {formatDoctorName(doctor.name)}
                      {doctor.active ? '' : ' (Inactive)'}
                    </option>
                  ))}
                </select>
              </label>
              <div className="min-w-0">
                <label htmlFor={`${dateFieldId}-from`} className="text-xs font-extrabold uppercase tracking-wide text-slate-500">
                  From
                </label>
                <DateInput
                  key={`${identity}:${dateFieldVersion}`}
                  id={`${dateFieldId}-from`}
                  calendarLabel="Open start date calendar"
                  value={draftFilters.from}
                  max={draftFilters.to || undefined}
                  onValueChange={(date) =>
                    setDraftFilters((current) => ({
                      ...current,
                      from: date,
                      preset: null,
                    }))
                  }
                  className={`${INPUT_CLASS} focus-within:border-brand-600 focus-within:ring-2 focus-within:ring-brand-100`}
                />
              </div>
              <div className="min-w-0">
                <label htmlFor={`${dateFieldId}-to`} className="text-xs font-extrabold uppercase tracking-wide text-slate-500">
                  To
                </label>
                <DateInput
                  key={`${identity}:${dateFieldVersion}`}
                  id={`${dateFieldId}-to`}
                  calendarLabel="Open end date calendar"
                  value={draftFilters.to}
                  min={draftFilters.from || undefined}
                  onValueChange={(date) =>
                    setDraftFilters((current) => ({
                      ...current,
                      to: date,
                      preset: null,
                    }))
                  }
                  className={`${INPUT_CLASS} focus-within:border-brand-600 focus-within:ring-2 focus-within:ring-brand-100`}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="submit" className={PRIMARY_BUTTON}>
                  Apply filters
                </button>
                <button type="button" onClick={resetFilters} className={SECONDARY_BUTTON}>
                  Reset
                </button>
              </div>
            </form>
            {filterError ? (
              <p role="alert" className="mt-3 text-sm font-semibold text-red-700">
                {filterError}
              </p>
            ) : null}
            <p className="mt-3 text-xs text-slate-500">
              Leave both dates blank to view the current month. Custom ranges require both dates and
              can cover up to 366 days.
            </p>
          </section>

          {loadState.status === 'loading' || !response ? (
            loadState.status === 'error' ? (
              <ErrorState
                title="Could not load clinic analytics"
                description="The analytics service is temporarily unavailable. Please try again."
              >
                <button
                  type="button"
                  onClick={() => setReloadKey((value) => value + 1)}
                  className={PRIMARY_BUTTON}
                >
                  Retry
                </button>
              </ErrorState>
            ) : (
              <LoadingState
                title="Loading clinic analytics"
                description="Calculating appointment trends for your clinic."
              />
            )
          ) : (
            <>
              {readyState?.updateFailed ? (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
                >
                  <span>Could not update analytics. The previous results are still displayed.</span>
                  <button
                    type="button"
                    onClick={() => setReloadKey((value) => value + 1)}
                    className={SECONDARY_BUTTON}
                  >
                    Retry
                  </button>
                </div>
              ) : null}
              <div className="relative isolate">
                <section aria-label="Analytics results" aria-busy={refreshing} inert={refreshing}>
                  {scopeLabel ? (
                    <p className="mb-5 text-xs font-bold uppercase tracking-wide text-slate-500">
                      Showing {scopeLabel}
                    </p>
                  ) : null}
                  <AnalyticsDashboard
                    analytics={response.analytics}
                    scope={
                      response.filters.defaulted_to_current_month ? 'current-month' : 'custom-range'
                    }
                    chartIdPrefix="admin-"
                    testIdPrefix="admin"
                  />
                </section>
                {refreshing ? (
                  <div className="absolute inset-0 z-20 bg-slate-50/80 px-4 py-6 backdrop-blur-[2px]">
                    <div className="sticky top-6 mx-auto w-full max-w-sm">
                      <LoadingState title="Loading analytics" />
                    </div>
                  </div>
                ) : null}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
