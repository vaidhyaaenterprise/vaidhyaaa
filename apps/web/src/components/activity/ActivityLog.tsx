'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { PORTAL_ACTIVITY_RETENTION_DAYS } from '@vaidya/shared';

import { useAuth } from '@/components/auth/AuthProvider';
import { DateInput } from '@/components/ui/DateInput';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/StateViews';
import { formatDoctorName } from '@/lib/doctor-name';
import { formatActivitySummary } from '@/lib/activity-display';
import { formatClinicDate, formatClinicDateTime } from '@/lib/clinic-time';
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
  | { status: 'ready'; identity: string; filters: Filters; page: ActivityPage };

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

function validateDates(
  { from, to }: Filters,
  { earliestDate, todayDate, visibleDays }: ActivityPage,
) {
  const futureFrom = from > todayDate;
  const futureTo = to > todayDate;
  if (futureFrom || futureTo) {
    return {
      from: futureFrom,
      to: futureTo,
      message: 'Activity log dates cannot be in the future. Choose today or an earlier date.',
    };
  }
  const expiredFrom = Boolean(from && from < earliestDate);
  const expiredTo = Boolean(to && to < earliestDate);
  if (expiredFrom || expiredTo) {
    return {
      from: expiredFrom,
      to: expiredTo,
      message: `Choose dates within the last ${visibleDays ?? PORTAL_ACTIVITY_RETENTION_DAYS} days, up to today.`,
    };
  }
  if (from && to && from > to) {
    return { from: true, to: true, message: 'From date must be on or before To date.' };
  }
  return null;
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
  const [filterState, setFilterState] = useState({ identity, draft: DEFAULT_FILTERS });
  const [reloadKey, setReloadKey] = useState(0);
  const [loadState, setLoadState] = useState<LoadState>({ status: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const [moreState, setMoreState] = useState<'idle' | 'loading' | 'error'>('idle');
  const generation = useRef(0);
  const moreController = useRef<AbortController | null>(null);
  const filterErrorId = useId();
  const draftFilters = filterState.identity === identity ? filterState.draft : DEFAULT_FILTERS;
  const readyState =
    loadState.status === 'ready' && loadState.identity === identity ? loadState : null;
  const page = readyState?.page;
  const dateError = page ? validateDates(draftFilters, page) : null;
  const filterError = dateError?.message;
  const appliedFilters = readyState?.filters ?? DEFAULT_FILTERS;
  const hasDateFilter = Boolean(appliedFilters.from || appliedFilters.to);
  const hasFilters = hasDateFilter || (adminMode && appliedFilters.actor !== 'all');
  const canLoadMore = !filterError && !refreshing && appliedFilters === draftFilters;

  useEffect(() => {
    return () => {
      moreController.current?.abort();
    };
  }, []);

  useEffect(() => {
    setFilterState((current) =>
      current.identity === identity ? current : { identity, draft: DEFAULT_FILTERS },
    );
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
    if (filterError) {
      setRefreshing(false);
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
    void fetchActivity(clinicId, queryFor(draftFilters, adminMode), controller.signal)
      .then((page) => {
        if (!controller.signal.aborted && generation.current === requestGeneration) {
          setLoadState({ status: 'ready', identity, filters: draftFilters, page });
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
  }, [clinicId, authorized, adminMode, identity, draftFilters, filterError, reloadKey]);

  function editFilters(changes: Partial<Filters>) {
    setFilterState((current) => ({
      identity,
      draft: { ...(current.identity === identity ? current.draft : DEFAULT_FILTERS), ...changes },
    }));
  }

  async function loadMore() {
    if (!canLoadMore || !clinicId || !page?.nextCursor || moreState === 'loading') return;
    const controller = new AbortController();
    moreController.current?.abort();
    moreController.current = controller;
    const requestGeneration = generation.current;
    setMoreState('loading');
    try {
      const fetchActivity = adminMode ? fetchClinicActivity : fetchDoctorActivity;
      const next = await fetchActivity(
        clinicId,
        queryFor(appliedFilters, adminMode, page.nextCursor),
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
              ? 'Clinic admin and doctor sign-outs and saved changes.'
              : 'Your sign-outs and saved changes.'}{' '}
            {page &&
              `Your plan shows the last ${page.visibleDays ?? PORTAL_ACTIVITY_RETENTION_DAYS} days.`}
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
                    value={draftFilters.actor}
                    disabled={!page}
                    onChange={(event) => editFilters({ actor: event.target.value })}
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
              <div className="min-w-0">
                <label htmlFor={`${filterErrorId}-from`} className="text-xs font-extrabold uppercase tracking-wide text-slate-500">
                  From
                </label>
                <DateInput
                  id={`${filterErrorId}-from`}
                  calendarLabel="Open start date calendar"
                  value={draftFilters.from}
                  min={page?.earliestDate}
                  max={page?.todayDate}
                  disabled={!page}
                  aria-invalid={dateError?.from || undefined}
                  aria-describedby={dateError?.from ? filterErrorId : undefined}
                  onValueChange={(date) => editFilters({ from: date })}
                  className={`${INPUT_CLASS} focus-within:border-brand-600 focus-within:ring-2 focus-within:ring-brand-100`}
                />
              </div>
              <div className="min-w-0">
                <label htmlFor={`${filterErrorId}-to`} className="text-xs font-extrabold uppercase tracking-wide text-slate-500">
                  To
                </label>
                <DateInput
                  id={`${filterErrorId}-to`}
                  calendarLabel="Open end date calendar"
                  value={draftFilters.to}
                  min={page?.earliestDate}
                  max={page?.todayDate}
                  disabled={!page}
                  aria-invalid={dateError?.to || undefined}
                  aria-describedby={dateError?.to ? filterErrorId : undefined}
                  onValueChange={(date) => editFilters({ to: date })}
                  className={`${INPUT_CLASS} focus-within:border-brand-600 focus-within:ring-2 focus-within:ring-brand-100`}
                />
              </div>
              <label className="min-w-0 text-xs font-extrabold uppercase tracking-wide text-slate-500">
                Sort by
                <select
                  value={draftFilters.order}
                  disabled={!page}
                  onChange={(event) =>
                    editFilters({ order: event.target.value as Filters['order'] })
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
                    setFilterState({ identity, draft: DEFAULT_FILTERS });
                    if (loadState.status === 'error') setReloadKey((value) => value + 1);
                  }}
                >
                  Reset
                </button>
              </div>
            </div>
            {filterError ? (
              <p id={filterErrorId} role="alert" className="mt-3 text-sm text-red-700">
                {filterError} Showing the last valid results.
              </p>
            ) : null}
            <p className="mt-3 text-xs text-slate-500">
              Filters update the activity list automatically. Select the same From and To date to
              see one day. Choose dates within your plan’s activity window, up to today.
              {page ? ` Dates and times use ${page.timezone}.` : ''}
            </p>
            {page && !filterError && refreshing ? (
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
                    : appliedFilters.order === 'desc'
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
                      ? 'Choose another date range or activity filter within your plan’s activity window.'
                      : adminMode
                        ? 'Sign-outs and saved changes by clinic admins and doctors will appear here.'
                        : 'Your sign-outs and saved changes will appear here.'
                  }
                />
              ) : (
                <ol className="space-y-3">
                  {page.entries.map((entry, index) => {
                    const day = formatClinicDate(entry.occurredAt, page.timezone);
                    const previous = page.entries[index - 1];
                    const showDay =
                      !previous || formatClinicDate(previous.occurredAt, page.timezone) !== day;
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
                            {formatClinicDateTime(entry.occurredAt, page.timezone)}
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
                    disabled={!canLoadMore || moreState === 'loading'}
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
