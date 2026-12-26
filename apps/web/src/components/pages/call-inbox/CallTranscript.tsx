'use client';

import { useEffect, useId, useState } from 'react';
import type { CallInboxTranscriptResponse } from '@vaidya/shared';
import { fetchCallTranscript } from '@/lib/api/clinic-clinical';

type TranscriptState =
  | { status: 'loading' | 'error' }
  | { status: 'ready'; turns: CallInboxTranscriptResponse['turns'] };

const SPEAKER_LABELS = { patient: 'Caller', assistant: 'AI agent', system: 'System' } as const;

export function CallTranscript({ clinicId, callId }: { clinicId: string; callId: string }) {
  const headingId = useId();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<TranscriptState>({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading' });
    void fetchCallTranscript(clinicId, callId, controller.signal)
      .then((turns) => {
        if (!controller.signal.aborted) setState({ status: 'ready', turns });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ status: 'error' });
      });
    return () => controller.abort();
  }, [clinicId, callId, attempt]);

  return (
    <section aria-labelledby={headingId}>
      <h3 id={headingId} className="mb-2 text-sm font-bold uppercase tracking-wider text-slate-500">
        Transcript
      </h3>
      {state.status === 'loading' && (
        <p role="status" className="text-sm text-slate-600">
          Loading transcript…
        </p>
      )}
      {state.status === 'error' && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <p role="alert" className="text-slate-700">
            Could not load the transcript.
          </p>
          <button
            type="button"
            className="font-bold text-brand-700 underline"
            onClick={() => setAttempt((value) => value + 1)}
          >
            Retry transcript
          </button>
        </div>
      )}
      {state.status === 'ready' &&
        (state.turns.length === 0 ? (
          <p className="text-sm text-slate-600">Transcript unavailable.</p>
        ) : (
          <ol className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-slate-50">
            {state.turns.map((turn) => (
              <li key={turn.id} className="space-y-1 px-3 py-2.5 text-sm">
                <p className="font-semibold text-slate-900">{SPEAKER_LABELS[turn.speaker]}</p>
                <p dir="auto" className="whitespace-pre-wrap break-words text-slate-700">
                  {turn.transcript_text}
                </p>
              </li>
            ))}
          </ol>
        ))}
    </section>
  );
}
