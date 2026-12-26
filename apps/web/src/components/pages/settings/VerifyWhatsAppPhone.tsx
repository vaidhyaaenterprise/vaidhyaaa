'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  PHONE_VERIFICATION_VALIDATION_MESSAGE,
  isValidPhoneVerificationNumber,
} from '@vaidya/shared';
import { ApiRequestError } from '@/lib/api/client';
import {
  requestPhoneVerification,
  verifyPhoneVerification,
} from '@/lib/api/notification-preferences';

export function VerifyWhatsAppPhone({
  phone,
  onVerified,
}: {
  phone: string | null;
  onVerified: (phone: string) => void;
}) {
  const inputId = useId();
  const active = useRef(true);
  const operation = useRef<symbol | null>(null);
  const currentPhone = useRef(phone);
  const lastPhone = useRef(phone);
  currentPhone.current = phone;
  const [savedPhone, setSavedPhone] = useState(phone);
  const [editing, setEditing] = useState(false);
  const [number, setNumber] = useState(phone ?? '');
  const [challenge, setChallenge] = useState<string | null>(null);
  const [otp, setOtp] = useState('');
  const [pending, setPending] = useState<'send' | 'verify' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const busy = pending !== null;
  const trimmedNumber = number.trim();
  const validNumber = isValidPhoneVerificationNumber(trimmedNumber);
  const invalidNumber = Boolean(trimmedNumber) && !validNumber;

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      operation.current = null;
    };
  }, []);

  useEffect(() => {
    if (phone === lastPhone.current) return;
    lastPhone.current = phone;
    operation.current = null;
    setSavedPhone(phone);
    setNumber(phone ?? '');
    setEditing(false);
    setChallenge(null);
    setOtp('');
    setPending(null);
    setError(null);
    setNotice(null);
  }, [phone]);

  const startEditing = () => {
    if (operation.current) return;
    setEditing(true);
    setNumber(savedPhone ?? '');
    setChallenge(null);
    setOtp('');
    setError(null);
    setNotice(null);
  };

  const cancel = () => {
    if (operation.current) return;
    setEditing(false);
    setNumber(savedPhone ?? '');
    setChallenge(null);
    setOtp('');
    setError(null);
    setNotice(null);
  };

  const send = async () => {
    if (operation.current || !validNumber) return;
    const token = Symbol('phone-code');
    const originPhone = currentPhone.current;
    operation.current = token;
    const isCurrent = () =>
      active.current && operation.current === token && currentPhone.current === originPhone;
    setPending('send');
    setError(null);
    setNotice(null);
    setOtp('');
    try {
      const result = await requestPhoneVerification(trimmedNumber);
      if (!isCurrent()) return;
      if (!result.challenge_id) throw new Error('Missing phone verification challenge.');
      setChallenge(result.challenge_id);
      setNotice(`Enter the verification code sent to ${trimmedNumber}.`);
    } catch (cause) {
      if (isCurrent()) {
        setChallenge(null);
        setError(
          cause instanceof ApiRequestError
            ? cause.apiError.message
            : 'Could not send a verification code. Please try again.',
        );
      }
    } finally {
      if (active.current && operation.current === token) {
        operation.current = null;
        setPending(null);
      }
    }
  };

  const verify = async () => {
    if (operation.current || !challenge || !/^\d{6}$/.test(otp)) return;
    const token = Symbol('verify-phone');
    const originPhone = currentPhone.current;
    operation.current = token;
    const isCurrent = () =>
      active.current && operation.current === token && currentPhone.current === originPhone;
    setPending('verify');
    setError(null);
    setNotice(null);
    try {
      const result = await verifyPhoneVerification(challenge, otp);
      if (!isCurrent()) return;
      if (result.verified !== true || !result.phone?.trim())
        throw new Error('Phone verification was not confirmed.');
      lastPhone.current = result.phone;
      setSavedPhone(result.phone);
      setNumber(result.phone);
      setEditing(false);
      setChallenge(null);
      setOtp('');
      setNotice('Your WhatsApp number was verified and saved.');
      onVerified(result.phone);
    } catch (cause) {
      if (isCurrent())
        setError(
          cause instanceof ApiRequestError
            ? cause.apiError.message
            : 'Could not verify this code. Please try again.',
        );
    } finally {
      if (active.current && operation.current === token) {
        operation.current = null;
        setPending(null);
      }
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (challenge) void verify();
    else void send();
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 border-y border-slate-200 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-brand-700"
            aria-hidden="true"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              className="h-5 w-5"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M8 3H6a2 2 0 0 0-2 2c0 8.3 6.7 15 15 15a2 2 0 0 0 2-2v-2l-5-2-2 2a12 12 0 0 1-6-6l2-2-2-5Z"
              />
            </svg>
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-slate-500">Notification number</p>
            <p className="mt-0.5 break-all text-sm font-bold tracking-wide text-slate-900">
              {savedPhone || 'No number added'}
            </p>
          </div>
        </div>
        {!editing && (
          <button
            type="button"
            onClick={startEditing}
            className="shrink-0 self-start rounded-xl border border-brand-200 bg-white px-3 py-2 text-xs font-bold text-brand-700 transition-colors hover:bg-brand-50 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:ring-offset-2 sm:self-auto"
          >
            {savedPhone ? 'Update number' : 'Add number'}
          </button>
        )}
      </div>
      {editing && (
        <form
          onSubmit={submit}
          aria-label="Update notification number"
          aria-busy={busy}
          className="space-y-4 rounded-xl border border-slate-200 p-4"
        >
          <p className="text-xs leading-relaxed text-slate-500">
            Verify the new number before it replaces your saved notification number.
          </p>
          <div>
            <label htmlFor={inputId} className="block text-xs font-bold text-slate-700">
              WhatsApp number
            </label>
            <input
              id={inputId}
              type="tel"
              autoComplete="tel"
              value={number}
              maxLength={64}
              required
              disabled={busy}
              aria-invalid={invalidNumber || undefined}
              aria-describedby={`${inputId}-hint`}
              placeholder="+91 98765 43210"
              onChange={(event) => {
                setNumber(event.target.value);
                setChallenge(null);
                setOtp('');
                setError(null);
                setNotice(null);
              }}
              className="mt-1.5 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/10 disabled:bg-slate-50"
            />
            <p
              id={`${inputId}-hint`}
              className={
                invalidNumber ? 'mt-1 text-xs text-red-700' : 'mt-1 text-xs text-slate-500'
              }
            >
              {PHONE_VERIFICATION_VALIDATION_MESSAGE}
            </p>
          </div>
          {challenge && (
            <div>
              <label htmlFor={`${inputId}-otp`} className="block text-xs font-bold text-slate-700">
                Verification code
              </label>
              <input
                id={`${inputId}-otp`}
                inputMode="numeric"
                autoComplete="one-time-code"
                value={otp}
                maxLength={6}
                required
                disabled={busy}
                onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))}
                className="mt-1.5 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm tracking-[0.25em] text-slate-900 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/10 disabled:bg-slate-50"
              />
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="submit"
              disabled={busy || !validNumber || Boolean(challenge && otp.length !== 6)}
              className="rounded-xl bg-brand-700 px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {pending === 'verify'
                ? 'Verifying…'
                : pending === 'send' && !challenge
                  ? 'Sending…'
                  : challenge
                    ? 'Verify and save'
                    : 'Send verification code'}
            </button>
            {challenge && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void send()}
                className="rounded-xl border border-brand-200 bg-white px-3 py-2.5 text-xs font-bold text-brand-700 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {pending === 'send' ? 'Sending…' : 'Resend code'}
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={cancel}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-xs font-medium text-brand-700">
          {notice}
        </p>
      )}
    </div>
  );
}
