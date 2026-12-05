'use client';

import { useEffect } from 'react';
import { reportBrowserError } from '@/lib/observability/browser-errors';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => reportBrowserError('render_error', error), [error]);
  return (
    <html lang="en">
      <body>
        <main
          style={{
            margin: '4rem auto',
            maxWidth: '32rem',
            padding: '2rem',
            textAlign: 'center',
            fontFamily: 'sans-serif',
          }}
        >
          <h1>The application could not load</h1>
          <p>Please try again.</p>
          <button type="button" onClick={reset}>
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
