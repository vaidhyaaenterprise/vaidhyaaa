'use client';

import { formatDoctorName } from '@/lib/doctor-name';

import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';

import { useAuth } from '@/components/auth/AuthProvider';
import { ErrorState, LoadingState } from '@/components/ui/StateViews';
import {
  fetchDoctorAnalytics,
  type DoctorAnalyticsData,
  type DoctorAnalyticsPoint,
  type DoctorAnalyticsTrendGroups,
} from '@/lib/api/doctor-analytics';

import { formatTrendPeriod, periodXPercent, TrendDateAxis } from './TrendDateAxis';

type GroupBy = keyof DoctorAnalyticsTrendGroups;
type ChartType = 'bar' | 'line';

type TrendValueKey = 'total' | 'new_patients' | 'follow_ups';
type TrendSeries = ReadonlyArray<{
  key: TrendValueKey;
  label: string;
  color: string;
}>;
const TREND_COLORS = {
  confirmed: '#172e61',
  visited: '#4338ca',
  newPatients: '#2463eb',
  followUps: '#647b9e',
};
const CONFIRMED_TREND_SERIES: TrendSeries = [
  { key: 'total', label: 'Total', color: TREND_COLORS.confirmed },
  { key: 'new_patients', label: 'New', color: TREND_COLORS.newPatients },
  { key: 'follow_ups', label: 'Follow-up', color: TREND_COLORS.followUps },
] as const;
const VISITED_TREND_SERIES: TrendSeries = [
  { key: 'total', label: 'Total', color: TREND_COLORS.visited },
  { key: 'new_patients', label: 'New', color: TREND_COLORS.newPatients },
  { key: 'follow_ups', label: 'Follow-up', color: TREND_COLORS.followUps },
] as const;

export function DoctorAnalytics() {
  const { clinicRole, me } = useAuth();
  const [reloadKey, setReloadKey] = useState(0);
  const [loadState, setLoadState] = useState<
    | { status: 'loading' }
    | { status: 'error' }
    | {
        status: 'ready';
        clinicId: string;
        doctorId: string;
        data: DoctorAnalyticsData;
      }
  >({ status: 'loading' });
  const clinicId =
    clinicRole?.active && clinicRole.role === 'doctor' && clinicRole.doctor_id
      ? clinicRole.clinic_id
      : null;
  const doctorId = clinicRole?.active && clinicRole.role === 'doctor' ? clinicRole.doctor_id : null;

  useEffect(() => {
    if (!clinicId || !doctorId) {
      setLoadState({ status: 'error' });
      return;
    }
    const controller = new AbortController();
    setLoadState({ status: 'loading' });
    void fetchDoctorAnalytics(clinicId, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setLoadState({ status: 'ready', clinicId, doctorId, data });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadState({ status: 'error' });
      });
    return () => controller.abort();
  }, [clinicId, doctorId, reloadKey]);

  const analytics =
    loadState.status === 'ready' &&
    loadState.clinicId === clinicId &&
    loadState.doctorId === doctorId
      ? loadState.data
      : null;

  return (
    <>
      <div className="mb-5">
        <h1 className="text-[26px] font-black tracking-tight text-slate-900">Patient Analytics</h1>
        <p className="mt-1 text-sm text-slate-500">
          Visualise confirmed appointments, completed visits, age groups, and trends for{' '}
          {formatDoctorName(me?.user.name, 'the signed-in doctor')}
        </p>
      </div>

      {!clinicId || !doctorId ? (
        <ErrorState
          title="Doctor profile not linked"
          description="Your doctor login is not linked to an active clinic profile. Contact the clinic administrator."
        />
      ) : loadState.status === 'loading' || !analytics ? (
        loadState.status === 'error' ? (
          <ErrorState
            title="Could not load analytics"
            description="The analytics service is temporarily unavailable. Please try again."
          >
            <button
              type="button"
              onClick={() => setReloadKey((value) => value + 1)}
              className="rounded-xl bg-brand-700 px-4 py-2 text-sm font-bold text-white hover:bg-brand-800"
            >
              Retry
            </button>
          </ErrorState>
        ) : (
          <LoadingState
            title="Loading analytics"
            description="Calculating appointment trends from your clinic data."
          />
        )
      ) : (
        <AnalyticsDashboard analytics={analytics} />
      )}
    </>
  );
}

