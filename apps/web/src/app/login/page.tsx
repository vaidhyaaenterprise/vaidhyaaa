'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';

import { useAuth } from '@/components/auth/AuthProvider';
import { ForgotPasswordFlow } from '@/components/auth/ForgotPasswordFlow';
import { RegisterClinicForm } from '@/components/auth/RegisterClinicForm';
import { LoadingState } from '@/components/ui/StateViews';
import { loginWithUsernamePassword } from '@/lib/api/auth';
import { ApiRequestError } from '@/lib/api/client';
import { getPostLoginPath } from '@/lib/auth-navigation';
import { writeAuthSession } from '@/lib/dev-auth/storage';
import type { EffectiveRole } from '@/lib/navigation';

type LoginRole = 'clinic_admin' | 'doctor';
type IconProps = { className?: string };

const ROLE_ORDER: LoginRole[] = ['clinic_admin', 'doctor'];
const ROLE_LABELS: Record<LoginRole, string> = {
  clinic_admin: 'Clinic Admin',
  doctor: 'Doctor',
};

function loginDestination(role: EffectiveRole): string {
  const next =
    typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('next');
  return getPostLoginPath(next, role);
}

function Svg({ className, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ?? ''}
      aria-hidden
    >
      {children}
    </svg>
  );
}

function ClinicIcon({ className = '' }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M4 21V8.5L12 4l8 4.5V21" />
      <path d="M3 21h18M12 9v5M9.5 11.5h5M7 15h2M15 15h2M10 21v-3h4v3" />
    </Svg>
  );
}

function DoctorIcon({ className = '' }: IconProps) {
  return (
    <Svg className={className}>
      <circle cx="12" cy="6.5" r="3.4" />
      <path d="M5.5 21c0-3.6 2.9-5.5 6.5-5.5s6.5 1.9 6.5 5.5" />
      <path d="M9.4 14.6v1.6a2.6 2.6 0 0 0 5.2 0v-1.6M14.6 16.2c0 2.2 1.4 3.4 2.8 3.9" />
      <circle cx="18.6" cy="20" r="1.6" />
    </Svg>
  );
}

function MailIcon({ className = '' }: IconProps) {
  return (
    <Svg className={className}>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3 7 9 6 9-6" />
    </Svg>
  );
}

function LockIcon({ className = '' }: IconProps) {
  return (
    <Svg className={className}>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7.5a4 4 0 0 1 8 0V11" />
    </Svg>
  );
}

function EyeIcon({ className = '' }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </Svg>
  );
}

function EyeOffIcon({ className = '' }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24M10.6 5.1A9.8 9.8 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-2.2 2.9M6.1 6.1C3.9 7.7 2.5 10 2 12c.6 1.6 2.3 4.3 5.5 5.9A9.9 9.9 0 0 0 12 19c1 0 2-.2 2.9-.5M3 3l18 18" />
    </Svg>
  );
}

function ArrowRightIcon({ className = '' }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M5 12h14M13 6l6 6-6 6" strokeWidth="2.2" />
    </Svg>
  );
}

function PhoneIcon({ className = '' }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M5.4 3.8 8 3l2.2 5.1-1.8 1.5a15.8 15.8 0 0 0 6 6l1.5-1.8L21 16l-.8 2.6a3 3 0 0 1-3.1 2.1C9.6 20 4 14.4 3.3 6.9a3 3 0 0 1 2.1-3.1Z" />
    </Svg>
  );
}

function CalendarIcon({ className = '' }: IconProps) {
  return (
    <Svg className={className}>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4M8 15l2 2 5-5" />
    </Svg>
  );
}

function ChartIcon({ className = '' }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M3 21h18M6 17v-4M11 17V9M16 17v-6M5 8l5-3.5 4 3 5-4" />
    </Svg>
  );
}

function ShieldIcon({ className = '' }: IconProps) {
  return (
    <Svg className={className}>
      <path d="m12 3 7 3v6c0 4.6-3 7.6-7 9-4-1.4-7-4.4-7-9V6z" />
      <path d="m9 12 2 2 4-4" />
    </Svg>
  );
}

function UsersIcon({ className = '' }: IconProps) {
  return (
    <Svg className={className}>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M3 21c0-3.5 2.7-6 6-6s6 2.5 6 6M16 5a3.5 3.5 0 0 1 0 6.8M21 21c0-2.8-1.7-5-4.2-5.8" />
    </Svg>
  );
}

