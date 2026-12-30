'use client';

import { useEffect, useRef, useState } from 'react';

import type { DoctorAnalyticsPoint, DoctorAnalyticsTrendGroups } from '@/lib/api/doctor-analytics';
import { formatCalendarDate } from '@/lib/clinic-time';

type GroupBy = keyof DoctorAnalyticsTrendGroups;
const LABEL_GAP = 12;

export function formatTrendPeriod(
  point: Pick<DoctorAnalyticsPoint, 'period_start' | 'label'>,
  groupBy: GroupBy,
) {
  const label = formatCalendarDate(point.period_start);
  if (label === point.period_start) return point.label;
  if (groupBy === 'monthly') return label.slice(3);
  return groupBy === 'weekly' ? `Week of ${label}` : label;
}

export function periodXPercent(index: number, length: number): number {
  return ((index + 0.5) / Math.max(length, 1)) * 100;
}

function selectTicks(length: number, width: number, labelWidth: number, maxLabels: number) {
  const last = length - 1;
  const labelLeft = (index: number) =>
    Math.min(
      Math.max((periodXPercent(index, length) / 100) * width - labelWidth / 2, 0),
      width - labelWidth,
    );
  const capacity = Math.min(
    length,
    maxLabels,
    Math.floor((width + LABEL_GAP) / (labelWidth + LABEL_GAP)),
  );

  // Keep the range endpoints and leave room for their full labels at the edges.
  for (let count = capacity; count >= 2; count -= 1) {
    const indices = Array.from({ length: count }, (_, index) =>
      Math.round((index * last) / (count - 1)),
    );
    if (
      indices.every(
        (index, order) =>
          order === 0 ||
          labelLeft(index) - labelLeft(indices[order - 1]!) >= labelWidth + LABEL_GAP,
      )
    ) {
      return indices;
    }
  }
  return length ? [Math.floor(last / 2)] : [];
}

export function TrendDateAxis({
  data,
  groupBy,
}: {
  data: DoctorAnalyticsPoint[];
  groupBy: GroupBy;
}) {
  const axis = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(320);

  useEffect(() => {
    const element = axis.current;
    if (!element) return;
    const update = () => {
      if (element.clientWidth > 0) setWidth(element.clientWidth);
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const labelWidth = Math.min(width, groupBy === 'monthly' ? 60 : 76);
  const ticks = selectTicks(data.length, width, labelWidth, groupBy === 'monthly' ? 12 : 11);

  return (
    <div ref={axis} aria-hidden="true" className="relative h-8 min-w-0 text-xs text-slate-600">
      {ticks.map((index) => {
        const point = data[index]!;
        const position = periodXPercent(index, data.length);
        const center = (position / 100) * width;
        const half = labelWidth / 2;
        const align = center < half ? 'left' : center > width - half ? 'right' : 'center';
        const label = formatTrendPeriod(point, groupBy === 'monthly' ? 'monthly' : 'daily');

        return (
          <span key={point.period_start}>
            <span
              className="absolute top-0 h-1.5 border-l border-slate-300"
              style={{ left: `${position}%` }}
            />
            <time
              dateTime={point.period_start}
              className="absolute top-2.5 -translate-x-1/2 whitespace-nowrap font-medium tabular-nums"
              style={{
                left: `clamp(${half}px, ${position}%, calc(100% - ${half}px))`,
                width: labelWidth,
                textAlign: align,
              }}
            >
              {label}
            </time>
          </span>
        );
      })}
    </div>
  );
}
