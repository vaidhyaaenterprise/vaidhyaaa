'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAuth } from '@/components/auth/AuthProvider';
import { ClinicGettingStarted } from '@/components/clinic/ClinicGettingStarted';
import { PageHeader } from '@/components/layout/PageHeader';
import { DoctorManagement } from '@/components/pages/clinic-setup/DoctorManagement';
import { ClinicHours } from '@/components/pages/clinic-setup/ClinicHours';
import { HolidaySetup } from '@/components/pages/clinic-setup/HolidaySetup';
import { DoctorSchedule } from '@/components/pages/clinic-setup/DoctorSchedule';
import { BookingRules } from '@/components/pages/clinic-setup/BookingRules';
import { ClinicSetupSnapshotContext } from '@/components/pages/clinic-setup/ClinicSetupSnapshotContext';
import { UserManagement } from '@/components/pages/clinic-setup/UserManagement';
import { LoadingState } from '@/components/ui/StateViews';
import { useActiveClinicId } from '@/hooks/useActiveClinicId';
import { useClinicSetupStatus } from '@/hooks/useClinicSetupStatus';
import type { ClinicSetupStepId } from '@/lib/clinic-setup-status';

const STEPS: Record<ClinicSetupStepId, { title: string; instruction: string }> = {
  doctors: {
    title: 'Add your doctors and services',
    instruction:
      'Choose Edit, then Add doctor. Enter each doctor’s name, qualification, service and consultation fee, then save.',
  },
  hours: {
    title: 'Set clinic working hours',
    instruction: 'Choose Edit and add the days and times your clinic is open, then save.',
  },
  schedules: {
    title: 'Set doctor working hours',
    instruction:
      'Choose a doctor, then Edit to add working hours within your clinic hours. Save when you are finished.',
  },
  booking: {
    title: 'Review and save booking rules',
    instruction:
      'Choose a doctor and select Edit. Review the slot duration and capacity, then select Save.',
  },
};
const STEP_IDS = Object.keys(STEPS) as ClinicSetupStepId[];

function requestedSection(): ClinicSetupStepId | null {
  const values = new URLSearchParams(window.location.search).getAll('section');
  return values.length === 1 && STEP_IDS.includes(values[0] as ClinicSetupStepId)
    ? (values[0] as ClinicSetupStepId)
    : null;
}

function addDoctorRequested(step: ClinicSetupStepId | null): boolean {
  const values = new URLSearchParams(window.location.search).getAll('action');
  return step === 'doctors' && values.length === 1 && values[0] === 'add-doctor';
}

function clearRequestedAction() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has('action')) return;
  url.searchParams.delete('action');
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
}

function StepEditor({
  step,
  addDoctorRequest,
}: {
  step: ClinicSetupStepId;
  addDoctorRequest: number;
}) {
  if (step === 'doctors') return <DoctorManagement addDoctorRequest={addDoctorRequest} />;
  if (step === 'hours') return <ClinicHours />;
  if (step === 'schedules') return <DoctorSchedule />;
  return <BookingRules />;
}

