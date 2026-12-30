'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { useAuth } from '@/components/auth/AuthProvider';
import { ChangeTemporaryPasswordForm } from '@/components/auth/ChangeTemporaryPasswordForm';
import { ForgotPasswordFlow } from '@/components/auth/ForgotPasswordFlow';
import { RegisterClinicForm } from '@/components/auth/RegisterClinicForm';
import { VaidhyaaMark } from '@/components/brand/VaidhyaaMark';
import { LoadingState } from '@/components/ui/StateViews';
import { changeDoctorTemporaryPassword, loginWithUsernamePassword } from '@/lib/api/auth';
import { ApiRequestError } from '@/lib/api/client';
import type { PortalSession } from '@/lib/api/types';
import { getPostLoginPath } from '@/lib/auth-navigation';
import { updateBrowserSession } from '@/lib/portal-session';
import type { EffectiveRole } from '@/lib/navigation';

const ROLE_LABELS = { clinic_admin: 'Clinic Admin', doctor: 'Doctor' } as const;
type LoginRole = keyof typeof ROLE_LABELS;
const ROLE_ORDER: LoginRole[] = ['clinic_admin', 'doctor'];

const inputClass =
  'h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900 outline-none placeholder:text-slate-500 focus:border-brand-500 focus:bg-white focus:ring-2 focus:ring-brand-100';

function loginDestination(role: EffectiveRole): string {
  const next =
    typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('next');
  return getPostLoginPath(next, role);
}

