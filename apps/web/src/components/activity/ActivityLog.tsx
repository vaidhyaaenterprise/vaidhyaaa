'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';

import { useAuth } from '@/components/auth/AuthProvider';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/StateViews';
import { ApiRequestError } from '@/lib/api/client';
import {
  addDoctorActivity,
  fetchDoctorActivity,
  type DoctorActivityPage,
} from '@/lib/api/doctor-activity';
import {
  addClinicActivity,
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
  'mt-1.5 block min-h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-100 disabled:bg-slate-50 disabled:text-slate-400';
const PRIMARY_BUTTON =
  'rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50';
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
  const [draftFilters, setDraftFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [filterError, setFilterError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [loadState, setLoadState] = useState<LoadState>({ status: 'loading' });
  const [moreState, setMoreState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [adding, setAdding] = useState(false);
  const [summary, setSummary] = useState('');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [saveError, setSaveError] = useState('');
  const generation = useRef(0);
  const moreController = useRef<AbortController | null>(null);
  const saving = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      moreController.current?.abort();
    };
  }, []);

  useEffect(() => {
    setDraftFilters(DEFAULT_FILTERS);
    setFilters(DEFAULT_FILTERS);
    setFilterError('');
    setAdding(false);
    setSummary('');
    setSaveState('idle');
    setSaveError('');
    saving.current = false;
  }, [identity]);

  useEffect(() => {
    generation.current += 1;
    const requestGeneration = generation.current;
    moreController.current?.abort();
    setMoreState('idle');
    if (!clinicId || !authorized) {
      setLoadState({ status: 'error' });
      return;
    }
    const controller = new AbortController();
    setLoadState({ status: 'loading' });
    const fetchActivity = adminMode ? fetchClinicActivity : fetchDoctorActivity;
    void fetchActivity(clinicId, queryFor(filters, adminMode), controller.signal)
      .then((page) => {
        if (!controller.signal.aborted && generation.current === requestGeneration) {
          setLoadState({ status: 'ready', identity, page });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted && generation.current === requestGeneration) {
          setLoadState({ status: 'error' });
        }
      });
    return () => controller.abort();
  }, [clinicId, authorized, adminMode, identity, filters, reloadKey]);

  const page =
    loadState.status === 'ready' && loadState.identity === identity ? loadState.page : null;
  const hasDateFilter = Boolean(filters.from || filters.to);
  const hasFilters = hasDateFilter || (adminMode && filters.actor !== 'all');

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!page) return;
    if (
      (draftFilters.from && draftFilters.from < page.earliestDate) ||
      (draftFilters.to && draftFilters.to < page.earliestDate) ||
      draftFilters.from > page.todayDate ||
      draftFilters.to > page.todayDate
    ) {
      setFilterError('Choose dates within the last three months, up to today.');
      return;
    }
    if (draftFilters.from && draftFilters.to && draftFilters.from > draftFilters.to) {
      setFilterError('From date must be on or before To date.');
      return;
    }
    setFilterError('');
    setFilters({ ...draftFilters });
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

  async function saveActivity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!clinicId || saving.current || !summary.trim()) return;
    saving.current = true;
    setSaveState('saving');
    setSaveError('');
    try {
      const addActivity = adminMode ? addClinicActivity : addDoctorActivity;
      await addActivity(clinicId, summary.trim());
      if (!mounted.current || currentIdentity.current !== identity) return;
      setSummary('');
      setAdding(false);
      setSaveState('saved');
      // A manual activity is recorded now, so show the latest entries after adding it.
      setDraftFilters(DEFAULT_FILTERS);
      setFilters(DEFAULT_FILTERS);
      setFilterError('');
      setReloadKey((value) => value + 1);
    } catch (error) {
      if (!mounted.current || currentIdentity.current !== identity) return;
      setSaveState('idle');
      setSaveError(
        error instanceof ApiRequestError
          ? error.message
          : 'Could not add the activity. Please try again.',
      );
    } finally {
      if (mounted.current && currentIdentity.current === identity) saving.current = false;
    }
  }

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-black tracking-tight text-slate-900">Activity Log</h1>
          <p className="mt-1 text-sm text-slate-500">
            {adminMode
              ? 'Clinic admin and doctor activity from the last three months.'
              : 'Your portal activity from the last three months.'}{' '}
            Recorded entries are read-only.
          </p>
        </div>
        {authorized ? (
          <button
            type="button"
            className={PRIMARY_BUTTON}
            aria-expanded={adding}
            aria-controls="add-doctor-activity"
            disabled={saveState === 'saving'}
            onClick={() => {
              setAdding((value) => !value);
              setSaveState('idle');
              setSaveError('');
            }}
          >
            + Add activity
          </button>
        ) : null}
      </div>

      {saveState === 'saved' ? (
        <p
          role="status"
          className="rounded-xl border border-teal-200 bg-teal-50 p-3 text-sm text-teal-800"
        >
          Activity added.
        </p>
      ) : null}

      {adding && authorized ? (
        <form
          id="add-doctor-activity"
          onSubmit={saveActivity}
          className="space-y-3 rounded-[22px] border border-slate-200 bg-white p-5 shadow-sm"
        >
          <label className="block text-sm font-bold text-slate-700">
            Activity details
            <textarea
              autoFocus
              value={summary}
              onChange={(event) => setSummary(event.target.value)}
              maxLength={1000}
              required
              disabled={saveState === 'saving'}
              rows={3}
              className={INPUT_CLASS}
              placeholder="Describe the activity you want to record"
              aria-describedby="activity-entry-help"
            />
          </label>
          <p id="activity-entry-help" className="text-xs text-slate-500">
            This adds a manual entry with the current date and time. Saved entries cannot be edited.
          </p>
          {saveError ? (
            <p role="alert" className="text-sm text-red-700">
              {saveError}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={saveState === 'saving' || !summary.trim()}
              className={PRIMARY_BUTTON}
            >
              {saveState === 'saving' ? 'Adding…' : 'Save activity'}
            </button>
            <button
              type="button"
              disabled={saveState === 'saving'}
              className={SECONDARY_BUTTON}
              onClick={() => setAdding(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : null}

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
          <form
            onSubmit={applyFilters}
            className="rounded-[22px] border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div
              className={`grid min-w-0 gap-4 sm:grid-cols-2 ${adminMode ? 'xl:grid-cols-4' : 'xl:grid-cols-[1fr_1fr_1fr_auto]'} xl:items-end`}
            >
              {adminMode ? (
                <label className="min-w-0 text-xs font-extrabold uppercase tracking-wide text-slate-500">
                  Activity by
                  <select
                    value={draftFilters.actor}
                    disabled={!page}
                    onChange={(event) =>
                      setDraftFilters((value) => ({ ...value, actor: event.target.value }))
                    }
                    className={INPUT_CLASS}
                  >
                    <option value="all">All activity</option>
                    <option value="clinic_admin">Clinic admins</option>
                    {(page?.doctors ?? []).map((doctor) => (
                      <option key={doctor.id} value={doctor.id}>
                        {doctor.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <label className="min-w-0 text-xs font-extrabold uppercase tracking-wide text-slate-500">
                From
                <input
                  type="date"
                  value={draftFilters.from}
                  min={page?.earliestDate}
                  max={draftFilters.to || page?.todayDate}
                  disabled={!page}
                  onChange={(event) =>
                    setDraftFilters((value) => ({ ...value, from: event.target.value }))
                  }
                  className={INPUT_CLASS}
                />
              </label>
              <label className="min-w-0 text-xs font-extrabold uppercase tracking-wide text-slate-500">
                To
                <input
                  type="date"
                  value={draftFilters.to}
                  min={draftFilters.from || page?.earliestDate}
                  max={page?.todayDate}
                  disabled={!page}
                  onChange={(event) =>
                    setDraftFilters((value) => ({ ...value, to: event.target.value }))
                  }
                  className={INPUT_CLASS}
                />
              </label>
              <label className="min-w-0 text-xs font-extrabold uppercase tracking-wide text-slate-500">
                Sort by
                <select
                  value={draftFilters.order}
                  disabled={!page}
                  onChange={(event) =>
                    setDraftFilters((value) => ({
                      ...value,
                      order: event.target.value as Filters['order'],
                    }))
                  }
                  className={INPUT_CLASS}
                >
                  <option value="desc">Newest first</option>
                  <option value="asc">Oldest first</option>
                </select>
              </label>
              <div className="flex flex-wrap gap-2">
                <button type="submit" disabled={!page} className={PRIMARY_BUTTON}>
                  Apply filters
                </button>
                <button
                  type="button"
                  className={SECONDARY_BUTTON}
                  onClick={() => {
                    setDraftFilters(DEFAULT_FILTERS);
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
              Select the same From and To date to see one day. Logs older than three months are
              automatically deleted.{page ? ` Dates and times use ${page.timezone}.` : ''}
            </p>
          </form>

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
                        ? 'Actions by clinic admins and doctors in this clinic will appear here.'
                        : 'Your actions in the doctor portal will appear here.'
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
                                {entry.actorName}{' '}
                                <span className="ml-1 text-xs font-medium text-slate-500">
                                  · {entry.actorRole === 'doctor' ? 'Doctor' : 'Clinic admin'}
                                </span>
                              </p>
                            ) : null}
                            <span
                              className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold ${entry.source === 'manual' ? 'bg-blue-50 text-blue-700' : 'bg-teal-50 text-teal-700'}`}
                            >
                              {entry.source === 'manual' ? 'Manual activity' : 'Portal activity'}
                            </span>
                            <p className="mt-2 whitespace-pre-wrap break-words text-sm font-semibold text-slate-800">
                              {entry.summary}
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
