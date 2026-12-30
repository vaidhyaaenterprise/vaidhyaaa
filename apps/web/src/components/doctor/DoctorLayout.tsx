'use client';

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useCallback,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/components/auth/AuthProvider';
import { VaidhyaaMark } from '@/components/brand/VaidhyaaMark';
import { ClinicSwitcher } from '@/components/layout/ClinicSwitcher';
import {
  fetchDoctors,
  fetchDoctorServices,
  fetchServices,
  type DoctorApiRow,
} from '@/lib/api/clinic-clinical';
import { getAuthSessionVersion, publishPortalSessionChange } from '@/lib/portal-session';
import { revokePortalSession } from '@/lib/api/auth';
import { getSignInPath } from '@/lib/auth-navigation';
import { formatDoctorName } from '@/lib/doctor-name';

import {
  DOCTOR_NAV_ITEMS,
  doctorSectionFromPathname,
  doctorSectionHref,
  type DoctorSection,
} from '@/lib/doctor-navigation';

type DoctorNavContextValue = {
  activeSection: DoctorSection;
  setActiveSection: (section: DoctorSection) => void;
  patientCount: number;
  setPatientCount: (count: number) => void;
};

const DoctorNavContext = createContext<DoctorNavContextValue | null>(null);

export function useDoctorNav() {
  const ctx = useContext(DoctorNavContext);
  if (!ctx) throw new Error('useDoctorNav must be used within DoctorLayout');
  return ctx;
}