export default function LoginPage() {
  const router = useRouter();
  const { status, effectiveRole, establishSession } = useAuth();
  const [mode, setMode] = useState<'signin' | 'register' | 'forgot' | 'change-password'>('signin');
  const [selectedRole, setSelectedRole] = useState<LoginRole>('clinic_admin');
  const [showPassword, setShowPassword] = useState(false);
  const [roleEmail, setRoleEmail] = useState('');
  const [rolePassword, setRolePassword] = useState('');
  const [pendingLogin, setPendingLogin] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('mode') === 'register') setMode('register');
  }, []);

  useEffect(() => {
    setRoleEmail('');
    setRolePassword('');
    setLoginError(null);
  }, [selectedRole]);

  useEffect(() => {
    if (status === 'authenticated') router.replace(loginDestination(effectiveRole));
  }, [status, effectiveRole, router]);

  function completeLogin(result: PortalSession) {
    const membership = result.clinics.find(
      (row) =>
        row.active &&
        row.role === selectedRole &&
        (!result.session_clinic || row.clinic_id === result.session_clinic.clinic_id),
    );
    if (!membership) {
      throw new ApiRequestError({
        code: 'FORBIDDEN',
        message: `This login has no active ${ROLE_LABELS[selectedRole].toLowerCase()} access.`,
      });
    }
    establishSession({
      ...result,
      session_clinic: { clinic_id: membership.clinic_id, role: membership.role },
      clinics: result.clinics.filter((row) => row.active && row.role === selectedRole),
    });
    router.replace(loginDestination(selectedRole === 'doctor' ? 'doctor' : 'admin'));
    router.refresh();
  }

  async function handleRoleSignIn() {
    if (!roleEmail.trim() || !rolePassword) {
      setLoginError('Enter your username/email and password.');
      return;
    }
    if (pendingLogin) return;
    setPendingLogin(true);
    setLoginError(null);
    try {
      await updateBrowserSession(async () => {
        completeLogin(
          await loginWithUsernamePassword(roleEmail.trim(), rolePassword, selectedRole),
        );
      });
    } catch (err) {
      if (
        selectedRole === 'doctor' &&
        err instanceof ApiRequestError &&
        err.apiError.code === 'PASSWORD_CHANGE_REQUIRED'
      ) {
        setMode('change-password');
      } else {
        setLoginError(
          err instanceof ApiRequestError
            ? err.apiError.message
            : 'Sign in failed. Check your credentials and try again.',
        );
      }
    } finally {
      setPendingLogin(false);
    }
  }

  async function handleTemporaryPasswordChange(password: string, confirmation: string) {
    if (pendingLogin) return;
    setLoginError(null);
    if (password === rolePassword) {
      setLoginError('Choose a password different from the temporary password.');
      return;
    }
    setPendingLogin(true);
    try {
      await updateBrowserSession(async () => {
        const result = await changeDoctorTemporaryPassword(
          roleEmail.trim(),
          rolePassword,
          password,
          confirmation,
        );
        completeLogin(result);
      });
      setRolePassword('');
    } catch (err) {
      setLoginError(
        err instanceof ApiRequestError
          ? err.apiError.message
          : 'Could not set your new password. Please try signing in again.',
      );
    } finally {
      setPendingLogin(false);
    }
  }

  function backToSignIn() {
    setRolePassword('');
    setLoginError(null);
    setShowPassword(false);
    setMode('signin');
  }

  if (status === 'loading' || status === 'authenticated') {
    return (
      <main className="flex min-h-dvh items-center justify-center px-6">
        <LoadingState title="Preparing sign in" description="Checking your secure session." />
      </main>
    );
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-[1140px] flex-col justify-center px-4 py-6 sm:px-8 sm:py-12">
      <Link href="/" className="mb-5 self-start text-sm font-bold text-brand-800 hover:underline">
        <span aria-hidden="true">← </span>Back to home
      </Link>

      <div className="grid overflow-hidden rounded-[22px] border border-slate-200 bg-white shadow-card md:grid-cols-[minmax(0,.85fr)_minmax(0,1.15fr)]">
        <aside className="portal-banner flex min-w-0 flex-col justify-center gap-4 p-6 text-white sm:p-9">
          <div className="flex items-center gap-2.5">
            <span className="grid place-items-center rounded-lg bg-white p-1.5">
              <VaidhyaaMark className="w-8 brightness-[1.06]" />
            </span>
            <span className="font-display text-2xl font-extrabold tracking-tight">Vaidhyaa</span>
          </div>
          <p className="font-display text-2xl font-extrabold leading-tight tracking-tight sm:text-4xl">
            {mode === 'register' ? 'Set up your clinic workspace.' : 'Your clinic workspace.'}
          </p>
          <p className="text-sm leading-relaxed text-blue-100 sm:text-base">
            {mode === 'register'
              ? 'Add your clinic details and create the administrator account for your team.'
              : 'Access appointments, patient history and the tools for your role.'}
          </p>
        </aside>

        <div className="min-w-0 p-5 sm:p-8 lg:p-10">
          {(mode === 'signin' || mode === 'register') && (
            <div className="mb-6 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setMode('signin')}
                disabled={pendingLogin}
                className={`min-h-11 rounded-[9px] px-2 text-sm font-bold ${mode === 'signin' ? 'bg-white text-brand-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
                aria-pressed={mode === 'signin'}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => setMode('register')}
                disabled={pendingLogin}
                className={`min-h-11 rounded-[9px] px-2 text-sm font-bold ${mode === 'register' ? 'bg-white text-brand-800 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
                aria-pressed={mode === 'register'}
              >
                Register clinic
              </button>
            </div>
          )}

          {mode === 'register' ? (
            <RegisterClinicForm
              onRegistered={(email) => {
                setMode('signin');
                setSelectedRole('clinic_admin');
                setRoleEmail(email);
                setRolePassword('');
              }}
            />
          ) : mode === 'forgot' ? (
            <ForgotPasswordFlow
              role={selectedRole}
              initialIdentifier={selectedRole === 'doctor' ? roleEmail : ''}
              onBack={backToSignIn}
              onDone={backToSignIn}
            />
          ) : mode === 'change-password' ? (
            <ChangeTemporaryPasswordForm
              username={roleEmail.trim()}
              busy={pendingLogin}
              error={loginError}
              onBack={backToSignIn}
              onSubmit={handleTemporaryPasswordChange}
            />
          ) : (
            <form
              aria-label="Sign in"
              onSubmit={(event) => {
                event.preventDefault();
                void handleRoleSignIn();
              }}
            >
              <h1 className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">
                Welcome back
              </h1>
              <p className="mt-2 text-sm text-slate-600">
                Choose your role and sign in to continue.
              </p>

              <fieldset className="mt-5">
                <legend className="text-sm font-semibold text-slate-700">Sign in as</legend>
                <div className="mt-2 grid grid-cols-2 gap-2.5">
                  {ROLE_ORDER.map((role) => {
                    const isActive = role === selectedRole;
                    return (
                      <button
                        key={role}
                        type="button"
                        disabled={pendingLogin}
                        onClick={() => setSelectedRole(role)}
                        aria-pressed={isActive}
                        className={`min-h-12 rounded-xl border px-2 py-2.5 text-sm font-bold ${isActive ? 'border-brand-400 bg-brand-50 text-brand-800' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}
                      >
                        {ROLE_LABELS[role]}
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <div className="mt-5">
                <label htmlFor="role-email" className="block text-sm font-semibold text-slate-700">
                  Username or email
                </label>
                <input
                  id="role-email"
                  name="username"
                  value={roleEmail}
                  onChange={(event) => setRoleEmail(event.target.value)}
                  placeholder="Email Address"
                  autoComplete="username"
                  disabled={pendingLogin}
                  className={`${inputClass} mt-2`}
                />
              </div>

              <div className="mt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="role-password" className="text-sm font-semibold text-slate-700">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setRolePassword('');
                      setMode('forgot');
                    }}
                    disabled={pendingLogin}
                    className="text-xs font-bold text-brand-800 hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative mt-2">
                  <input
                    id="role-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    value={rolePassword}
                    onChange={(event) => setRolePassword(event.target.value)}
                    placeholder="Password"
                    autoComplete="current-password"
                    disabled={pendingLogin}
                    className={`${inputClass} pr-[4.5rem]`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((previous) => !previous)}
                    className="absolute inset-y-0 right-0 px-3 text-xs font-bold text-brand-800"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>

              {loginError && (
                <p
                  className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm font-semibold text-red-700"
                  role="alert"
                >
                  {loginError}
                </p>
              )}

              <button
                type="submit"
                disabled={pendingLogin || !roleEmail.trim() || !rolePassword}
                className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand-700 px-4 py-3 text-sm font-bold text-white hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {pendingLogin ? 'Signing in...' : 'Sign In'} <span aria-hidden="true">→</span>
              </button>

              <p className="mt-5 text-center text-xs text-slate-600">
                Need help?{' '}
                <a
                  className="font-bold text-brand-800 hover:underline"
                  href="mailto:vaidhyaaenterprises@gmail.com"
                >
                  Contact support
                </a>
              </p>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
