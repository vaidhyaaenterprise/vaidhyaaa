import type { ReactNode } from 'react';

type WorkspaceEmptyStateProps = {
  icon: 'calendar' | 'phone' | 'book';
  title: string;
  description: string;
  features?: string[];
  children?: ReactNode;
};

export function WorkspaceEmptyState({
  icon,
  title,
  description,
  features = [],
  children,
}: WorkspaceEmptyStateProps) {
  return (
    <section className="overflow-hidden rounded-[22px] border border-slate-200 bg-white shadow-card">
      <div className="flex flex-col items-center bg-gradient-to-b from-brand-50/80 to-white px-5 py-12 text-center sm:px-10 sm:py-16">
        <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-brand-100 bg-white text-brand-700 shadow-sm">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            className="h-8 w-8"
            aria-hidden="true"
          >
            {icon === 'calendar' ? (
              <>
                <rect x="3" y="5" width="18" height="16" rx="3" />
                <path d="M16 3v4M8 3v4M3 11h18m-13 5h3m2 0h3" />
              </>
            ) : icon === 'phone' ? (
              <path d="m8 3 2 5-3 2a15 15 0 0 0 7 7l2-3 5 2v3a2 2 0 0 1-2 2A18 18 0 0 1 3 5a2 2 0 0 1 2-2h3Z" />
            ) : (
              <path d="M12 5C8 2 4 3 2 4v16c4-2 7-1 10 1 3-2 6-3 10-1V4c-2-1-6-2-10 1Zm0 0v16M5 8l4 1m-4 3 4 1m6-4 4-1m-4 5 4-1" />
            )}
          </svg>
        </div>
        <h2 className="max-w-xl text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">
          {title}
        </h2>
        <p className="mt-3 max-w-xl text-sm leading-7 text-slate-500 sm:text-base">{description}</p>
        {children ? (
          <div className="mt-7 flex max-w-full flex-wrap items-center justify-center gap-3">
            {children}
          </div>
        ) : null}
      </div>
      {features.length > 0 ? (
        <ul className="grid gap-4 border-t border-slate-100 px-5 py-6 sm:grid-cols-3 sm:px-8">
          {features.map((feature) => (
            <li
              key={feature}
              className="flex min-w-0 items-start gap-2.5 text-sm leading-6 text-slate-600"
            >
              <span
                className="mt-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700"
                aria-hidden="true"
              >
                <svg
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  className="h-3 w-3"
                >
                  <path d="m4 8 2.5 2.5L12 5" />
                </svg>
              </span>
              {feature}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