export function DoctorLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { clinicRole, me, refresh } = useAuth();
  const pathname = usePathname() ?? '/doctor';
  const activeSection = doctorSectionFromPathname(pathname);
  const setActiveSection = useCallback(
    (section: DoctorSection) => {
      router.push(doctorSectionHref(section));
    },
    [router],
  );
  const [patientCount, setPatientCount] = useState(0);
  const clinicId = clinicRole?.clinic_id ?? null;
  const doctorId = clinicRole?.active && clinicRole.role === 'doctor' ? clinicRole.doctor_id : null;
  const loggingOut = useRef(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [doctorProfile, setDoctorProfile] = useState<{
    clinicId: string;
    doctorId: string;
    doctor: DoctorApiRow | null;
    serviceNames: string[];
    serviceStatus: 'ready' | 'unavailable';
  } | null>(null);

  useEffect(() => {
    if (!clinicId || !doctorId) {
      setDoctorProfile(null);
      return;
    }
    const controller = new AbortController();
    void Promise.allSettled([
      fetchDoctors(clinicId, controller.signal),
      fetchDoctorServices(clinicId, controller.signal),
      fetchServices(clinicId, controller.signal),
    ])
      .then(([doctorsResult, mappingsResult, servicesResult]) => {
        if (!controller.signal.aborted) {
          const doctors = doctorsResult.status === 'fulfilled' ? doctorsResult.value : [];
          const serviceStatus =
            mappingsResult.status === 'fulfilled' && servicesResult.status === 'fulfilled'
              ? 'ready'
              : 'unavailable';
          const activeServices = new Map(
            servicesResult.status === 'fulfilled'
              ? servicesResult.value
                  .filter((service) => service.active)
                  .map((service) => [service.id, service.service_name] as const)
              : [],
          );
          const serviceNames =
            mappingsResult.status === 'fulfilled'
              ? [
                  ...new Set(
                    mappingsResult.value
                      .filter((mapping) => mapping.active && mapping.doctor_id === doctorId)
                      .map((mapping) => activeServices.get(mapping.clinic_service_id))
                      .filter((name): name is string => Boolean(name?.trim()))
                      .map((name) => name.trim()),
                  ),
                ].sort((left, right) => left.localeCompare(right))
              : [];
          setDoctorProfile({
            clinicId,
            doctorId,
            doctor: doctors.find((doctor) => doctor.id === doctorId) ?? null,
            serviceNames,
            serviceStatus,
          });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setDoctorProfile({
            clinicId,
            doctorId,
            doctor: null,
            serviceNames: [],
            serviceStatus: 'unavailable',
          });
      });
    return () => controller.abort();
  }, [clinicId, doctorId]);

  const currentProfile =
    doctorProfile?.clinicId === clinicId && doctorProfile?.doctorId === doctorId
      ? doctorProfile
      : null;
  const doctorName = currentProfile?.doctor?.name ?? me?.user.name;
  const qualification = currentProfile?.doctor?.qualification?.trim();
  const serviceNames = currentProfile?.serviceNames ?? [];
  const serviceText = serviceNames.join(', ');
  const serviceDisplay = currentProfile
    ? currentProfile.serviceStatus === 'unavailable'
      ? 'Service details unavailable'
      : serviceText || 'Not assigned'
    : 'Loading…';
  const serviceLabel = serviceNames.length > 1 ? 'Services' : 'Service';

  async function handleLogout() {
    if (loggingOut.current) return;
    loggingOut.current = true;
    setLogoutError(null);
    const sessionVersion = getAuthSessionVersion();
    try {
      await revokePortalSession(AbortSignal.timeout(20_000));
      if (getAuthSessionVersion() !== sessionVersion) return;
      publishPortalSessionChange(null);
      await refresh();
      router.push(getSignInPath(pathname));
    } catch {
      if (getAuthSessionVersion() === sessionVersion) {
        setLogoutError('Could not sign out. Please try again.');
      }
    } finally {
      loggingOut.current = false;
    }
  }

  return (
    <DoctorNavContext.Provider
      value={{ activeSection, setActiveSection, patientCount, setPatientCount }}
    >
      <div className="grid min-h-screen w-full max-w-full lg:grid-cols-[272px_minmax(0,1fr)]">
        {/* Sidebar */}
        <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col lg:overflow-y-auto lg:bg-sidebar lg:px-[22px] lg:py-[22px] lg:text-slate-200">
          {/* Brand */}
          <div className="mb-6 flex items-center gap-3">
            <div className="grid h-[46px] w-[46px] shrink-0 place-items-center rounded-2xl bg-white">
              <VaidhyaaMark className="w-7 brightness-[1.06]" />
            </div>
            <div>
              <p className="text-xl font-extrabold text-white">Vaidhyaa</p>
              <p className="text-xs text-slate-400">Doctor Portal</p>
            </div>
          </div>

          {/* Doctor Card */}
          <div className="mb-[18px] rounded-[18px] border border-white/[0.09] bg-white/[0.06] p-[14px]">
            <div className="mb-2 flex items-center gap-[10px]">
              <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-700 to-blue-600 text-[15px] font-extrabold text-white">
                {(doctorName ?? 'Doctor')
                  .split(' ')
                  .map((n) => n[0])
                  .join('')
                  .slice(0, 2)}
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-white">{formatDoctorName(doctorName)}</p>
                <p className="text-xs text-slate-400">
                  {qualification ||
                    (currentProfile
                      ? currentProfile.doctor
                        ? 'Qualification not added'
                        : 'Doctor details unavailable'
                      : 'Loading doctor details…')}
                </p>
                <p
                  className={`mt-1 break-words text-xs font-semibold leading-4 ${serviceNames.length ? 'text-brand-300' : 'text-slate-400'}`}
                  title={serviceText || undefined}
                >
                  {serviceLabel}: {serviceDisplay}
                </p>
              </div>
            </div>
          </div>

          <div className="mb-[18px]">
            <ClinicSwitcher readOnly />
          </div>

          {/* Nav */}
          <nav className="flex flex-col gap-1.5" aria-label="Doctor navigation">
            {DOCTOR_NAV_ITEMS.map((section) => (
              <Link
                key={section.id}
                href={section.href}
                aria-current={activeSection === section.id ? 'page' : undefined}
                className="portal-nav-link flex w-full items-center justify-between rounded-[14px] px-[13px] py-[11px] text-left text-sm font-bold text-slate-300 transition-colors hover:bg-[#14213a] hover:text-white"
              >
                <span className="flex items-center gap-[9px]">
                  <span aria-hidden="true">{section.icon}</span> {section.label}
                </span>
                {section.id === 'today' ? (
                  <span className="rounded-full bg-brand-700 px-2 py-0.5 text-xs font-extrabold text-white">
                    {patientCount}
                  </span>
                ) : null}
              </Link>
            ))}
          </nav>

          <div className="mt-auto pt-6">
            <div className="mb-2 h-px bg-white/[0.08]" />
            <button
              type="button"
              onClick={handleLogout}
              className="flex w-full items-center gap-[9px] rounded-[14px] px-[13px] py-[11px] text-left text-sm font-bold text-red-400 hover:bg-white/10"
            >
              <span>⇥</span> Logout
            </button>
            {logoutError ? (
              <p role="alert" className="mt-2 text-sm text-red-400">
                {logoutError}
              </p>
            ) : null}
          </div>
        </aside>

        {/* Main content */}
        <main className="portal-main min-w-0 overflow-y-auto px-4 py-5 pb-14 sm:px-6 sm:py-7 sm:pb-16 lg:px-8">
          <div className="mb-5 lg:hidden">
            <div className="mb-3 rounded-2xl bg-sidebar p-4">
              <p className="font-bold text-white">{formatDoctorName(doctorName)}</p>
              {qualification ? <p className="text-xs text-slate-400">{qualification}</p> : null}
              <p
                className={`mb-3 mt-1 break-words text-xs font-semibold ${serviceNames.length ? 'text-brand-300' : 'text-slate-400'}`}
                title={serviceText || undefined}
              >
                {serviceLabel}: {serviceDisplay}
              </p>
              <ClinicSwitcher readOnly />
            </div>
            <nav className="flex flex-wrap gap-2" aria-label="Doctor mobile navigation">
              {DOCTOR_NAV_ITEMS.map((section) => (
                <Link
                  key={section.id}
                  href={section.href}
                  aria-current={activeSection === section.id ? 'page' : undefined}
                  className={`rounded-xl px-3 py-2 text-sm font-bold ${activeSection === section.id ? 'bg-brand-700 text-white' : 'border bg-white text-slate-700'}`}
                >
                  {section.label}
                </Link>
              ))}
              <button
                type="button"
                onClick={handleLogout}
                className="rounded-xl px-3 py-2 text-sm font-bold text-red-700"
              >
                Logout
              </button>
            </nav>
            {logoutError ? (
              <p role="alert" className="mt-2 text-sm text-red-700">
                {logoutError}
              </p>
            ) : null}
          </div>
          {children}
        </main>
      </div>
    </DoctorNavContext.Provider>
  );
}