function ActivityIcon({ className = '' }: IconProps) {
  return (
    <Svg className={className}>
      <path d="M3 12h4l2-7 4 14 2-7h6" />
    </Svg>
  );
}

function CheckIcon({ className = '' }: IconProps) {
  return (
    <Svg className={className}>
      <path d="m5 12 4 4L19 6" strokeWidth="2.4" />
    </Svg>
  );
}

function BrandMark({ className = '' }: IconProps) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden>
      <path
        d="M8 9c5 0 9 2.8 11.5 8.3L24 27l4.5-9.7C31 11.8 35 9 40 9c-.7 12.8-6 22.7-16 30C14 31.7 8.7 21.8 8 9Z"
        fill="currentColor"
      />
      <circle cx="24" cy="12" r="4" fill="white" />
      <path d="M24 19v14M20.5 24h7" stroke="white" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

function VaidhyaaBrand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <span
        className={`${compact ? 'h-10 w-10 rounded-xl' : 'h-11 w-11 rounded-[14px]'} flex shrink-0 items-center justify-center bg-[linear-gradient(145deg,#24c8a7,#087d77)] text-white shadow-[0_10px_30px_rgba(13,148,136,0.24)]`}
      >
        <BrandMark className={compact ? 'h-7 w-7' : 'h-8 w-8'} />
      </span>
      <span>
        <span className="block text-[19px] font-extrabold leading-none tracking-[-0.03em] text-white">
          Vaidhyaa
        </span>
        <span className="mt-1 block text-[9px] font-bold uppercase tracking-[0.22em] text-slate-400">
          AI clinic operations
        </span>
      </span>
    </div>
  );
}

const PLATFORM_CAPABILITIES = [
  {
    icon: PhoneIcon,
    eyebrow: 'Voice operations',
    title: 'Every patient call becomes an actionable workflow',
    body: 'The AI receptionist answers routine questions, captures intent, checks availability and records a structured post-call summary.',
    metric: '24/7',
    metricLabel: 'patient access',
  },
  {
    icon: CalendarIcon,
    eyebrow: 'Appointment control',
    title: 'Booking, requests and follow-ups in one command centre',
    body: 'Teams manage confirmations, reschedules, cancellations, missed actions and WhatsApp updates without losing clinical context.',
    metric: '1 view',
    metricLabel: 'for every action',
  },
  {
    icon: ActivityIcon,
    eyebrow: 'Doctor workspace',
    title: 'A focused clinical queue built around the day',
    body: 'Doctors see their patients, history and consultation workflow while clinic administrators retain operational control.',
    metric: 'Live',
    metricLabel: 'queue visibility',
  },
  {
    icon: ChartIcon,
    eyebrow: 'Clinic intelligence',
    title: 'Decisions backed by real operational data',
    body: 'Track confirmed and visited trends, patient mix and activity across the clinic or drill into an individual doctor.',
    metric: '6 mo',
    metricLabel: 'trend context',
  },
] as const;

const WORKFLOW_STEPS = [
  {
    number: '01',
    title: 'Patient calls the clinic',
    body: 'Vaidhyaa understands the request and checks the clinic’s live setup.',
  },
  {
    number: '02',
    title: 'The right action is prepared',
    body: 'Appointment, callback or staff approval is routed with a complete summary.',
  },
  {
    number: '03',
    title: 'Your team stays in control',
    body: 'Admins and doctors act from role-specific workspaces with a clear audit trail.',
  },
] as const;

