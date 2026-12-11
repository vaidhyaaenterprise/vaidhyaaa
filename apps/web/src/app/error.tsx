'use client';

import { useEffect } from 'react';
import { reportBrowserError } from '@/lib/observability/browser-errors';

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => reportBrowserError('render_error', error), [error]);
  return (
    <main className="mx-auto max-w-lg p-8 text-center">
      <h1 className="text-2xl font-bold text-slate-900">This page could not load</h1>
      <p className="mt-3 text-slate-600">Please try again.</p>
      <button
        type="button"
        onClick={reset}
        className="mt-6 rounded-xl bg-brand-700 px-5 py-3 font-semibold text-white"
      >
        Try again
      </button>
    </main>
  );
}
