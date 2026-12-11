'use client';

import { useEffect, useRef, useState } from 'react';

import { useAuth } from '@/components/auth/AuthProvider';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/StateViews';
import { formatDoctorName } from '@/lib/doctor-name';
import { formatActivitySummary } from '@/lib/activity-display';
import { fetchDoctorActivity, type DoctorActivityPage } from '@/lib/api/doctor-activity';
import {
  fetchClinicActivity,
  type ClinicActivityEntry,
  type ClinicActivityQuery,
} from '@/lib/api/clinic-activity';

type Filters = { from: string; to: string; order: 'desc' | 'asc'; actor: string };
type ActivityPage = Omit<DoctorActivityPage, 'entries'> & {
  entries: Array<
    DoctorActivityPage['entries'][number] &
      Partial<Pick<ClinicActivityEntry, 'actorRole' | 'actorName' | 'doctorId'>>
  >;
  doctors?: Array<{ id: string; name: string }>;
};
type LoadState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; identity: string; page: ActivityPage };

const DEFAULT_FILTERS: Filters = { from: '', to: '', order: 'desc', actor: 'all' };
const INPUT_CLASS =
  'mt-1.5 block min-h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100 disabled:bg-slate-50 disabled:text-slate-400';
const PRIMARY_BUTTON =
  'rounded-xl bg-brand-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-50';
const SECONDARY_BUTTON =
  'rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';

function queryFor(filters: Filters, adminMode: boolean, cursor?: string): ClinicActivityQuery {
  return {
    ...(adminMode && filters.actor === 'clinic_admin'
      ? { actor_role: 'clinic_admin' as const }
      : {}),
    ...(adminMode && filters.actor !== 'all' && filters.actor !== 'clinic_admin'
      ? { doctor_id: filters.actor }
      : {}),
    ...(filters.from ? { from: filters.from } : {}),
    ...(filters.to ? { to: filters.to } : {}),
    order: filters.order,
    ...(cursor ? { cursor } : {}),
  };
}

function activityDate(value: string, timezone: string, includeTime = false) {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: timezone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(includeTime ? { hour: 'numeric', minute: '2-digit' } : {}),
  }).format(new Date(value));
}