export function ClinicSetupPageContent() {
  const { effectiveRole } = useAuth();
  const isAdmin = effectiveRole === 'admin';
  const clinicId = useActiveClinicId();
  const setup = useClinicSetupStatus(isAdmin);
  const setupSnapshot = useRef(setup.snapshot);
  const readSetupSnapshot = useCallback(() => setupSnapshot.current, []);
  useLayoutEffect(() => {
    setupSnapshot.current = setup.snapshot;
  }, [setup.snapshot]);
  const [selection, setSelection] = useState<{
    clinicId: string | null;
    step: ClinicSetupStepId;
  } | null>(null);
  const [optionalSettings, setOptionalSettings] = useState(false);
  const [addDoctorRequest, setAddDoctorRequest] = useState(0);
  const focusStepRef = useRef(false);
  const addDoctorIntentClinicRef = useRef<string | null>(null);
  const data = setup.data;
  const guided = isAdmin && Boolean(data && !data.guidanceComplete);
  const activeStep =
    selection?.clinicId === clinicId
      ? selection.step
      : (data?.steps.find((step) => !step.complete)?.id ?? 'doctors');
  const doctorsReady = data?.steps.find((step) => step.id === 'doctors')?.complete;
  const hoursReady = data?.steps.find((step) => step.id === 'hours')?.complete;
  const prerequisite: ClinicSetupStepId | null =
    (activeStep === 'schedules' || activeStep === 'booking') && !doctorsReady
      ? 'doctors'
      : activeStep === 'schedules' && !hoursReady
        ? 'hours'
        : null;

  useEffect(() => {
    setOptionalSettings(false);
    const step = requestedSection();
    const shouldAddDoctor = addDoctorRequested(step);
    setSelection(step ? { clinicId, step } : null);
    focusStepRef.current = Boolean(step);
    if (shouldAddDoctor && clinicId) {
      addDoctorIntentClinicRef.current = clinicId;
      setAddDoctorRequest(1);
      clearRequestedAction();
    } else if (!clinicId || addDoctorIntentClinicRef.current !== clinicId) {
      addDoctorIntentClinicRef.current = null;
      setAddDoctorRequest(0);
    }
  }, [clinicId]);

  useEffect(() => {
    const onNavigation = () => {
      const step = requestedSection();
      setSelection(step ? { clinicId, step } : null);
      focusStepRef.current = Boolean(step);
      if (addDoctorRequested(step)) {
        setAddDoctorRequest((request) => request + 1);
        clearRequestedAction();
      } else {
        setAddDoctorRequest(0);
      }
    };
    window.addEventListener('popstate', onNavigation);
    return () => window.removeEventListener('popstate', onNavigation);
  }, [clinicId]);

  useEffect(() => {
    if (!focusStepRef.current || !data) return;
    const section = document.getElementById(`clinic-setup-${activeStep}`);
    if (section) {
      section.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      section.focus({ preventScroll: true });
      focusStepRef.current = false;
    }
  }, [activeStep, data, guided]);

  const selectStep = useCallback(
    (step: ClinicSetupStepId) => {
      focusStepRef.current = true;
      setAddDoctorRequest(0);
      setSelection({ clinicId, step });
      const url = new URL(window.location.href);
      url.searchParams.set('section', step);
      url.searchParams.delete('action');
      window.history.replaceState(
        window.history.state,
        '',
        `${url.pathname}${url.search}${url.hash}`,
      );
      const section = document.getElementById(`clinic-setup-${step}`);
      if (section) {
        section.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
        section.focus({ preventScroll: true });
        focusStepRef.current = false;
      }
    },
    [clinicId],
  );

  const continueStep = useCallback(
    (step: ClinicSetupStepId) => {
      selectStep(step);
      if (step === 'doctors' && !doctorsReady) {
        setAddDoctorRequest((request) => request + 1);
      }
    },
    [doctorsReady, selectStep],
  );

  const normalGrid = (
    <div className="portal-card-grid gap-4">
      <section
        id="clinic-setup-doctors"
        tabIndex={-1}
        className="grid min-w-0 scroll-mt-24 outline-none has-[.col-span-full]:col-span-full"
      >
        <DoctorManagement />
      </section>
      <section id="clinic-setup-hours" tabIndex={-1} className="grid min-w-0 scroll-mt-24 outline-none">
        <ClinicHours />
      </section>
      <HolidaySetup />
      <section
        id="clinic-setup-schedules"
        tabIndex={-1}
        className="grid min-w-0 scroll-mt-24 outline-none"
      >
        <DoctorSchedule />
      </section>
      <section
        id="clinic-setup-booking"
        tabIndex={-1}
        className="grid min-w-0 scroll-mt-24 outline-none"
      >
        <BookingRules />
      </section>
      <UserManagement />
    </div>
  );

  return (
    <ClinicSetupSnapshotContext.Provider value={readSetupSnapshot}>
      <PageHeader
        title="Clinic setup"
        description={
          effectiveRole === 'doctor'
            ? 'Manage your schedule and services when enabled by clinic policy.'
            : 'Manage your doctors, services, schedules, and team in one place.'
        }
      />

      {isAdmin && setup.status === 'error' && (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"
        >
          <p>We could not check your setup progress. You can still manage your settings below.</p>
          <button
            type="button"
            onClick={setup.refresh}
            className="rounded-xl border border-amber-300 bg-white px-3 py-2 font-bold"
          >
            Check again
          </button>
        </div>
      )}

      {isAdmin && !data && (setup.status === 'idle' || setup.status === 'loading') ? (
        <LoadingState
          title="Checking clinic setup"
          description="Loading your saved doctors and working hours."
        />
      ) : isAdmin && guided && data ? (
        <div className="space-y-5">
          <ClinicGettingStarted
            data={data}
            onSelectStep={selectStep}
            onContinueStep={continueStep}
            activeStepId={activeStep}
          />
          <section
            id={`clinic-setup-${activeStep}`}
            tabIndex={-1}
            className="scroll-mt-24 outline-none"
            aria-label={STEPS[activeStep].title}
          >
            <div className="mb-3 rounded-2xl bg-slate-100 px-4 py-3">
              <p className="text-xs font-bold uppercase tracking-wide text-brand-700">
                Step {STEP_IDS.indexOf(activeStep) + 1} of 4
              </p>
              <h2 className="mt-1 text-lg font-bold text-slate-900">{STEPS[activeStep].title}</h2>
              <p className="mt-1 text-sm text-slate-600">{STEPS[activeStep].instruction}</p>
            </div>
            {prerequisite && (
              <div className="mb-3 rounded-2xl border border-amber-200 bg-amber-50 p-5">
                <p className="text-sm text-slate-600">
                  {prerequisite === 'doctors'
                    ? 'Add a doctor and service before continuing with this step.'
                    : 'Set clinic working hours before adding doctor schedules.'}
                </p>
                <button
                  type="button"
                  onClick={() => selectStep(prerequisite)}
                  className="mt-3 rounded-xl bg-brand-700 px-4 py-2 text-sm font-bold text-white hover:bg-brand-800"
                >
                  {prerequisite === 'doctors'
                    ? 'Add doctors and services first'
                    : 'Set clinic hours first'}
                </button>
              </div>
            )}
            <StepEditor step={activeStep} addDoctorRequest={addDoctorRequest} />
          </section>
          <details
            open={optionalSettings}
            onToggle={(event) => setOptionalSettings(event.currentTarget.open)}
            className="rounded-2xl border border-slate-200 bg-white p-4"
          >
            <summary className="cursor-pointer text-sm font-bold text-slate-700">
              Review all settings
            </summary>
            {optionalSettings && (
              <div className="mt-4 space-y-4">
                <p className="text-sm text-slate-500">
                  Use the steps above for booking setup. You can also add holidays and manage portal
                  logins here.
                </p>
                <div className="portal-card-grid gap-4">
                  <HolidaySetup />
                  <UserManagement />
                </div>
              </div>
            )}
          </details>
        </div>
      ) : isAdmin ? (
        normalGrid
      ) : null}

      {effectiveRole === 'doctor' && (
        <div className="portal-card-grid gap-4">
          <DoctorSchedule />
          <BookingRules />
        </div>
      )}
    </ClinicSetupSnapshotContext.Provider>
  );
}
