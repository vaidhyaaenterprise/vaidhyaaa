'use client';

import { useState } from 'react';

const inputClass =
  'mt-2 h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900 outline-none focus:border-brand-500 focus:bg-white focus:ring-2 focus:ring-brand-100';

type ChangeTemporaryPasswordFormProps = {
  username: string;
  busy: boolean;
  error: string | null;
  onBack: () => void;
  onSubmit: (password: string, confirmation: string) => Promise<void>;
};

export function ChangeTemporaryPasswordForm({
  username,
  busy,
  error,
  onBack,
  onSubmit,
}: ChangeTemporaryPasswordFormProps) {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const matches = password === confirmation;
  const canSubmit = !busy && password.length >= 6 && matches;

  return (
    <form
      aria-labelledby="temporary-password-heading"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSubmit) void onSubmit(password, confirmation);
      }}
    >
      <button
        type="button"
        onClick={onBack}
        disabled={busy}
        className="mb-4 text-xs font-bold text-slate-500 hover:text-slate-800 disabled:opacity-50"
      >
        <span aria-hidden="true">← </span>Back to sign in
      </button>
      <h1
        id="temporary-password-heading"
        className="text-[28px] font-black leading-none text-slate-900"
      >
        Set your new password
      </h1>
      <p className="mt-2 text-sm text-slate-600">
        Replace the temporary password from your clinic before opening the doctor portal.
      </p>
      <input type="hidden" name="username" autoComplete="username" value={username} />
      <div className="mt-5">
        <label htmlFor="first-login-password" className="text-sm font-semibold text-slate-700">
          New password
        </label>
        <input
          id="first-login-password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="At least 6 characters"
          minLength={6}
          maxLength={128}
          disabled={busy}
          required
          className={inputClass}
        />
      </div>
      <div className="mt-4">
        <label htmlFor="first-login-confirmation" className="text-sm font-semibold text-slate-700">
          Confirm password
        </label>
        <input
          id="first-login-confirmation"
          type="password"
          autoComplete="new-password"
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
          minLength={6}
          maxLength={128}
          disabled={busy}
          required
          className={inputClass}
        />
      </div>
      {confirmation && !matches ? (
        <p className="mt-2 text-xs font-semibold text-red-600">Passwords do not match.</p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-3 text-sm font-semibold text-red-700">
          {error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={!canSubmit}
        className="mt-5 min-h-12 w-full rounded-xl bg-brand-700 px-4 py-3 text-sm font-bold text-white hover:bg-brand-800 disabled:opacity-50"
      >
        {busy ? 'Saving...' : 'Set password and sign in'}
      </button>
    </form>
  );
}
