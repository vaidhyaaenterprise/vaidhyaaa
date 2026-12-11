'use client';

import Link from 'next/link';
import type { ClinicSetupProgress, ClinicSetupStepId } from '@/lib/clinic-setup-status';

export type ClinicGettingStartedProps = {
  data: ClinicSetupProgress;
  title?: string;
  description?: string;
  onSelectStep?: (id: ClinicSetupStepId) => void;
  onContinueStep?: (id: ClinicSetupStepId) => void;
  activeStepId?: ClinicSetupStepId;
  compact?: boolean;
};

function StepIcon({ id, complete }: { id: ClinicSetupStepId; complete: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="h-5 w-5 shrink-0"
    >
      {complete ? (
        <path d="m5 12 4 4L19 6" />
      ) : id === 'doctors' ? (
        <>
          <circle cx="12" cy="7" r="3" />
          <path d="M5 21v-3a7 7 0 0 1 14 0v3M16 17h4M18 15v4" />
        </>
      ) : id === 'hours' ? (
        <>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </>
      ) : id === 'schedules' ? (
        <>
          <rect x="3" y="5" width="18" height="16" rx="3" />
          <path d="M7 3v4m10-4v4M3 11h18m-13 4h2m4 0h2" />
        </>
      ) : (
        <>
          <path d="M4 6h16M4 12h16M4 18h16" />
          <circle cx="8" cy="6" r="2" fill="currentColor" />
          <circle cx="16" cy="12" r="2" fill="currentColor" />
          <circle cx="10" cy="18" r="2" fill="currentColor" />
        </>
      )}
    </svg>
  );
}

export function ClinicGettingStarted({
  data,
  title,
  description,
  onSelectStep,
  onContinueStep,
  activeStepId,
  compact = false,
}: ClinicGettingStartedProps) {
  const next = data.steps.find((step) => !step.complete) ?? data.steps[0];
  const nextHref =
    next?.id === 'doctors' && !next.complete
      ? `${next.href}${next.href.includes('?') ? '&' : '?'}action=add-doctor`
      : next?.href;
  const percentage = Math.round((data.completedCount / data.steps.length) * 100);
  const actionClass =
    'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-brand-700 px-4 py-2.5 text-sm font-extrabold text-white transition hover:bg-brand-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700';
  return (
    <section
      aria-label="Clinic getting started"
      className={`min-w-0 overflow-hidden rounded-[22px] border border-brand-100 bg-white shadow-sm ${compact ? 'p-4 sm:p-5' : 'p-5 sm:p-7'}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-2xl">
          <p className="mb-2 text-[11px] font-extrabold uppercase tracking-[0.16em] text-brand-700">
            Getting started
          </p>
          <h2
            className={`${compact ? 'text-xl' : 'text-2xl sm:text-[28px]'} font-black leading-tight tracking-tight text-slate-900`}
          >
            {title ??
              (data.complete
                ? 'Your core setup is saved'
                : data.completedCount
                  ? 'Finish your clinic setup'
                  : 'Set up your clinic')}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-500">
            {description ?? 'Complete these setup steps to start accepting appointments.'}
          </p>
        </div>
        <span className="rounded-full border border-brand-100 bg-brand-50 px-3 py-1.5 text-xs font-extrabold text-brand-800">
          {data.completedCount} of {data.steps.length} steps saved
        </span>
      </div>
      <div
        role="progressbar"
        aria-label="Clinic setup progress"
        aria-valuemin={0}
        aria-valuemax={data.steps.length}
        aria-valuenow={data.completedCount}
        className="my-5 h-2 overflow-hidden rounded-full bg-slate-100"
      >
        <div
          className="h-full rounded-full bg-brand-600 transition-[width]"
          style={{ width: `${percentage}%` }}
        />
      </div>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {data.steps.map((step, index) => {
          const selected = activeStepId === step.id;
          const className = `group min-w-0 rounded-2xl border p-4 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-700 ${selected ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600' : 'border-slate-200 bg-white hover:border-brand-300 hover:bg-brand-50/50'}`;
          const content = (
            <>
              <span className="mb-4 flex items-center justify-between gap-2">
                <span
                  className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${step.complete ? 'bg-brand-700 text-white' : 'bg-brand-50 text-brand-700'}`}
                >
                  <StepIcon id={step.id} complete={step.complete} />
                </span>
                <span
                  className={`text-[11px] font-bold ${step.complete ? 'text-brand-700' : 'text-slate-400'}`}
                >
                  {step.complete ? 'Saved' : `Step ${index + 1}`}
                </span>
              </span>
              <span className="block text-sm font-extrabold text-slate-900">{step.title}</span>
              <span className="mt-1.5 block text-xs leading-relaxed text-slate-500">
                {step.description}
              </span>
            </>
          );
          return onSelectStep ? (
            <button
              key={step.id}
              type="button"
              aria-label={step.title}
              aria-current={selected ? 'step' : undefined}
              onClick={() => onSelectStep(step.id)}
              className={className}
            >
              {content}
            </button>
          ) : (
            <Link
              key={step.id}
              href={step.href}
              aria-label={step.title}
              aria-current={selected ? 'step' : undefined}
              className={className}
            >
              {content}
            </Link>
          );
        })}
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-slate-50 px-4 py-4">
        <p className="max-w-lg text-xs leading-relaxed text-slate-500">
          Each completed step reflects details saved for your clinic. You can review these settings
          at any time.
        </p>
        {next ? (
          onSelectStep ? (
            <button
              type="button"
              onClick={() => (onContinueStep ?? onSelectStep)(next.id)}
              className={actionClass}
            >
              {data.complete ? 'Review clinic setup' : `Continue: ${next.title}`}
              <span aria-hidden="true">→</span>
            </button>
          ) : (
            <Link href={nextHref ?? next.href} className={actionClass}>
              {data.complete ? 'Review clinic setup' : `Continue: ${next.title}`}
              <span aria-hidden="true">→</span>
            </Link>
          )
        ) : null}
      </div>
    </section>
  );
}