function OperationsPreview() {
  return (
    <div className="enterprise-float relative mx-auto mt-10 w-full max-w-[760px] lg:mx-0 lg:mt-12">
      <div className="absolute -inset-5 rounded-[36px] bg-[linear-gradient(120deg,rgba(45,212,191,0.18),rgba(59,130,246,0.09),transparent_70%)] blur-2xl" />
      <div className="relative overflow-hidden rounded-[26px] border border-white/10 bg-[#0d1d34]/90 p-3 shadow-[0_34px_90px_rgba(0,0,0,0.35)] backdrop-blur-xl sm:p-4">
        <div className="flex items-center justify-between border-b border-white/10 px-2 pb-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-400/10 text-emerald-300">
              <ActivityIcon className="h-4 w-4" />
            </span>
            <div>
              <p className="text-xs font-bold text-white">Clinic command centre</p>
              <p className="text-[10px] text-slate-400">Today · live operations</p>
            </div>
          </div>
          <span className="flex items-center gap-2 rounded-full border border-emerald-300/20 bg-emerald-400/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-emerald-300">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-300" /> Live
          </span>
        </div>

        <div className="grid gap-3 pt-3 sm:grid-cols-[1.15fr_.85fr]">
          <div className="rounded-2xl border border-white/10 bg-white/[0.055] p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
                  Call intelligence
                </p>
                <p className="mt-1 text-sm font-bold text-white">Patient request understood</p>
              </div>
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-400/10 text-cyan-300">
                <PhoneIcon className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-4 space-y-2.5">
              <div className="flex items-center justify-between rounded-xl bg-[#091527] px-3 py-2.5">
                <span className="text-xs text-slate-400">Intent</span>
                <span className="text-xs font-semibold text-white">Book appointment</span>
              </div>
              <div className="flex items-center justify-between rounded-xl bg-[#091527] px-3 py-2.5">
                <span className="text-xs text-slate-400">Service</span>
                <span className="text-xs font-semibold text-white">General consultation</span>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-emerald-300/20 bg-emerald-400/[0.07] px-3 py-2.5">
                <span className="text-xs text-emerald-200">Next action</span>
                <span className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                  <CheckIcon className="h-3.5 w-3.5" /> Confirm slot
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-1">
            <div className="rounded-2xl border border-white/10 bg-white/[0.055] p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
                Confirmed today
              </p>
              <div className="mt-2 flex items-end justify-between">
                <p className="text-3xl font-extrabold tracking-[-0.04em] text-white">18</p>
                <span className="rounded-full bg-emerald-400/10 px-2 py-1 text-[10px] font-bold text-emerald-300">
                  +12%
                </span>
              </div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/[0.055] p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
                Needs attention
              </p>
              <div className="mt-2 flex items-end justify-between">
                <p className="text-3xl font-extrabold tracking-[-0.04em] text-white">03</p>
                <span className="text-[10px] font-semibold text-amber-300">Review queue</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  const router = useRouter();
  const { status, effectiveRole, establishSession } = useAuth();
  const [mode, setMode] = useState<'signin' | 'register' | 'forgot'>('signin');
  const [selectedRole, setSelectedRole] = useState<LoginRole>('clinic_admin');
  const [showPassword, setShowPassword] = useState(false);
  const [roleEmail, setRoleEmail] = useState('');
  const [rolePassword, setRolePassword] = useState('');
  const [pendingLogin, setPendingLogin] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  useEffect(() => {
    setRoleEmail('');
    setRolePassword('');
    setLoginError(null);
  }, [selectedRole]);

  useEffect(() => {
    if (status === 'authenticated') router.replace(loginDestination(effectiveRole));
  }, [status, effectiveRole, router]);

  async function completeLogin(identifier: string, password: string) {
    const result = await loginWithUsernamePassword(identifier, password, selectedRole);
    const membership = result.clinics.find((row) => row.active && row.role === selectedRole);
    if (!membership) {
      throw new ApiRequestError({
        code: 'FORBIDDEN',
        message: `This login has no active ${ROLE_LABELS[selectedRole].toLowerCase()} access.`,
      });
    }
    writeAuthSession(result.access_token, {
      userId: result.user.id,
      role: membership.role,
      clinicId: membership.clinic_id,
      ...(membership.doctor_id ? { doctorId: membership.doctor_id } : {}),
    });
    establishSession({
      user: result.user,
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
      await completeLogin(roleEmail.trim(), rolePassword);
    } catch (err) {
      setLoginError(
        err instanceof ApiRequestError
          ? err.apiError.message
          : 'Sign in failed. Check your credentials and try again.',
      );
    } finally {
      setPendingLogin(false);
    }
  }

  if (status === 'loading' || status === 'authenticated') {
    return (
      <main className="flex min-h-screen min-h-dvh items-center justify-center bg-[#07111f] px-6">
        <LoadingState title="Preparing sign in" description="Checking your secure session." />
      </main>
    );
  }

  const inputClass =
    'h-12 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-11 text-[15px] font-medium text-slate-950 placeholder:text-slate-400 outline-none transition duration-200 focus:border-teal-500 focus:bg-white focus:ring-4 focus:ring-teal-500/10 sm:h-[52px]';

  return (
    <main className="min-h-screen min-h-dvh overflow-x-clip bg-[#07111f] text-white">
      <div className="enterprise-grid relative overflow-hidden">
        <div className="pointer-events-none absolute inset-0" aria-hidden>
          <div className="enterprise-orb absolute -left-40 -top-52 h-[520px] w-[520px] rounded-full bg-teal-400/15 blur-[110px]" />
          <div className="enterprise-orb enterprise-orb-delayed absolute right-[-180px] top-24 h-[520px] w-[520px] rounded-full bg-blue-500/15 blur-[120px]" />
        </div>

        <header className="relative z-20 mx-auto flex w-full max-w-[1480px] items-center justify-between px-5 py-5 sm:px-8 lg:px-12">
          <a href="#top" aria-label="Vaidhyaa home">
            <VaidhyaaBrand />
          </a>
          <nav className="hidden items-center gap-8 text-sm font-semibold text-slate-300 lg:flex" aria-label="Primary navigation">
            <a className="transition hover:text-white" href="#platform">Platform</a>
            <a className="transition hover:text-white" href="#workflow">How it works</a>
            <a className="transition hover:text-white" href="#security">Security</a>
          </nav>
          <div className="flex items-center gap-2.5 sm:gap-3">
            <a
              href="#access"
              onClick={() => setMode('signin')}
              className="hidden rounded-xl px-4 py-2.5 text-sm font-bold text-slate-200 transition hover:bg-white/5 hover:text-white sm:inline-flex"
            >
              Sign in
            </a>
            <a
              href="#access"
              onClick={() => setMode('register')}
              className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white px-4 py-2.5 text-sm font-extrabold text-slate-950 shadow-[0_10px_30px_rgba(0,0,0,0.16)] transition hover:-translate-y-0.5 hover:bg-teal-50 sm:px-5"
            >
              Register clinic <ArrowRightIcon className="hidden h-4 w-4 sm:block" />
            </a>
          </div>
        </header>

        <section
          id="top"
          className="relative z-10 mx-auto grid w-full max-w-[1480px] gap-12 px-5 pb-16 pt-8 sm:px-8 sm:pb-20 sm:pt-14 lg:grid-cols-[minmax(0,1.14fr)_minmax(410px,.86fr)] lg:items-start lg:gap-12 lg:px-12 lg:pb-24 lg:pt-16 xl:gap-20"
        >
          <div className="min-w-0 lg:pt-5">
            <div className="inline-flex items-center gap-2.5 rounded-full border border-teal-300/20 bg-teal-300/[0.08] px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.18em] text-teal-200 sm:text-xs">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-teal-300 opacity-60" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-teal-300" />
              </span>
              AI voice operations for modern clinics
            </div>

            <h1 className="mt-7 max-w-[820px] text-[clamp(2.8rem,7.5vw,5.8rem)] font-extrabold leading-[0.97] tracking-[-0.055em] text-white">
              Every patient call.
              <span className="mt-1 block bg-[linear-gradient(90deg,#5eead4_0%,#7dd3fc_55%,#a7f3d0_100%)] bg-clip-text text-transparent">
                One intelligent front desk.
              </span>
            </h1>
            <p className="mt-7 max-w-[720px] text-base leading-7 text-slate-300 sm:text-lg sm:leading-8 lg:text-xl">
              Vaidhyaa unifies your AI receptionist, appointments, call outcomes, doctor workflows
              and clinic analytics—so every request reaches the right person with the right context.
            </p>

            <div className="mt-8 flex flex-wrap gap-x-6 gap-y-3">
              {['24/7 patient access', 'Role-based workspaces', 'WhatsApp-ready workflows'].map((item) => (
                <span key={item} className="flex items-center gap-2 text-sm font-semibold text-slate-200">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-teal-400/15 text-teal-300">
                    <CheckIcon className="h-3 w-3" />
                  </span>
                  {item}
                </span>
              ))}
            </div>

            <OperationsPreview />
          </div>

          <aside id="access" className="scroll-mt-6 lg:sticky lg:top-6">
            <div className="relative">
              <div className="pointer-events-none absolute -inset-px rounded-[30px] bg-[linear-gradient(145deg,rgba(94,234,212,.55),rgba(255,255,255,.08),rgba(96,165,250,.35))]" />
              <div className="relative rounded-[29px] bg-white p-5 text-slate-950 shadow-[0_34px_100px_rgba(0,0,0,0.38)] sm:p-7 lg:p-8">
                <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-5">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[linear-gradient(145deg,#24c8a7,#087d77)] text-white lg:hidden">
                      <BrandMark className="h-7 w-7" />
                    </span>
                    <div>
                      <p className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-teal-700">
                        Secure workspace access
                      </p>
                      <p className="mt-1 text-sm font-semibold text-slate-500">For clinic teams and doctors</p>
                    </div>
                  </div>
                  <span className="hidden items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-[10px] font-extrabold uppercase tracking-[0.12em] text-emerald-700 sm:flex">
                    <ShieldIcon className="h-3.5 w-3.5" /> Protected
                  </span>
                </div>

                {mode !== 'forgot' ? (
                  <div className="mt-5 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
                    <button
                      type="button"
                      onClick={() => setMode('signin')}
                      className={`h-11 rounded-[10px] text-sm font-extrabold transition ${mode === 'signin' ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-500 hover:text-slate-900'}`}
                      aria-pressed={mode === 'signin'}
                    >
                      Sign in
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode('register')}
                      className={`h-11 rounded-[10px] text-sm font-extrabold transition ${mode === 'register' ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-500 hover:text-slate-900'}`}
                      aria-pressed={mode === 'register'}
                    >
                      Register clinic
                    </button>
                  </div>
                ) : null}

                {mode === 'register' ? (
                  <div className="mt-6">
                    <RegisterClinicForm
                      onRegistered={(email) => {
                        setMode('signin');
                        setSelectedRole('clinic_admin');
                        setRoleEmail(email);
                        setRolePassword('');
                      }}
                    />
                  </div>
                ) : mode === 'forgot' ? (
                  <div className="mt-6">
                    <ForgotPasswordFlow onBack={() => setMode('signin')} onDone={() => setMode('signin')} />
                  </div>
                ) : (
                  <form
                    aria-label="Sign in"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void handleRoleSignIn();
                    }}
                  >
                    <div className="mt-7">
                      <h2 className="text-[28px] font-extrabold leading-tight tracking-[-0.035em] text-slate-950 sm:text-[32px]">
                        Access your workspace
                      </h2>
                      <p className="mt-2 text-sm leading-6 text-slate-500">
                        Choose your role to open the right Vaidhyaa experience.
                      </p>
                    </div>

                    <fieldset className="mt-5">
                      <legend className="text-xs font-extrabold uppercase tracking-[0.14em] text-slate-500">Sign in as</legend>
                      <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                        {ROLE_ORDER.map((role) => {
                          const isActive = role === selectedRole;
                          const Icon = role === 'clinic_admin' ? ClinicIcon : DoctorIcon;
                          return (
                            <button
                              key={role}
                              type="button"
                              disabled={pendingLogin}
                              onClick={() => setSelectedRole(role)}
                              aria-label={ROLE_LABELS[role]}
                              aria-pressed={isActive}
                              className={`flex h-[68px] items-center gap-3 rounded-xl border px-3.5 text-left transition duration-200 sm:px-4 ${isActive ? 'border-teal-500 bg-teal-50 text-teal-800 shadow-[0_0_0_3px_rgba(20,184,166,0.09)]' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'}`}
                            >
                              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${isActive ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-600'}`}>
                                <Icon className="h-5 w-5" />
                              </span>
                              <span className="text-sm font-extrabold">{ROLE_LABELS[role]}</span>
                            </button>
                          );
                        })}
                      </div>
                    </fieldset>

                    <div className="mt-5">
                      <label htmlFor="role-email" className="text-xs font-extrabold uppercase tracking-[0.12em] text-slate-500">Username or email</label>
                      <div className="relative mt-2">
                        <MailIcon className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-400" />
                        <input
                          id="role-email"
                          name="username"
                          value={roleEmail}
                          onChange={(event) => setRoleEmail(event.target.value)}
                          placeholder="Email Address"
                          autoComplete="username"
                          className={`${inputClass} pr-4`}
                        />
                      </div>
                    </div>

                    <div className="mt-4">
                      <div className="flex items-center justify-between gap-4">
                        <label htmlFor="role-password" className="text-xs font-extrabold uppercase tracking-[0.12em] text-slate-500">Password</label>
                        <button type="button" onClick={() => setMode('forgot')} className="text-xs font-extrabold text-teal-700 transition hover:text-teal-900">
                          Forgot password?
                        </button>
                      </div>
                      <div className="relative mt-2">
                        <LockIcon className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-400" />
                        <input
                          id="role-password"
                          name="password"
                          type={showPassword ? 'text' : 'password'}
                          value={rolePassword}
                          onChange={(event) => setRolePassword(event.target.value)}
                          placeholder="Password"
                          autoComplete="current-password"
                          className={`${inputClass} pr-12`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((previous) => !previous)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-teal-700"
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                        >
                          {showPassword ? <EyeOffIcon className="h-5 w-5" /> : <EyeIcon className="h-5 w-5" />}
                        </button>
                      </div>
                    </div>

                    {loginError ? (
                      <p className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm font-semibold text-red-700" role="alert">
                        {loginError}
                      </p>
                    ) : null}

                    <button
                      type="submit"
                      disabled={pendingLogin || !roleEmail.trim() || !rolePassword}
                      className="mt-5 flex h-[54px] w-full items-center justify-center gap-2 rounded-xl bg-[linear-gradient(100deg,#0f766e,#0d9488)] text-base font-extrabold text-white shadow-[0_14px_34px_rgba(13,148,136,0.24)] transition duration-200 hover:-translate-y-0.5 hover:brightness-105 disabled:cursor-not-allowed disabled:translate-y-0 disabled:opacity-50"
                    >
                      {pendingLogin ? 'Signing in...' : 'Sign In'}
                      <ArrowRightIcon className="h-[18px] w-[18px]" />
                    </button>

                    <div className="mt-5 flex items-center justify-center gap-2 border-t border-slate-100 pt-5 text-center text-xs text-slate-500">
                      <ShieldIcon className="h-4 w-4 text-teal-600" /> Secure role-based access for your clinic
                    </div>
                    <p className="mt-2 text-center text-xs text-slate-400">
                      Need help?{' '}
                      <a className="font-bold text-slate-600 hover:text-teal-700" href="mailto:vaidhyaaenterprises@gmail.com">Contact support</a>
                    </p>
                  </form>
                )}
              </div>
            </div>
          </aside>
        </section>
      </div>

      <section className="border-y border-slate-200 bg-white text-slate-950">
        <div className="mx-auto grid max-w-[1480px] grid-cols-2 divide-x divide-slate-200 px-5 sm:px-8 lg:grid-cols-4 lg:px-12">
          {[
            ['24/7', 'AI call coverage'],
            ['1 view', 'Clinic operations'],
            ['Real time', 'Appointment visibility'],
            ['Secure', 'Role-based access'],
          ].map(([value, label], index) => (
            <div key={label} className={`px-4 py-6 text-center sm:px-6 sm:py-7 ${index > 1 ? 'border-t border-slate-200 lg:border-t-0' : ''}`}>
              <p className="text-xl font-extrabold tracking-[-0.03em] text-slate-950 sm:text-2xl">{value}</p>
              <p className="mt-1 text-xs font-semibold text-slate-500 sm:text-sm">{label}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="platform" className="scroll-mt-8 bg-[#f4f7fb] px-5 py-20 text-slate-950 sm:px-8 sm:py-24 lg:px-12 lg:py-28">
        <div className="mx-auto max-w-[1380px]">
          <div className="max-w-[760px]">
            <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-teal-700">One connected platform</p>
            <h2 className="mt-4 text-[clamp(2.2rem,5vw,4rem)] font-extrabold leading-[1.02] tracking-[-0.05em] text-slate-950">Built for the complete clinic journey.</h2>
            <p className="mt-5 text-base leading-7 text-slate-600 sm:text-lg">
              From the first phone call to the completed visit, Vaidhyaa keeps conversations,
              decisions and patient actions connected.
            </p>
          </div>

          <div className="mt-12 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {PLATFORM_CAPABILITIES.map((capability) => {
              const Icon = capability.icon;
              return (
                <article key={capability.title} className="group flex min-h-[360px] flex-col rounded-[24px] border border-slate-200 bg-white p-6 shadow-[0_18px_55px_rgba(15,23,42,0.05)] transition duration-300 hover:-translate-y-1 hover:border-teal-300 hover:shadow-[0_24px_70px_rgba(15,118,110,0.10)] sm:p-7">
                  <div className="flex items-center justify-between">
                    <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-950 text-teal-300 transition group-hover:bg-teal-700 group-hover:text-white"><Icon className="h-6 w-6" /></span>
                    <span className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-slate-400">{capability.eyebrow}</span>
                  </div>
                  <h3 className="mt-7 text-xl font-extrabold leading-tight tracking-[-0.025em] text-slate-950">{capability.title}</h3>
                  <p className="mt-4 text-sm leading-6 text-slate-600">{capability.body}</p>
                  <div className="mt-auto border-t border-slate-100 pt-6">
                    <p className="text-2xl font-extrabold tracking-[-0.04em] text-teal-700">{capability.metric}</p>
                    <p className="mt-1 text-xs font-bold uppercase tracking-[0.12em] text-slate-400">{capability.metricLabel}</p>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      <section id="workflow" className="scroll-mt-8 bg-white px-5 py-20 text-slate-950 sm:px-8 sm:py-24 lg:px-12 lg:py-28">
        <div className="mx-auto grid max-w-[1380px] gap-12 lg:grid-cols-[.8fr_1.2fr] lg:gap-20">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-teal-700">Designed around action</p>
            <h2 className="mt-4 text-[clamp(2.2rem,4.5vw,3.8rem)] font-extrabold leading-[1.02] tracking-[-0.05em]">No more disconnected calls, notes and follow-ups.</h2>
            <p className="mt-5 text-base leading-7 text-slate-600 sm:text-lg">
              Vaidhyaa turns every conversation into a traceable next step, while your team remains
              in control of approval and patient care.
            </p>
          </div>
          <ol className="grid gap-4">
            {WORKFLOW_STEPS.map((step) => (
              <li key={step.number} className="grid grid-cols-[auto_1fr] gap-5 rounded-[22px] border border-slate-200 bg-slate-50 p-5 sm:gap-7 sm:p-7">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-950 text-sm font-extrabold text-teal-300">{step.number}</span>
                <div>
                  <h3 className="text-lg font-extrabold tracking-[-0.02em] sm:text-xl">{step.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-slate-600 sm:text-base">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="security" className="scroll-mt-8 bg-[#09172a] px-5 py-16 sm:px-8 sm:py-20 lg:px-12">
        <div className="mx-auto grid max-w-[1380px] gap-10 rounded-[28px] border border-white/10 bg-[linear-gradient(125deg,rgba(20,184,166,.11),rgba(255,255,255,.025)_45%,rgba(59,130,246,.08))] p-6 sm:p-9 lg:grid-cols-[1fr_auto] lg:items-center lg:p-12">
          <div className="max-w-[820px]">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-300/10 text-teal-300"><ShieldIcon className="h-6 w-6" /></span>
            <h2 className="mt-6 text-3xl font-extrabold tracking-[-0.04em] text-white sm:text-4xl">Enterprise control without enterprise complexity.</h2>
            <p className="mt-4 max-w-[760px] text-base leading-7 text-slate-300">
              Separate administrator and doctor access, auditable activity, controlled notifications
              and clinic-scoped data keep every team member in the right workspace.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-1">
            <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm font-bold text-slate-100"><UsersIcon className="h-5 w-5 text-teal-300" /> Role-based access</div>
            <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm font-bold text-slate-100"><ActivityIcon className="h-5 w-5 text-teal-300" /> Activity visibility</div>
            <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm font-bold text-slate-100"><ShieldIcon className="h-5 w-5 text-teal-300" /> Clinic-scoped control</div>
          </div>
        </div>
      </section>

      <footer className="border-t border-white/10 bg-[#07111f] px-5 py-8 sm:px-8 lg:px-12">
        <div className="mx-auto flex max-w-[1380px] flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <VaidhyaaBrand compact />
          <div className="flex flex-col gap-2 text-xs text-slate-400 sm:items-end">
            <p>AI-powered clinic operations for administrators, doctors and care teams.</p>
            <a className="font-semibold text-slate-300 hover:text-teal-300" href="mailto:vaidhyaaenterprises@gmail.com">vaidhyaaenterprises@gmail.com</a>
          </div>
        </div>
      </footer>
    </main>
  );
}