export function ActivityLog({ mode }: { mode: 'doctor' | 'clinic_admin' }) {
  const adminMode = mode === 'clinic_admin';
  const { clinicRole, me } = useAuth();
  const clinicId =
    clinicRole?.active && clinicRole.role === mode && (adminMode || clinicRole.doctor_id)
      ? clinicRole.clinic_id
      : null;
  const doctorId = clinicId && !adminMode ? clinicRole?.doctor_id : null;
  const authorized = Boolean(clinicId && (adminMode || doctorId));
  const identity = JSON.stringify([mode, me?.user.id, clinicId, doctorId]);
  const currentIdentity = useRef(identity);
  currentIdentity.current = identity;
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [filterError, setFilterError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [loadState, setLoadState] = useState<LoadState>({ status: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const [moreState, setMoreState] = useState<'idle' | 'loading' | 'error'>('idle');
  const generation = useRef(0);
  const moreController = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      moreController.current?.abort();
    };
  }, []);

  useEffect(() => {
    setFilters(DEFAULT_FILTERS);
    setFilterError('');
  }, [identity]);

  useEffect(() => {
    generation.current += 1;
    const requestGeneration = generation.current;
    moreController.current?.abort();
    setMoreState('idle');
    if (!clinicId || !authorized) {
      setRefreshing(false);
      setLoadState({ status: 'error' });
      return;
    }
    const controller = new AbortController();
    setLoadState((previous) =>
      previous.status === 'ready' && previous.identity === identity
        ? previous
        : { status: 'loading' },
    );
    setRefreshing(true);
    const fetchActivity = adminMode ? fetchClinicActivity : fetchDoctorActivity;
    void fetchActivity(clinicId, queryFor(filters, adminMode), controller.signal)
      .then((page) => {
        if (!controller.signal.aborted && generation.current === requestGeneration) {
          setLoadState({ status: 'ready', identity, page });
          setRefreshing(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted && generation.current === requestGeneration) {
          setLoadState({ status: 'error' });
          setRefreshing(false);
        }
      });
    return () => controller.abort();
  }, [clinicId, authorized, adminMode, identity, filters, reloadKey]);

  const page =
    loadState.status === 'ready' && loadState.identity === identity ? loadState.page : null;
  const hasDateFilter = Boolean(filters.from || filters.to);
  const hasFilters = hasDateFilter || (adminMode && filters.actor !== 'all');

  function applyFilters(nextFilters: Filters) {
    if (!page) return;
    if (
      (nextFilters.from && nextFilters.from < page.earliestDate) ||
      (nextFilters.to && nextFilters.to < page.earliestDate) ||
      nextFilters.from > page.todayDate ||
      nextFilters.to > page.todayDate
    ) {
      setFilterError('Choose dates within the last three months, up to today.');
      return;
    }
    if (nextFilters.from && nextFilters.to && nextFilters.from > nextFilters.to) {
      setFilterError('From date must be on or before To date.');
      return;
    }
    setFilterError('');
    setFilters((current) =>
      current.from === nextFilters.from &&
      current.to === nextFilters.to &&
      current.order === nextFilters.order &&
      current.actor === nextFilters.actor
        ? current
        : nextFilters,
    );
  }

  async function loadMore() {
    if (!clinicId || !page?.nextCursor || moreState === 'loading') return;
    const controller = new AbortController();
    moreController.current?.abort();
    moreController.current = controller;
    const requestGeneration = generation.current;
    setMoreState('loading');
    try {
      const fetchActivity = adminMode ? fetchClinicActivity : fetchDoctorActivity;
      const next = await fetchActivity(
        clinicId,
        queryFor(filters, adminMode, page.nextCursor),
        controller.signal,
      );
      if (
        controller.signal.aborted ||
        generation.current !== requestGeneration ||
        currentIdentity.current !== identity
      )
        return;
      setLoadState((previous) => {
        if (previous.status !== 'ready' || previous.identity !== identity) return previous;
        const existing = new Set(previous.page.entries.map((entry) => entry.id));
        return {
          ...previous,
          page: {
            ...next,
            entries: [
              ...previous.page.entries,
              ...next.entries.filter((entry) => !existing.has(entry.id)),
            ],
          },
        };
      });
      setMoreState('idle');
    } catch {
      if (
        !controller.signal.aborted &&
        generation.current === requestGeneration &&
        currentIdentity.current === identity
      )
        setMoreState('error');
    }
  }

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-black tracking-tight text-slate-900">Activity Log</h1>
          <p className="mt-1 text-sm text-slate-500">
            {adminMode
              ? 'Clinic admin and doctor sign-ins, sign-outs, and saved changes from the last three months.'
              : 'Your sign-ins, sign-outs, and saved changes from the last three months.'}{' '}
            Recorded entries are read-only.
          </p>
        </div>
      </div>

      {!authorized ? (
        <ErrorState
          title={adminMode ? 'Clinic admin access required' : 'Doctor profile not linked'}
          description={
            adminMode
              ? 'Sign in as a clinic administrator to view activity for your clinic.'
              : 'Your doctor login is not linked to an active clinic profile. Contact the clinic administrator.'
          }
        />
      ) : (
        <>
          <div className="rounded-[22px] border border-slate-200 bg-white p-5 shadow-sm">
            <div
              className={`grid min-w-0 gap-4 sm:grid-cols-2 ${adminMode ? 'xl:grid-cols-[minmax(12rem,1.2fr)_1fr_1fr_1fr_auto]' : 'xl:grid-cols-[1fr_1fr_1fr_auto]'} xl:items-end`}
            >
              {adminMode ? (
                <label className="min-w-0 text-xs font-extrabold uppercase tracking-wide text-slate-500">
                  Activity by
                  <select
                    value={filters.actor}
                    disabled={!page}
                    onChange={(event) => applyFilters({ ...filters, actor: event.target.value })}
                    className={`${INPUT_CLASS} normal-case`}
                  >
                    <option value="all">All activity</option>
                    <option value="clinic_admin">Clinic admins</option>
                    {(page?.doctors ?? []).map((doctor) => (
                      <option key={doctor.id} value={doctor.id}>
                        {formatDoctorName(doctor.name)}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <label className="min-w-0 text-xs font-extrabold uppercase tracking-wide text-slate-500">
                From
                <input
                  type="date"
                  value={filters.from}
                  min={page?.earliestDate}
                  max={filters.to || page?.todayDate}
                  disabled={!page}
                  onChange={(event) => applyFilters({ ...filters, from: event.target.value })}
                  className={INPUT_CLASS}
                />
              </label>
              <label className="min-w-0 text-xs font-extrabold uppercase tracking-wide text-slate-500">
                To
                <input
                  type="date"
                  value={filters.to}
                  min={filters.from || page?.earliestDate}
                  max={page?.todayDate}
                  disabled={!page}
                  onChange={(event) => applyFilters({ ...filters, to: event.target.value })}
                  className={INPUT_CLASS}
                />
              </label>
              <label className="min-w-0 text-xs font-extrabold uppercase tracking-wide text-slate-500">
                Sort by
                <select
                  value={filters.order}
                  disabled={!page}
                  onChange={(event) =>
                    applyFilters({
                      ...filters,
                      order: event.target.value as Filters['order'],
                    })
                  }
                  className={INPUT_CLASS}
                >
                  <option value="desc">Newest first</option>
                  <option value="asc">Oldest first</option>
                </select>
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={SECONDARY_BUTTON}
                  onClick={() => {
                    setFilters(DEFAULT_FILTERS);
                    setFilterError('');
                    if (loadState.status === 'error') setReloadKey((value) => value + 1);
                  }}
                >
                  Reset
                </button>
              </div>
            </div>
            {filterError ? (
              <p role="alert" className="mt-3 text-sm text-red-700">
                {filterError}
              </p>
            ) : null}
            <p className="mt-3 text-xs text-slate-500">
              Filters update the activity list automatically. Select the same From and To date to
              see one day. Logs older than three months are automatically deleted.
              {page ? ` Dates and times use ${page.timezone}.` : ''}
            </p>
            {page && refreshing ? (
              <p role="status" className="mt-2 text-xs font-semibold text-brand-700">
                Updating activity…
              </p>
            ) : null}
          </div>

          {!page ? (
            loadState.status === 'error' ? (
              <ErrorState
                title="Could not load activity"
                description="Your activity log is temporarily unavailable. Please try again."
              >
                <button
                  type="button"
                  className={PRIMARY_BUTTON}
                  onClick={() => setReloadKey((value) => value + 1)}
                >
                  Retry
                </button>
              </ErrorState>
            ) : (
              <LoadingState
                title="Loading activity"
                description="Fetching your latest portal activity."
              />
            )
          ) : (
            <section aria-label="Recorded activity" className="min-w-0 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-extrabold text-slate-900">
                  {hasFilters
                    ? 'Filtered activity'
                    : filters.order === 'desc'
                      ? 'Latest activity'
                      : 'Activity'}
                </h2>
                <p className="text-xs text-slate-500">
                  {page.entries.length} {page.entries.length === 1 ? 'entry' : 'entries'} shown · 30
                  per page
                </p>
              </div>
              {!page.entries.length ? (
                <EmptyState
                  title={
                    hasFilters
                      ? hasDateFilter
                        ? 'No activity for these dates'
                        : 'No matching activity'
                      : 'No activity recorded yet'
                  }
                  description={
                    hasFilters
                      ? 'Choose another date range or activity filter within the last three months.'
                      : adminMode
                        ? 'Sign-ins, sign-outs, and saved changes by clinic admins and doctors will appear here.'
                        : 'Your sign-ins, sign-outs, and saved changes will appear here.'
                  }
                />
              ) : (
                <ol className="space-y-3">
                  {page.entries.map((entry, index) => {
                    const day = activityDate(entry.occurredAt, page.timezone);
                    const previous = page.entries[index - 1];
                    const showDay =
                      !previous || activityDate(previous.occurredAt, page.timezone) !== day;
                    return (
                      <li key={entry.id}>
                        {showDay ? (
                          <h3 className="mb-2 mt-5 text-xs font-extrabold uppercase tracking-wide text-slate-500">
                            {day}
                          </h3>
                        ) : null}
                        <article className="flex min-w-0 flex-wrap items-start justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                          <div className="min-w-0 flex-1 basis-56">
                            {adminMode ? (
                              <p className="mb-2 break-words text-sm font-bold text-slate-800">
                                {entry.actorRole === 'doctor'
                                  ? formatDoctorName(entry.actorName)
                                  : entry.actorName}{' '}
                                <span className="ml-1 text-xs font-medium text-slate-500">
                                  · {entry.actorRole === 'doctor' ? 'Doctor' : 'Clinic admin'}
                                </span>
                              </p>
                            ) : null}
                            <span
                              className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold ${entry.source === 'manual' ? 'bg-blue-50 text-blue-700' : 'bg-brand-50 text-brand-700'}`}
                            >
                              {entry.source === 'manual' ? 'Manual activity' : 'Portal activity'}
                            </span>
                            <p className="mt-2 whitespace-pre-wrap break-words text-sm font-semibold text-slate-800">
                              {formatActivitySummary(entry)}
                            </p>
                          </div>
                          <time dateTime={entry.occurredAt} className="text-xs text-slate-500">
                            {activityDate(entry.occurredAt, page.timezone, true)}
                          </time>
                        </article>
                      </li>
                    );
                  })}
                </ol>
              )}
              {moreState === 'error' ? (
                <p role="alert" className="text-sm text-red-700">
                  Could not load more activity. Your displayed entries are unchanged.
                </p>
              ) : null}
              {page.nextCursor ? (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    disabled={moreState === 'loading'}
                    className={SECONDARY_BUTTON}
                    onClick={() => void loadMore()}
                  >
                    {moreState === 'loading'
                      ? 'Loading more…'
                      : moreState === 'error'
                        ? 'Retry loading more'
                        : 'Load more'}
                  </button>
                </div>
              ) : null}
            </section>
          )}
        </>
      )}
    </div>
  );
}
