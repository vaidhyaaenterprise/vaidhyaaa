'use client';

import { useEffect, useRef, useState } from 'react';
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
  const active = useRef(true);
  const [number, setNumber] = useState(phone ?? '');
  const [challenge, setChallenge] = useState<string | null>(null);
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  const send = async () => {
    if (busy || !number.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    setChallenge(null);
    setOtp('');
    try {
      const result = await requestPhoneVerification(number.trim());
      if (!active.current) return;
      setChallenge(result.challenge_id);
      setNotice('A verification code was sent to this WhatsApp number. It expires in 10 minutes.');
    } catch (cause) {
      if (active.current)
        setError(
          cause instanceof ApiRequestError
            ? cause.apiError.message
            : 'Could not send a verification code.',
        );
    } finally {
      if (active.current) setBusy(false);
    }
  };
  const verify = async () => {
    if (busy || !challenge || !/^\d{6}$/.test(otp)) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await verifyPhoneVerification(challenge, otp);
      if (!active.current) return;
      onVerified(result.phone);
      setNumber(result.phone);
      setChallenge(null);
      setOtp('');
      setNotice('Your WhatsApp number was verified and saved.');
    } catch (cause) {
      if (active.current)
        setError(
          cause instanceof ApiRequestError ? cause.apiError.message : 'Could not verify this code.',
        );
    } finally {
      if (active.current) setBusy(false);
    }
  };
  return (
    <div className="mt-5 space-y-3 border-t border-slate-100 pt-4">
      <p className="text-sm font-bold text-slate-900">
        {phone ? 'Change your WhatsApp number' : 'Add your WhatsApp number'}
      </p>
      <label className="block text-sm font-semibold text-slate-700">
        WhatsApp number
        <input
          type="tel"
          autoComplete="tel"
          value={number}
          maxLength={64}
          disabled={busy}
          onChange={(event) => {
            setNumber(event.target.value);
            setChallenge(null);
            setOtp('');
            setError(null);
            setNotice(null);
          }}
          className="mt-1 block w-full rounded-xl border border-slate-200 p-3"
        />
      </label>
      <button
        type="button"
        disabled={busy || !number.trim()}
        onClick={() => void send()}
        className="rounded-xl border border-teal-200 px-4 py-2 text-sm font-bold text-teal-700 disabled:opacity-50"
      >
        {busy && !challenge ? 'Sending…' : challenge ? 'Resend code' : 'Send code'}
      </button>
      {challenge ? (
        <>
          <label className="block text-sm font-semibold text-slate-700">
            Verification code
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              value={otp}
              maxLength={6}
              disabled={busy}
              onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))}
              className="mt-1 block w-full rounded-xl border border-slate-200 p-3"
            />
          </label>
          <button
            type="button"
            disabled={busy || otp.length !== 6}
            onClick={() => void verify()}
            className="rounded-xl bg-teal-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
          >
            {busy ? 'Verifying…' : 'Verify number'}
          </button>
        </>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="text-sm text-teal-700">
          {notice}
        </p>
      ) : null}
    </div>
  );
}
