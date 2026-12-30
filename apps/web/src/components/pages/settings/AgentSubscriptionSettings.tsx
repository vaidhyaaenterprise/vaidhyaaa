'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  CLINIC_REQUESTED_PLAN_MAX_LENGTH,
  PLATFORM_OPERATIONS_EMAIL,
  formatClinicUpgradeRequestSubject,
  type ClinicSubscriptionUpgradeRequest,
} from '@vaidya/shared';

import { ApiRequestError } from '@/lib/api/client';

export function AgentSubscriptionSettings({
  planName,
  onRequestUpgrade,
}: {
  planName: string | null;
  onRequestUpgrade?: ((input: ClinicSubscriptionUpgradeRequest) => Promise<void>) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [requestedPlan, setRequestedPlan] = useState('');
  const [sending, setSending] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submitting = useRef(false);
  const requestId = useRef<string | null>(null);
  const requestedPlanInput = useRef<HTMLTextAreaElement>(null);
  const formId = useId();
  const inputId = useId();

  useEffect(() => {
    if (open) requestedPlanInput.current?.focus();
  }, [open]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const plan = requestedPlan.trim();
    if (!onRequestUpgrade || !plan || submitting.current) return;
    submitting.current = true;
    setSending(true);
    setError(null);
    try {
      requestId.current ??= crypto.randomUUID();
      await onRequestUpgrade({ request_id: requestId.current, requested_plan: plan });
      setSubmitted(true);
      setOpen(false);
      setRequestedPlan('');
      requestId.current = null;
    } catch (cause) {
      setError(
        cause instanceof ApiRequestError
          ? cause.apiError.message
          : 'Could not submit your upgrade request. Please try again.',
      );
    } finally {
      submitting.current = false;
      setSending(false);
    }
  }

  return (
    <div className="mt-3 space-y-3">
      <div className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 p-3">
        <span className="text-sm font-semibold text-slate-600">Subscription plan</span>
        <span className="min-w-0 break-words text-right text-sm font-bold text-slate-900">
          {planName ?? 'Unavailable'}
        </span>
      </div>

      {onRequestUpgrade && (
        <div className="rounded-lg bg-slate-50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm font-semibold text-slate-600">Need more AI call minutes?</span>
            <button
              type="button"
              aria-expanded={open}
              aria-controls={open ? formId : undefined}
              disabled={sending}
              onClick={() => {
                setOpen(!open);
                setSubmitted(false);
              }}
              className="rounded-xl border border-brand-200 bg-white px-3 py-1.5 text-xs font-bold text-brand-700 hover:bg-brand-50 disabled:opacity-50"
            >
              Upgrade plan
            </button>
          </div>
          {submitted && (
            <p role="status" className="mt-3 text-sm font-semibold text-brand-800">
              Upgrade request submitted.
            </p>
          )}
          {open && (
            <form
              id={formId}
              onSubmit={(event) => void submit(event)}
              className="mt-3 space-y-3 border-t border-slate-200 pt-3"
              aria-busy={sending}
            >
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                <dt className="font-semibold text-slate-600">To</dt>
                <dd className="min-w-0 break-words text-slate-900">{PLATFORM_OPERATIONS_EMAIL}</dd>
                <dt className="font-semibold text-slate-600">Subject</dt>
                <dd className="min-w-0 break-words text-slate-900">
                  {formatClinicUpgradeRequestSubject(planName ?? undefined)}
                </dd>
              </dl>
              <div>
                <label htmlFor={inputId} className="block text-sm font-semibold text-slate-700">
                  Requested plan
                </label>
                <textarea
                  id={inputId}
                  ref={requestedPlanInput}
                  value={requestedPlan}
                  onChange={(event) => {
                    setRequestedPlan(event.target.value);
                    requestId.current = null;
                  }}
                  required
                  rows={3}
                  maxLength={CLINIC_REQUESTED_PLAN_MAX_LENGTH}
                  disabled={sending}
                  placeholder="For example, Pro or a Custom plan with 90 minutes per day."
                  className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/20 disabled:opacity-60"
                />
              </div>
              {error && (
                <p role="alert" className="text-sm font-semibold text-red-700">
                  {error}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={sending || !requestedPlan.trim()}
                  className="rounded-xl bg-brand-700 px-4 py-2 text-sm font-bold text-white hover:bg-brand-800 disabled:opacity-50"
                >
                  {sending ? 'Submitting…' : 'Send request'}
                </button>
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => setOpen(false)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
