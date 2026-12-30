'use client';

import { useEffect, useMemo, useState } from 'react';
import type { ClinicRole } from '@vaidya/shared';

import {
  forgotPassword,
  requestDoctorPasswordReset,
  resendPasswordResetCode,
  resetDoctorPassword,
  resetPassword,
  verifyDoctorPasswordResetCode,
  verifyPasswordResetCode,
} from '@/lib/api/auth';
import { ApiRequestError } from '@/lib/api/client';

const inputClasses =
  'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-brand-500';

const RESEND_COOLDOWN_SECONDS = 60;

type Step = 'identify' | 'verify' | 'new_password' | 'success';

export type ForgotPasswordFlowProps = {
  role?: ClinicRole;
  initialIdentifier?: string;
  onBack: () => void;
  onDone: () => void;
};

function errorMessage(err: unknown, fallback: string): string {
  return err instanceof ApiRequestError ? err.apiError.message : fallback;
}

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) {
    return email;
  }
  const visible = local.slice(0, Math.min(1, local.length));
  return `${visible}${'*'.repeat(Math.max(1, local.length - 1))}@${domain}`;
}

export function ForgotPasswordFlow({
  role = 'clinic_admin',
  initialIdentifier = '',
  onBack,
  onDone,
}: ForgotPasswordFlowProps) {
  const [step, setStep] = useState<Step>('identify');
  const [channel, setChannel] = useState<'whatsapp' | 'email'>(
    role === 'doctor' ? 'whatsapp' : 'email',
  );
  const [identifier, setIdentifier] = useState(initialIdentifier);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [codeSentAt, setCodeSentAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const useWhatsApp = channel === 'whatsapp';
  const login = identifier.trim();
  const identifierValid = useWhatsApp
    ? login.length > 0 && login.length <= 80
    : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(login);
  const codeValid = /^\d{6}$/.test(otp);
  const passwordValid =
    newPassword.length >= 6 &&
    (!useWhatsApp || newPassword.length <= 128) &&
    confirmPassword === newPassword;

  const remainingCooldown = useMemo(() => {
    if (!codeSentAt) {
      return 0;
    }
    return Math.max(
      0,
      Math.ceil((codeSentAt + RESEND_COOLDOWN_SECONDS * 1000 - now) / 1000),
    );
  }, [codeSentAt, now]);

  useEffect(() => {
    if (!codeSentAt || codeSentAt + RESEND_COOLDOWN_SECONDS * 1000 <= now) {
      return;
    }
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [codeSentAt, now]);

  const handleSendCode = async (resend = false) => {
    if (!identifierValid || busy || (resend && remainingCooldown > 0)) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (useWhatsApp) {
        const result = await requestDoctorPasswordReset(login);
        setChallengeId(result.challenge_id);
      } else {
        const send = resend ? resendPasswordResetCode : forgotPassword;
        await send(login);
      }
      const sentAt = Date.now();
      setCodeSentAt(sentAt);
      setNow(sentAt);
      setOtp('');
      setStep('verify');
    } catch (err) {
      setError(
        errorMessage(
          err,
          'Could not send the code. Please try again.',
        ),
      );
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async () => {
    if (!codeValid || busy || (useWhatsApp && !challengeId)) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (challengeId) await verifyDoctorPasswordResetCode(challengeId, otp);
      else await verifyPasswordResetCode(login, otp);
      setStep('new_password');
    } catch (err) {
      setError(errorMessage(err, 'Invalid verification code. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    if (!passwordValid || busy || (useWhatsApp && !challengeId)) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (challengeId) await resetDoctorPassword(challengeId, otp, newPassword, confirmPassword);
      else await resetPassword(login, otp, newPassword);
      setOtp('');
      setNewPassword('');
      setConfirmPassword('');
      setChallengeId(null);
      setStep('success');
    } catch (err) {
      setError(errorMessage(err, 'Could not reset your password. Please try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      aria-labelledby="forgot-password-heading"
      onSubmit={(event) => {
        event.preventDefault();
        if (step === 'identify') void handleSendCode();
        if (step === 'verify') void handleVerify();
        if (step === 'new_password') void handleReset();
      }}
    >
      <button
        type="button"
        onClick={onBack}
        disabled={busy}
        className="mb-4 inline-flex items-center gap-1 text-xs font-bold text-slate-500 transition-colors hover:text-slate-800"
      >
        <svg viewBox="0 0 24 24" fill="none" className="h-3.5 w-3.5" aria-hidden>
          <path
            d="M15 19l-7-7 7-7"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        Back to sign in
      </button>

      <h1
        id="forgot-password-heading"
        className="text-[28px] font-black leading-none text-slate-900"
      >
        {step === 'identify' && 'Forgot password'}
        {step === 'verify' && 'Verification code'}
        {step === 'new_password' && 'Create new password'}
        {step === 'success' && 'Password reset complete'}
      </h1>

      {step === 'identify' ? (
        <>
          <p className="mt-2 text-sm text-slate-600">
            {useWhatsApp
              ? 'Enter your doctor username or email. We’ll send a code to the WhatsApp number saved for your account.'
              : 'Enter your registered email address and we’ll send you a verification code.'}
          </p>
          <div className="mt-5">
            <label
              className="mb-1 block text-sm font-semibold text-slate-700"
              htmlFor="fp-identifier"
            >
              {useWhatsApp ? 'Username or email' : 'Email Address'}
            </label>
            <input
              id="fp-identifier"
              type={useWhatsApp ? 'text' : 'email'}
              value={identifier}
              onChange={(event) => setIdentifier(event.target.value)}
              placeholder={useWhatsApp ? 'Doctor username or email' : 'user@example.com'}
              autoComplete={useWhatsApp ? 'username' : 'email'}
              autoCapitalize="none"
              disabled={busy}
              className={inputClasses}
            />
          </div>
          <button
            type="submit"
            disabled={!identifierValid || busy}
            className="mt-5 inline-flex w-full items-center justify-center rounded-xl bg-brand-700 px-4 py-3 text-sm font-extrabold text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? 'Sending...' : useWhatsApp ? 'Send WhatsApp code' : 'Send Code'}
          </button>
          {role === 'doctor' ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setChannel(useWhatsApp ? 'email' : 'whatsapp');
                setError(null);
              }}
              className="mt-3 text-xs font-bold text-brand-700 hover:underline disabled:opacity-50"
            >
              {useWhatsApp ? 'Use registered email instead' : 'Use WhatsApp instead'}
            </button>
          ) : null}
        </>
      ) : null}

      {step === 'verify' ? (
        <>
          <div className="mt-5 rounded-xl border border-brand-200 bg-brand-50/60 p-4">
            {useWhatsApp ? (
              <p className="text-sm text-slate-700">
                If your account has a recovery number, check WhatsApp for a six-digit code. Contact
                your clinic if the saved number needs to be updated.
              </p>
            ) : (
              <>
                <p className="text-xs font-semibold text-slate-700">
                  We sent a verification code to
                </p>
                <p className="mt-1 text-sm font-black text-slate-900">{maskEmail(login)}</p>
              </>
            )}
          </div>
          <div className="mt-4">
            <label className="mb-1 block text-sm font-semibold text-slate-700" htmlFor="fp-otp">
              Verification Code
            </label>
            <input
              id="fp-otp"
              inputMode="numeric"
              autoComplete="one-time-code"
              disabled={busy}
              value={otp}
              onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="6-digit code"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm tracking-[0.3em] text-slate-900 outline-none focus:border-brand-500"
            />
          </div>
          <button
            type="submit"
            disabled={!codeValid || busy}
            className="mt-5 inline-flex w-full items-center justify-center rounded-xl bg-brand-700 px-4 py-3 text-sm font-extrabold text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? 'Verifying...' : 'Verify'}
          </button>
          <div className="mt-3 flex items-center gap-2">
            <p className="text-xs text-slate-500">Didn&apos;t receive the code?</p>
            <button
              type="button"
              onClick={() => void handleSendCode(true)}
              disabled={busy || remainingCooldown > 0}
              className="text-xs font-extrabold text-brand-700 disabled:cursor-not-allowed disabled:text-slate-400"
            >
              {remainingCooldown > 0
                ? `Resend Code available in ${remainingCooldown} seconds`
                : 'Resend Code'}
            </button>
          </div>
        </>
      ) : null}

      {step === 'new_password' ? (
        <>
          <p className="mt-2 text-sm text-slate-600">
            Choose a new password for{' '}
            <span className="font-bold">{useWhatsApp ? login : maskEmail(login)}</span>.
          </p>
          <div className="mt-5">
            <label className="mb-1 block text-sm font-semibold text-slate-700" htmlFor="fp-new-password">
              New Password
            </label>
            <input
              id="fp-new-password"
              type="password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              placeholder="At least 6 characters"
              autoComplete="new-password"
              maxLength={useWhatsApp ? 128 : undefined}
              disabled={busy}
              className={inputClasses}
            />
          </div>
          <div className="mt-3">
            <label className="mb-1 block text-sm font-semibold text-slate-700" htmlFor="fp-confirm-password">
              Confirm Password
            </label>
            <input
              id="fp-confirm-password"
              type="password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              placeholder="Repeat password"
              autoComplete="new-password"
              maxLength={useWhatsApp ? 128 : undefined}
              disabled={busy}
              className={inputClasses}
            />
          </div>
          {confirmPassword.length > 0 && newPassword !== confirmPassword ? (
            <p className="mt-1 text-xs font-semibold text-red-600">Passwords do not match.</p>
          ) : null}
          <button
            type="submit"
            disabled={!passwordValid || busy}
            className="mt-5 inline-flex w-full items-center justify-center rounded-xl bg-brand-700 px-4 py-3 text-sm font-extrabold text-white transition-colors hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy ? 'Resetting...' : 'Reset Password'}
          </button>
          {useWhatsApp ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setStep('verify');
                setOtp('');
                setNewPassword('');
                setConfirmPassword('');
                setError(null);
              }}
              className="mt-3 text-xs font-bold text-brand-700 hover:underline disabled:opacity-50"
            >
              Use a different code
            </button>
          ) : null}
        </>
      ) : null}

      {step === 'success' ? (
        <>
          <div className="mt-5 flex items-start gap-3 rounded-xl border-2 border-brand-200 bg-brand-50/60 p-4">
            <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-brand-700 text-white">
              <svg viewBox="0 0 24 24" fill="none" className="h-4.5 w-4.5" aria-hidden>
                <path
                  d="M5 13l4 4L19 7"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <div>
              <p className="text-sm font-extrabold text-slate-900">Password reset successfully.</p>
              <p className="mt-0.5 text-xs text-slate-600">
                You can now sign in with your new password.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onDone}
            className="mt-5 inline-flex w-full items-center justify-center rounded-xl bg-brand-700 px-4 py-3 text-sm font-extrabold text-white transition-colors hover:bg-brand-800"
          >
            Back to Login
          </button>
        </>
      ) : null}

      {error ? (
        <p role="alert" className="mt-3 text-xs font-semibold text-red-600">
          {error}
        </p>
      ) : null}
    </form>
  );
}
