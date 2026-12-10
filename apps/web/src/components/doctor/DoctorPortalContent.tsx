'use client';

import { useDoctorNav } from './DoctorLayout';
import type { DoctorSection } from '@/lib/doctor-navigation';
import type { PatientHistoryLookup } from '@/lib/patient-history-navigation';
import { TodayQueue } from './TodayQueue';
import { DoctorAnalytics } from './DoctorAnalytics';
import { DoctorPatientHistory } from './DoctorPatientHistory';
import { DoctorSettings } from './DoctorSettings';
import { DoctorActivityLog } from './DoctorActivityLog';

export function DoctorPortalContent({
  section,
  initialHistoryLookup,
}: {
  section?: DoctorSection;
  initialHistoryLookup?: PatientHistoryLookup | undefined;
}) {
  const { activeSection: routeSection } = useDoctorNav();
  const activeSection = section ?? routeSection;

  if (activeSection === 'activity') {
    return <DoctorActivityLog />;
  }

  if (activeSection === 'analytics') {
    return <DoctorAnalytics />;
  }

  if (activeSection === 'history') {
    return (
      <DoctorPatientHistory
        {...(initialHistoryLookup ? { initialLookup: initialHistoryLookup } : {})}
      />
    );
  }

  if (activeSection === 'settings') {
    return <DoctorSettings />;
  }

  return <TodayQueue />;
}