export type AnalyticsDashboardScope = 'doctor-default' | 'current-month' | 'custom-range';

export function AnalyticsDashboard({
  analytics,
  scope = 'doctor-default',
  chartIdPrefix = '',
  testIdPrefix = 'doctor',
}: {
  analytics: DoctorAnalyticsData;
  scope?: AnalyticsDashboardScope;
  chartIdPrefix?: string;
  testIdPrefix?: string;
}) {
  const monthlySummary = useMemo(
    () =>
      [...analytics.monthly_summary]
        .sort((left, right) => left.period_start.localeCompare(right.period_start))
        .slice(-6),
    [analytics],
  );

  const totalThisMonth = analytics.stats.confirmed_this_month;
  const totalNew = analytics.stats.new_confirmed_this_month;
  const avgPerDay = analytics.stats.average_confirmed_per_day;
  const followUps = analytics.stats.follow_up_confirmed_this_month;
  const visited = analytics.stats.visited_this_month;
  const notVisited = Math.max(totalThisMonth - visited, 0);
  const completionSegments: [string, number, string][] = [
    ['Visited', visited, TREND_COLORS.visited],
    ['Not visited', notVisited, '#cbd5e1'],
  ];
  const customRange = scope === 'custom-range';

  return (
    <>
      <div
        data-testid={`${testIdPrefix}-analytics-stats`}
        className="portal-stat-grid mb-5 gap-[14px]"
      >
        <StatCard
          label={customRange ? 'Confirmed in Range' : 'Confirmed This Month'}
          value={totalThisMonth}
          sub="Includes visits and no-shows"
        />
        <StatCard label="Newly Confirmed" value={totalNew} sub="New-patient appointments" />
        <StatCard label="Follow-ups" value={followUps} sub="Confirmed follow-ups" />
        <StatCard
          label={customRange ? 'Visited in Range' : 'Visited This Month'}
          value={visited}
          sub="Completed consultations"
        />
        <StatCard label="Daily Average" value={avgPerDay} sub="Per active appointment day" />
      </div>

      <div className="mb-5 space-y-5">
        <TrendCard
          chartId={`${chartIdPrefix}confirmed-trend-chart`}
          statusLabel="Confirmed"
          title="Confirmed Appointment Trend"
          description="All confirmed appointments by scheduled date, including those later visited or marked no-show."
          trends={analytics.trends.confirmed}
          series={CONFIRMED_TREND_SERIES}
        />
        <TrendCard
          chartId={`${chartIdPrefix}visited-trend-chart`}
          statusLabel="Visited"
          title="Visited Appointment Trend"
          description="Completed appointments marked as visited, grouped by their scheduled date."
          trends={analytics.trends.visited}
          series={VISITED_TREND_SERIES}
        />
      </div>

      <div
        data-testid={`${testIdPrefix}-analytics-breakdown`}
        className="portal-breakdown-grid mb-5 gap-4"
      >
        <div className="rounded-[22px] border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4">
            <p className="flex items-center gap-[7px] text-[15px] font-extrabold text-slate-900">
              ◉ Visit Completion
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {customRange
                ? 'Visited versus not visited among confirmed appointments in the selected range.'
                : 'Visited versus not visited among confirmed appointments this month.'}
            </p>
          </div>
          <div className="grid min-w-0 gap-4 sm:grid-cols-[150px_minmax(0,1fr)] sm:items-center">
            <div
              className="mx-auto h-[150px] w-[150px] rounded-full"
              style={{ background: `conic-gradient(${buildConicGradient(completionSegments)})` }}
            >
              <div className="flex h-full items-center justify-center">
                <div className="h-[74px] w-[74px] rounded-full bg-white" />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              {totalThisMonth > 0 ? (
                completionSegments.map(([name, value, color]) => (
                  <div key={name} className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span
                        className="inline-block h-[10px] w-[10px] flex-shrink-0 rounded-[3px]"
                        style={{ background: color }}
                      />
                      <span className="break-words">{name}</span>
                    </span>
                    <strong>{value}</strong>
                  </div>
                ))
              ) : (
                <p className="text-sm text-slate-500">
                  No confirmed appointment outcomes are available for this period.
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="rounded-[22px] border border-slate-200 bg-white p-5 shadow-sm">
          <p className="mb-4 flex items-center gap-[7px] text-[15px] font-extrabold text-slate-900">
            👥 Age Distribution
          </p>
          <AgeDistribution data={analytics.age_groups} />
        </div>
      </div>

      <div className="rounded-[22px] border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4">
          <p className="flex items-center gap-[7px] text-[15px] font-extrabold text-slate-900">
            Monthly Appointment History
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {customRange
              ? 'Monthly confirmed appointment totals within the selected range, showing up to six months.'
              : 'Confirmed appointment totals by month, showing up to six months since activation.'}
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className="border-b border-slate-100 px-3 py-[10px] text-left text-xs font-extrabold uppercase tracking-wide text-slate-600">
                  Month
                </th>
                <th className="border-b border-slate-100 px-3 py-[10px] text-left text-xs font-extrabold uppercase tracking-wide text-slate-600">
                  Confirmed Appointments
                </th>
                <th className="border-b border-slate-100 px-3 py-[10px] text-left text-xs font-extrabold uppercase tracking-wide text-slate-600">
                  Newly Confirmed
                </th>
                <th className="border-b border-slate-100 px-3 py-[10px] text-left text-xs font-extrabold uppercase tracking-wide text-slate-600">
                  Follow-up Appointments
                </th>
                <th className="border-b border-slate-100 px-3 py-[10px] text-left text-xs font-extrabold uppercase tracking-wide text-slate-600">
                  Avg Confirmed / Day
                </th>
              </tr>
            </thead>
            <tbody>
              {monthlySummary.length ? (
                monthlySummary.map((row) => (
                  <tr key={row.period_start} className="even:bg-slate-50">
                    <td className="px-3 py-3 text-sm font-bold text-slate-900">
                      {formatTrendPeriod(row, 'monthly')}
                    </td>
                    <td className="px-3 py-3 text-sm text-slate-700">{row.total}</td>
                    <td className="px-3 py-3">
                      <span className="inline-block rounded-full border border-blue-200 bg-blue-50 px-[10px] py-0.5 text-xs font-extrabold text-blue-700">
                        {row.new_patients}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <span className="inline-block rounded-full border border-green-200 bg-green-50 px-[10px] py-0.5 text-xs font-extrabold text-green-700">
                        {row.follow_ups}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-sm text-slate-500">{row.average_per_day}</td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-sm text-slate-500">
                    {customRange
                      ? 'No confirmed appointment data is available for the selected range.'
                      : 'No confirmed appointment data is available since activation.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

/* ─── Sub-components ─── */

function TrendCard({
  chartId,
  statusLabel,
  title,
  description,
  trends,
  series,
}: {
  chartId: string;
  statusLabel: 'Confirmed' | 'Visited';
  title: string;
  description: string;
  trends: DoctorAnalyticsTrendGroups;
  series: TrendSeries;
}) {
  const [groupBy, setGroupBy] = useState<GroupBy>('daily');
  const [chartType, setChartType] = useState<ChartType>('bar');
  const [visibleSeriesKeys, setVisibleSeriesKeys] = useState<TrendValueKey[]>(() =>
    series.map((item) => item.key),
  );
  const visibleSeries = useMemo<TrendSeries>(
    () => series.filter((item) => visibleSeriesKeys.includes(item.key)),
    [series, visibleSeriesKeys],
  );
  const data = trends[groupBy];
  const hasData = data.some((point) => visibleSeries.some((item) => point[item.key] > 0));
  const statusSlug = statusLabel.toLowerCase();
  const totalColor = series[0]?.color ?? TREND_COLORS.confirmed;

  function toggleSeries(key: TrendValueKey) {
    setVisibleSeriesKeys((current) => {
      if (current.includes(key)) {
        return current.length === 1 ? current : current.filter((item) => item !== key);
      }
      return series
        .filter((item) => current.includes(item.key) || item.key === key)
        .map((item) => item.key);
    });
  }

  return (
    <section
      data-testid={`${statusSlug}-trend-card`}
      className="min-w-0 rounded-[22px] border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-extrabold text-slate-900">{title}</h2>
            <span
              className="rounded-full px-2.5 py-1 text-xs font-black uppercase tracking-wide"
              style={{ color: totalColor, backgroundColor: `${totalColor}14` }}
            >
              {statusLabel === 'Confirmed' ? 'Confirmed total' : 'Visited only'}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">{description}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <FilterBox
            ariaLabel={`${statusLabel} trend range`}
            options={['daily', 'weekly', 'monthly'] as const}
            value={groupBy}
            onChange={setGroupBy}
          />
          <FilterBox
            ariaLabel={`${statusLabel} chart type`}
            options={['bar', 'line'] as const}
            value={chartType}
            onChange={setChartType}
          />
        </div>
      </div>
      <div className="min-h-[244px] sm:min-h-[280px]">
        {hasData ? (
          <TrendChart
            chartId={chartId}
            chartType={chartType}
            groupBy={groupBy}
            statusLabel={statusLabel}
            data={data}
            series={visibleSeries}
          />
        ) : (
          <EmptyPanel
            message={`No selected ${statusLabel.toLowerCase()} appointment trend data is available yet.`}
          />
        )}
      </div>
      <div
        role="group"
        aria-label={`${statusLabel} trend series`}
        className="mt-3 flex flex-wrap items-center justify-center gap-2"
      >
        <span className="mr-1 text-xs font-extrabold uppercase tracking-wide text-slate-600">
          Display
        </span>
        {series.map((item) => {
          const selected = visibleSeriesKeys.includes(item.key);
          const isOnlySelection = selected && visibleSeriesKeys.length === 1;
          return (
            <button
              key={item.key}
              type="button"
              aria-pressed={selected}
              disabled={isOnlySelection}
              title={isOnlySelection ? 'At least one series must remain displayed.' : undefined}
              onClick={() => toggleSeries(item.key)}
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-colors disabled:cursor-not-allowed ${
                selected
                  ? 'border-slate-300 bg-white text-slate-700 shadow-sm'
                  : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-white hover:text-slate-700'
              }`}
            >
              <span
                aria-hidden="true"
                className="inline-block h-[10px] w-[10px] rounded-[3px]"
                style={{ background: item.color, opacity: selected ? 1 : 0.28 }}
              />
              {item.label}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function StatCard({ label, value, sub }: { label: string; value: number; sub: string }) {
  return (
    <div className="flex h-full min-w-0 flex-col gap-3 rounded-[22px] border border-slate-200 bg-white p-5 shadow-sm">
      <p className="min-h-10 text-xs font-extrabold uppercase leading-5 tracking-wide text-slate-500">
        {label}
      </p>
      <p className="text-[32px] font-black leading-none tracking-tight text-slate-900 tabular-nums">
        {value}
      </p>
      <p className="min-h-10 text-[13px] leading-5 text-slate-500">{sub}</p>
    </div>
  );
}

function FilterBox<T extends string>({
  ariaLabel,
  options,
  value,
  onChange,
}: {
  ariaLabel: string;
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="flex gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1"
    >
      {options.map((opt) => (
        <button
          key={opt}
          type="button"
          aria-pressed={value === opt}
          onClick={() => onChange(opt)}
          className={`min-h-9 rounded-[10px] border px-2.5 py-[7px] text-xs font-bold transition-colors sm:px-[13px] sm:text-[13px] ${
            value === opt
              ? 'border-brand-700 bg-brand-50 text-brand-700'
              : 'border-transparent bg-white text-slate-600 hover:text-slate-900'
          }`}
        >
          {opt.charAt(0).toUpperCase() + opt.slice(1)}
        </button>
      ))}
    </div>
  );
}

type CountScale = { max: number; ticks: number[] };

function buildCountScale(values: number[]): CountScale {
  const maximum = Math.max(0, ...values.filter(Number.isFinite));
  if (maximum <= 1) return { max: 1, ticks: [0, 1] };

  const roughStep = maximum / 5;
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const normalized = roughStep / magnitude;
  const multiplier = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  const step = Math.max(1, Math.ceil(multiplier * magnitude));
  const max = Math.ceil(maximum / step) * step;
  return {
    max,
    ticks: Array.from({ length: Math.round(max / step) + 1 }, (_, index) => index * step),
  };
}

function trendScale(data: DoctorAnalyticsPoint[], series: TrendSeries): CountScale {
  return buildCountScale(data.flatMap((point) => series.map((item) => point[item.key])));
}

function CountChartFrame({
  ariaLabel,
  testId,
  scale,
  axis,
  compact = false,
  children,
}: {
  ariaLabel: string;
  testId: string;
  scale: CountScale;
  axis: ReactNode;
  compact?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      data-testid={testId}
      className={`grid min-w-0 grid-cols-[2.25rem_minmax(0,1fr)] gap-x-2 ${
        compact
          ? 'grid-rows-[auto_180px_auto]'
          : 'grid-rows-[auto_188px_auto] sm:grid-rows-[auto_220px_auto]'
      }`}
    >
      <span className="col-span-2 pb-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
        Count
      </span>
      <div className="relative" aria-label="Count axis">
        {scale.ticks.map((tick) => {
          const isMinimum = tick === 0;
          const isMaximum = tick === scale.max;
          return (
            <span
              key={tick}
              data-axis-value={tick}
              className="absolute right-0 text-xs tabular-nums text-slate-500"
              style={{
                top: `${100 - (tick / scale.max) * 100}%`,
                transform: isMinimum
                  ? 'translateY(-100%)'
                  : isMaximum
                    ? 'translateY(0)'
                    : 'translateY(-50%)',
              }}
            >
              {tick}
            </span>
          );
        })}
      </div>
      <div className="relative min-w-0 border-b border-slate-200">
        {scale.ticks
          .filter((tick) => tick > 0)
          .map((tick) => (
            <span
              key={tick}
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 border-t border-slate-100"
              style={{ top: `${100 - (tick / scale.max) * 100}%` }}
            />
          ))}
        {children}
      </div>
      <div className="col-start-2 min-w-0">{axis}</div>
    </div>
  );
}

function TrendInteractionLayer({
  chartId,
  statusLabel,
  data,
  series,
  scale,
  accentColor,
  groupBy,
}: {
  chartId: string;
  statusLabel: string;
  data: DoctorAnalyticsPoint[];
  series: TrendSeries;
  scale: CountScale;
  accentColor: string;
  groupBy: GroupBy;
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [focusIndex, setFocusIndex] = useState(0);
  const periodLabels = useMemo(
    () => data.map((point) => formatTrendPeriod(point, groupBy)),
    [data, groupBy],
  );

  useEffect(() => {
    setActiveIndex(null);
    setFocusIndex(0);
  }, [data, series]);

  const active = activeIndex === null ? null : data[activeIndex];
  const activeLabel = activeIndex === null ? '' : periodLabels[activeIndex];
  const activeX = activeIndex === null ? 50 : periodXPercent(activeIndex, data.length);
  const activeValue = active ? Math.max(0, ...series.map((item) => active[item.key])) : 0;
  const activeY = active ? 100 - (activeValue / scale.max) * 100 : 50;
  const placeBelow = activeY < 32;

  function handlePeriodKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number;
    switch (event.key) {
      case 'ArrowLeft':
        nextIndex = Math.max(0, index - 1);
        break;
      case 'ArrowRight':
        nextIndex = Math.min(data.length - 1, index + 1);
        break;
      case 'Home':
        nextIndex = 0;
        break;
      case 'End':
        nextIndex = data.length - 1;
        break;
      case 'Escape':
        setActiveIndex(null);
        return;
      default:
        return;
    }
    event.preventDefault();
    const button = event.currentTarget.parentElement?.children[nextIndex] as
      | HTMLButtonElement
      | undefined;
    button?.focus({ preventScroll: true });
  }

  return (
    <>
      <p id={`${chartId}-keyboard-help`} className="sr-only">
        Use the left and right arrow keys to inspect each period. Home and End move to the first or
        last period.
      </p>
      <div
        role="group"
        aria-label={`${statusLabel} ${groupBy} periods`}
        aria-describedby={`${chartId}-keyboard-help`}
        className="absolute inset-0 z-10 flex"
      >
        {data.map((point, index) => {
          const tooltipId = `${chartId}-tooltip-${point.period_start}`;
          const description = `${periodLabels[index]}: ${series
            .map((item) => `${item.label} ${point[item.key]}`)
            .join(', ')}`;
          return (
            <button
              key={point.period_start}
              type="button"
              data-testid={`${chartId}-period-${point.period_start}`}
              aria-label={`Show ${statusLabel.toLowerCase()} values for ${description}`}
              aria-expanded={activeIndex === index}
              aria-describedby={activeIndex === index ? tooltipId : undefined}
              tabIndex={focusIndex === index ? 0 : -1}
              onMouseEnter={() => setActiveIndex(index)}
              onMouseLeave={(event) => {
                if (document.activeElement !== event.currentTarget) setActiveIndex(null);
              }}
              onFocus={() => {
                setFocusIndex(index);
                setActiveIndex(index);
              }}
              onBlur={() => setActiveIndex(null)}
              onClick={() => setActiveIndex(index)}
              onKeyDown={(event) => handlePeriodKey(event, index)}
              className="group relative h-full min-w-0 flex-1 cursor-crosshair appearance-none border-0 bg-transparent p-0 focus-visible:outline-none"
            >
              <span
                className="pointer-events-none absolute inset-y-0 left-1/2 border-l-2 opacity-0 transition-opacity group-focus-visible:opacity-60"
                style={{ borderColor: accentColor }}
              />
              <span className="sr-only">{description}</span>
            </button>
          );
        })}
      </div>
      {active ? (
        <>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 z-[5] border-l border-dashed border-slate-400"
            style={{ left: `${activeX}%` }}
          />
          <div
            id={`${chartId}-tooltip-${active.period_start}`}
            role="tooltip"
            className="pointer-events-none absolute z-20 w-[176px] rounded-xl bg-slate-900 px-3 py-2 text-xs text-white shadow-xl"
            style={{
              left: `clamp(88px, ${activeX}%, calc(100% - 88px))`,
              top: `${placeBelow ? activeY + 5 : activeY - 5}%`,
              transform: `translate(-50%, ${placeBelow ? '0' : '-100%'})`,
            }}
          >
            <p className="mb-1 font-extrabold">{activeLabel}</p>
            <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-slate-200">
              {series.map((item) => (
                <span key={item.key} className="contents">
                  <span>{item.label}</span>
                  <strong className="text-right text-white">{active[item.key]}</strong>
                </span>
              ))}
            </div>
          </div>
        </>
      ) : null}
    </>
  );
}

function TrendAccessibleSummary({
  data,
  statusLabel,
  series,
  groupBy,
}: {
  data: DoctorAnalyticsPoint[];
  statusLabel: string;
  series: TrendSeries;
  groupBy: GroupBy;
}) {
  return (
    <ul className="sr-only" aria-label={`${statusLabel} appointment trend values`}>
      {data.map((point) => (
        <li key={point.period_start}>
          {formatTrendPeriod(point, groupBy)}:{' '}
          {series.map((item) => `${item.label} ${point[item.key]}`).join(', ')}
        </li>
      ))}
    </ul>
  );
}

function TrendChart({
  chartId,
  chartType,
  groupBy,
  statusLabel,
  data,
  series,
}: {
  chartId: string;
  chartType: ChartType;
  groupBy: GroupBy;
  statusLabel: string;
  data: DoctorAnalyticsPoint[];
  series: TrendSeries;
}) {
  const scale = trendScale(data, series);

  return (
    <>
      <CountChartFrame
        ariaLabel={`${statusLabel} appointment trend chart`}
        testId={chartId}
        scale={scale}
        axis={<TrendDateAxis data={data} groupBy={groupBy} />}
      >
        {chartType === 'bar' ? (
          <TrendBars data={data} series={series} scale={scale} groupBy={groupBy} />
        ) : (
          <TrendLines data={data} series={series} scale={scale} groupBy={groupBy} />
        )}
        <TrendInteractionLayer
          key={chartType}
          chartId={chartId}
          statusLabel={statusLabel}
          data={data}
          series={series}
          scale={scale}
          accentColor={series[0]?.color ?? TREND_COLORS.confirmed}
          groupBy={groupBy}
        />
      </CountChartFrame>
      <TrendAccessibleSummary
        data={data}
        statusLabel={statusLabel}
        series={series}
        groupBy={groupBy}
      />
    </>
  );
}

type TrendPlotProps = {
  data: DoctorAnalyticsPoint[];
  series: TrendSeries;
  scale: CountScale;
  groupBy: GroupBy;
};

function TrendBars({ data, series, scale, groupBy }: TrendPlotProps) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-end">
      {data.map((point) => (
        <div key={point.period_start} className="flex h-full min-w-0 flex-1 justify-center">
          <div className="flex h-full w-4/5 max-w-16 items-end justify-center gap-[5%]">
            {series.map((item) => (
              <div
                key={item.key}
                className="min-w-0 max-w-[18px] flex-1 rounded-t-[5px]"
                style={{
                  height: `${(point[item.key] / scale.max) * 100}%`,
                  background: item.color,
                }}
                title={`${formatTrendPeriod(point, groupBy)}: ${item.label} ${point[item.key]}`}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function TrendLines({ data, series, scale, groupBy }: TrendPlotProps) {
  const seriesPoints = series.map((item) => ({
    ...item,
    points: data.map((point, index) => {
      const value = point[item.key];
      const x = periodXPercent(index, data.length) * 10;
      const y = 220 - (value / scale.max) * 220;
      return { x, y, value, point };
    }),
  }));
  return (
    <svg
      viewBox="0 0 1000 220"
      aria-hidden="true"
      focusable="false"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
    >
      {seriesPoints.map((series) => (
        <polyline
          key={series.key}
          points={series.points.map((point) => `${point.x},${point.y}`).join(' ')}
          fill="none"
          stroke={series.color}
          strokeWidth={series.key === 'total' ? 3 : 2}
          vectorEffect="non-scaling-stroke"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {data.length <= 16 &&
        seriesPoints.flatMap((series) =>
          series.points.map((point) => (
            <circle
              key={`${series.key}-${point.point.period_start}`}
              cx={point.x}
              cy={point.y}
              r={series.key === 'total' ? 6 : 5}
              fill={series.color}
              stroke="white"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            >
              <title>
                {formatTrendPeriod(point.point, groupBy)}: {series.label} {point.value}
              </title>
            </circle>
          )),
        )}
    </svg>
  );
}

function AgeDistribution({ data }: { data: Array<{ label: string; count: number }> }) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  useEffect(() => setActiveIndex(null), [data]);

  if (!data.some((item) => item.count > 0)) {
    return <EmptyPanel message="No patient age data is available yet." compact />;
  }
  const scale = buildCountScale(data.map((item) => item.count));
  const active = activeIndex === null ? null : data[activeIndex];
  const activeX = activeIndex === null ? 50 : periodXPercent(activeIndex, data.length);
  const activeY = active ? 100 - (active.count / scale.max) * 100 : 50;
  const placeBelow = activeY < 32;

  return (
    <CountChartFrame
      ariaLabel="Patient age distribution"
      testId="age-distribution-chart"
      scale={scale}
      axis={
        <div className="flex min-w-0 gap-1 pt-2">
          {data.map(({ label }) => (
            <span
              key={label}
              title={label}
              className="min-w-0 flex-1 truncate text-center text-xs text-slate-500"
            >
              {label}
            </span>
          ))}
        </div>
      }
      compact
    >
      <div className="absolute inset-0 z-10 flex">
        {data.map(({ label, count }, index) => {
          const description = `Age ${label}: ${count} patients`;
          return (
            <button
              key={label}
              type="button"
              data-testid={`age-group-${index}`}
              aria-label={description}
              aria-expanded={activeIndex === index}
              aria-describedby={activeIndex === index ? `age-tooltip-${index}` : undefined}
              onMouseEnter={() => setActiveIndex(index)}
              onMouseLeave={(event) => {
                if (document.activeElement !== event.currentTarget) setActiveIndex(null);
              }}
              onFocus={() => setActiveIndex(index)}
              onBlur={() => setActiveIndex(null)}
              onClick={() => setActiveIndex(activeIndex === index ? null : index)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  setActiveIndex(null);
                  event.currentTarget.blur();
                }
              }}
              className="group relative flex h-full min-w-0 flex-1 appearance-none items-end justify-center border-0 bg-transparent px-1 focus-visible:outline-none"
            >
              <span className="pointer-events-none absolute inset-y-0 left-1/2 border-l-2 border-brand-700 opacity-0 group-focus-visible:opacity-40" />
              <span
                className="pointer-events-none relative w-full max-w-[34px]"
                style={{
                  height: count > 0 ? `${Math.max(3, (count / scale.max) * 100)}%` : '2px',
                }}
                title={`${label}: ${count}`}
              >
                <span
                  className={`absolute inset-0 rounded-t-[5px] bg-brand-700 ${count === 0 ? 'opacity-[0.35]' : ''}`}
                />
                <span className="absolute bottom-full left-1/2 mb-1 -translate-x-1/2 text-xs font-extrabold tabular-nums text-slate-700">
                  {count}
                </span>
              </span>
              <span className="sr-only">{description}</span>
            </button>
          );
        })}
      </div>
      {active ? (
        <div
          id={`age-tooltip-${activeIndex}`}
          role="tooltip"
          className="pointer-events-none absolute z-20 w-[136px] rounded-xl bg-slate-900 px-3 py-2 text-center text-xs font-bold text-white shadow-xl"
          style={{
            left: `clamp(68px, ${activeX}%, calc(100% - 68px))`,
            top: `${placeBelow ? activeY + 6 : activeY - 6}%`,
            transform: `translate(-50%, ${placeBelow ? '0' : '-100%'})`,
          }}
        >
          {active.label}: {active.count} patients
        </div>
      ) : null}
    </CountChartFrame>
  );
}

function buildConicGradient(items: [string, number, string][]): string {
  const total = items.reduce((sum, [, value]) => sum + value, 0);
  if (total <= 0) return '#e2e8f0 0% 100%';
  let cumulative = 0;
  const segments: string[] = [];
  for (const [, value, color] of items) {
    const start = cumulative / total;
    cumulative += value;
    const end = cumulative / total;
    segments.push(`${color} ${(start * 100).toFixed(1)}% ${(end * 100).toFixed(1)}%`);
  }
  return segments.join(', ');
}

function EmptyPanel({ message, compact = false }: { message: string; compact?: boolean }) {
  return (
    <div
      role="status"
      className={`flex items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-slate-50 px-5 text-center text-sm text-slate-500 ${compact ? 'h-[210px]' : 'h-[260px]'}`}
    >
      {message}
    </div>
  );
}
