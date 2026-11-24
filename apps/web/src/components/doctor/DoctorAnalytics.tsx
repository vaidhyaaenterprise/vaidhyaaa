'use client';

import { formatDoctorName } from '@/lib/doctor-name';

import { useEffect, useMemo, useState, type ReactNode } from 'react';

import { useAuth } from '@/components/auth/AuthProvider';
import { ErrorState, LoadingState } from '@/components/ui/StateViews';
import {
  fetchDoctorAnalytics,
  type DoctorAnalyticsData,
  type DoctorAnalyticsPoint,
  type DoctorAnalyticsTrendGroups,
} from '@/lib/api/doctor-analytics';

type GroupBy = 'daily' | 'weekly' | 'monthly';
type ChartType = 'area' | 'bar' | 'line';

const CONDITION_COLORS = ['#0f766e', '#2563eb', '#d97706', '#dc2626', '#7c3aed'];
type TrendValueKey = 'total' | 'new_patients' | 'follow_ups';
type TrendSeries = ReadonlyArray<{
  key: TrendValueKey;
  label: string;
  color: string;
}>;
const CONFIRMED_TREND_SERIES: TrendSeries = [
  { key: 'total', label: 'Total', color: '#0f766e' },
  { key: 'new_patients', label: 'New', color: '#2563eb' },
  { key: 'follow_ups', label: 'Follow-up', color: '#d97706' },
] as const;
const VISITED_TREND_SERIES: TrendSeries = [
  { key: 'total', label: 'Total', color: '#7c3aed' },
  { key: 'new_patients', label: 'New', color: '#0284c7' },
  { key: 'follow_ups', label: 'Follow-up', color: '#db2777' },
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
          Visualise patient visits, conditions, and trends for{' '}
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
              className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-bold text-white hover:bg-teal-800"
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
  const topConditions = useMemo(
    () =>
      analytics.top_conditions
        .filter((item) => item.condition.trim() && item.count > 0)
        .sort(
          (left, right) =>
            right.count - left.count || left.condition.localeCompare(right.condition),
        )
        .slice(0, 5),
    [analytics],
  );
  const conditionSegments: [string, number, string][] = topConditions.map((item, index) => [
    item.condition,
    item.count,
    CONDITION_COLORS[index]!,
  ]);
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
  const customRange = scope === 'custom-range';
  const adminCurrentMonth = scope === 'current-month';

  return (
    <>
      <div className="portal-stat-grid mb-5 gap-[14px]">
        <StatCard
          label={customRange ? 'Confirmed in Range' : 'Confirmed This Month'}
          value={totalThisMonth}
          sub={
            customRange
              ? 'confirmed appointments in selected range'
              : 'confirmed appointments, including completed and no-show outcomes'
          }
        />
        <StatCard label="New Confirmed" value={totalNew} sub="new-patient appointments" />
        <StatCard label="Avg Confirmed / Day" value={avgPerDay} sub="active appointment days" />
        <StatCard label="Confirmed Follow-ups" value={followUps} sub="follow-up appointments" />
      </div>

      <div className="mb-5 space-y-5">
        <TrendCard
          chartId={`${chartIdPrefix}confirmed-trend-chart`}
          statusLabel="Confirmed"
          title="Confirmed Appointment Trend"
          description="All confirmed appointments by scheduled date, including those later visited or marked no-show."
          trends={analytics.trends.confirmed}
          series={CONFIRMED_TREND_SERIES}
          accentClass="border-t-teal-600"
        />
        <TrendCard
          chartId={`${chartIdPrefix}visited-trend-chart`}
          statusLabel="Visited"
          title="Visited Appointment Trend"
          description="Completed appointments marked as visited, grouped by their scheduled date."
          trends={analytics.trends.visited}
          series={VISITED_TREND_SERIES}
          accentClass="border-t-violet-600"
        />
      </div>

      <div
        data-testid={`${testIdPrefix}-analytics-breakdown`}
        className="portal-breakdown-grid mb-5 gap-4"
      >
        <div className="rounded-[22px] border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4">
            <p className="flex items-center gap-[7px] text-[15px] font-extrabold text-slate-900">
              ◉ Top Conditions
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {customRange
                ? 'Based on reasons for confirmed appointments in the selected range.'
                : adminCurrentMonth
                  ? 'Based on reasons for confirmed appointments in the current month.'
                  : 'Based on reasons for appointments currently confirmed.'}
            </p>
          </div>
          <div className="grid min-w-0 gap-4 sm:grid-cols-[150px_minmax(0,1fr)] sm:items-center">
            <div
              className="mx-auto h-[150px] w-[150px] rounded-full"
              style={{ background: `conic-gradient(${buildConicGradient(conditionSegments)})` }}
            >
              <div className="flex h-full items-center justify-center">
                <div className="h-[74px] w-[74px] rounded-full bg-white" />
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              {conditionSegments.length ? (
                conditionSegments.map(([name, value, color]) => (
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
                  No appointment reasons are recorded for confirmed appointments yet.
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
            Confirmed Monthly Summary
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {customRange
              ? 'Confirmed totals, including visited and no-show outcomes, matching the selected range above.'
              : 'Confirmed totals, including visited and no-show outcomes, matching the current-month cards above.'}
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className="border-b border-slate-100 px-3 py-[10px] text-left text-[11px] font-extrabold uppercase tracking-wide text-slate-400">
                  Month
                </th>
                <th className="border-b border-slate-100 px-3 py-[10px] text-left text-[11px] font-extrabold uppercase tracking-wide text-slate-400">
                  Confirmed Appointments
                </th>
                <th className="border-b border-slate-100 px-3 py-[10px] text-left text-[11px] font-extrabold uppercase tracking-wide text-slate-400">
                  New Confirmed
                </th>
                <th className="border-b border-slate-100 px-3 py-[10px] text-left text-[11px] font-extrabold uppercase tracking-wide text-slate-400">
                  Confirmed Follow-ups
                </th>
                <th className="border-b border-slate-100 px-3 py-[10px] text-left text-[11px] font-extrabold uppercase tracking-wide text-slate-400">
                  Avg Confirmed / Day
                </th>
              </tr>
            </thead>
            <tbody>
              {monthlySummary.length ? (
                monthlySummary.map((row) => (
                  <tr key={row.period_start} className="even:bg-slate-50">
                    <td className="px-3 py-3 text-sm font-bold text-slate-900">{row.label}</td>
                    <td className="px-3 py-3 text-sm text-slate-700">{row.total}</td>
                    <td className="px-3 py-3">
                      <span className="inline-block rounded-full border border-blue-200 bg-blue-50 px-[10px] py-0.5 text-[11px] font-extrabold text-blue-700">
                        {row.new_patients}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <span className="inline-block rounded-full border border-green-200 bg-green-50 px-[10px] py-0.5 text-[11px] font-extrabold text-green-700">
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
                      : adminCurrentMonth
                        ? 'No confirmed appointment data is available for the current month.'
                        : 'No confirmed appointment data is available for the last six months.'}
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
  accentClass,
}: {
  chartId: string;
  statusLabel: 'Confirmed' | 'Visited';
  title: string;
  description: string;
  trends: DoctorAnalyticsTrendGroups;
  series: TrendSeries;
  accentClass: string;
}) {
  const [groupBy, setGroupBy] = useState<GroupBy>('daily');
  const [chartType, setChartType] = useState<ChartType>('area');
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
  const accentColor = visibleSeries[0]?.color ?? series[0]?.color ?? '#0f766e';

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
      className={`rounded-[22px] border border-t-4 border-slate-200 bg-white p-5 shadow-sm ${accentClass}`}
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-extrabold text-slate-900">{title}</h2>
            <span
              className="rounded-full px-2.5 py-1 text-[10px] font-black uppercase tracking-wide"
              style={{ color: accentColor, backgroundColor: `${accentColor}14` }}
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
            options={['area', 'bar', 'line'] as const}
            value={chartType}
            onChange={setChartType}
          />
        </div>
      </div>
      <div className="min-h-[280px]">
        {hasData ? (
          chartType === 'bar' ? (
            <BarChart
              chartId={chartId}
              statusLabel={statusLabel}
              data={data}
              series={visibleSeries}
            />
          ) : (
            <LineAreaChart
              chartId={chartId}
              statusLabel={statusLabel}
              data={data}
              filled={chartType === 'area'}
              series={visibleSeries}
            />
          )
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
        <span className="mr-1 text-[11px] font-extrabold uppercase tracking-wide text-slate-400">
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
                  : 'border-slate-200 bg-slate-50 text-slate-400 hover:bg-white hover:text-slate-600'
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
    <div className="rounded-[22px] border border-slate-200 bg-white px-5 py-[18px] shadow-sm">
      <p className="text-xs font-extrabold uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-2 text-[32px] font-black text-slate-900">{value}</p>
      <p className="mt-0.5 text-[13px] text-slate-500">{sub}</p>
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
          className={`rounded-[10px] border px-[13px] py-[7px] text-[13px] font-bold transition-colors ${
            value === opt
              ? 'border-teal-700 bg-teal-50 text-teal-700'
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

function periodXPercent(index: number, length: number): number {
  return ((index + 0.5) / Math.max(length, 1)) * 100;
}

function CountChartFrame({
  ariaLabel,
  testId,
  scale,
  labels,
  compact = false,
  children,
}: {
  ariaLabel: string;
  testId: string;
  scale: CountScale;
  labels: string[];
  compact?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      data-testid={testId}
      className={`grid min-w-0 grid-cols-[2.25rem_minmax(0,1fr)] gap-x-2 ${
        compact ? 'grid-rows-[180px_auto]' : 'grid-rows-[220px_auto]'
      }`}
    >
      <div className="relative" aria-label="Count axis">
        <span className="absolute -top-5 right-0 text-[10px] font-extrabold uppercase tracking-wide text-slate-400">
          Count
        </span>
        {scale.ticks.map((tick) => {
          const isMinimum = tick === 0;
          const isMaximum = tick === scale.max;
          return (
            <span
              key={tick}
              data-axis-value={tick}
              className="absolute right-0 text-[11px] tabular-nums text-slate-500"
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
        {scale.ticks.map((tick) => (
          <span
            key={tick}
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 border-t border-slate-100"
            style={{ top: `${100 - (tick / scale.max) * 100}%` }}
          />
        ))}
        {children}
      </div>
      <div className="col-start-2 flex min-w-0 gap-1 pt-2">
        {labels.map((label, index) => (
          <span
            key={`${label}-${index}`}
            title={label}
            className="min-w-0 flex-1 truncate text-center text-[11px] text-slate-500"
          >
            {label}
          </span>
        ))}
      </div>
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
  activeIndex,
  setActiveIndex,
}: {
  chartId: string;
  statusLabel: string;
  data: DoctorAnalyticsPoint[];
  series: TrendSeries;
  scale: CountScale;
  accentColor: string;
  activeIndex: number | null;
  setActiveIndex: (index: number | null) => void;
}) {
  const active = activeIndex === null ? null : data[activeIndex];
  const activeX = activeIndex === null ? 50 : periodXPercent(activeIndex, data.length);
  const activeValue = active ? Math.max(0, ...series.map((item) => active[item.key])) : 0;
  const activeY = active ? 100 - (activeValue / scale.max) * 100 : 50;
  const placeBelow = activeY < 32;

  return (
    <>
      <div className="absolute inset-0 z-10 flex">
        {data.map((point, index) => {
          const tooltipId = `${chartId}-tooltip-${point.period_start}`;
          const description = `${point.label}: ${series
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
            <p className="mb-1 font-extrabold">{active.label}</p>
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
}: {
  data: DoctorAnalyticsPoint[];
  statusLabel: string;
  series: TrendSeries;
}) {
  return (
    <ul className="sr-only" aria-label={`${statusLabel} appointment trend values`}>
      {data.map((point) => (
        <li key={point.period_start}>
          {point.label}: {series.map((item) => `${item.label} ${point[item.key]}`).join(', ')}
        </li>
      ))}
    </ul>
  );
}

function BarChart({
  chartId,
  statusLabel,
  data,
  series,
}: {
  chartId: string;
  statusLabel: string;
  data: DoctorAnalyticsPoint[];
  series: TrendSeries;
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const scale = trendScale(data, series);
  const accentColor = series[0]?.color ?? '#0f766e';

  useEffect(() => setActiveIndex(null), [data, series]);

  return (
    <>
      <CountChartFrame
        ariaLabel={`${statusLabel} appointment trend chart`}
        testId={chartId}
        scale={scale}
        labels={data.map((point) => point.label)}
      >
        <div className="pointer-events-none absolute inset-0 flex items-end">
          {data.map((point) => (
            <div
              key={point.period_start}
              className="flex h-full min-w-0 flex-1 items-end justify-center gap-1 px-1"
            >
              {series.map((item) => {
                const value = point[item.key];
                return (
                  <div
                    key={item.key}
                    className="min-w-[3px] max-w-[18px] flex-1 rounded-t-[5px]"
                    style={{
                      height: value > 0 ? `${Math.max(3, (value / scale.max) * 100)}%` : '2px',
                      background: item.color,
                      opacity: value > 0 ? 1 : 0.35,
                    }}
                    title={`${point.label}: ${item.label} ${value}`}
                  />
                );
              })}
            </div>
          ))}
        </div>
        <TrendInteractionLayer
          chartId={chartId}
          statusLabel={statusLabel}
          data={data}
          series={series}
          scale={scale}
          accentColor={accentColor}
          activeIndex={activeIndex}
          setActiveIndex={setActiveIndex}
        />
      </CountChartFrame>
      <TrendAccessibleSummary data={data} statusLabel={statusLabel} series={series} />
    </>
  );
}

function LineAreaChart({
  chartId,
  statusLabel,
  data,
  filled,
  series,
}: {
  chartId: string;
  statusLabel: string;
  data: DoctorAnalyticsPoint[];
  filled: boolean;
  series: TrendSeries;
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const scale = trendScale(data, series);
  const accentColor = series[0]?.color ?? '#0f766e';
  const seriesPoints = series.map((item) => ({
    ...item,
    points: data.map((point, index) => {
      const value = point[item.key];
      const x = periodXPercent(index, data.length) * 10;
      const y = 214 - (value / scale.max) * 208;
      return { x, y, value, point };
    }),
  }));
  const totalPoints = seriesPoints[0]?.points ?? [];
  const totalLine = totalPoints.map((point) => `${point.x},${point.y}`).join(' ');

  useEffect(() => setActiveIndex(null), [data, filled, series]);

  return (
    <>
      <CountChartFrame
        ariaLabel={`${statusLabel} appointment trend chart`}
        testId={chartId}
        scale={scale}
        labels={data.map((point) => point.label)}
      >
        <svg
          viewBox="0 0 1000 220"
          aria-hidden="true"
          focusable="false"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
        >
          {filled && totalPoints.length ? (
            <polygon
              points={`${totalPoints[0]!.x},214 ${totalLine} ${totalPoints.at(-1)!.x},214`}
              fill={`${accentColor}1f`}
            />
          ) : null}
          {seriesPoints.map((series) => (
            <polyline
              key={series.key}
              points={series.points.map((point) => `${point.x},${point.y}`).join(' ')}
              fill="none"
              stroke={series.color}
              strokeWidth={series.key === 'total' ? 4 : 3}
              vectorEffect="non-scaling-stroke"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
          {seriesPoints.flatMap((series) =>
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
                  {point.point.label}: {series.label} {point.value}
                </title>
              </circle>
            )),
          )}
        </svg>
        <TrendInteractionLayer
          chartId={chartId}
          statusLabel={statusLabel}
          data={data}
          series={series}
          scale={scale}
          accentColor={accentColor}
          activeIndex={activeIndex}
          setActiveIndex={setActiveIndex}
        />
      </CountChartFrame>
      <TrendAccessibleSummary data={data} statusLabel={statusLabel} series={series} />
    </>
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
      labels={data.map((item) => item.label)}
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
              <span className="pointer-events-none absolute inset-y-0 left-1/2 border-l-2 border-amber-600 opacity-0 group-focus-visible:opacity-40" />
              <span
                className={`pointer-events-none relative w-full max-w-[34px] rounded-t-[5px] ${
                  index % 2 === 0 ? 'bg-amber-600' : 'bg-amber-400'
                }`}
                style={{
                  height: count > 0 ? `${Math.max(3, (count / scale.max) * 100)}%` : '2px',
                  opacity: count > 0 ? 1 : 0.35,
                }}
                title={`${label}: ${count}`}
              >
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
