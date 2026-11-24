import { DoctorPortalContent } from '@/components/doctor/DoctorPortalContent';

import {
  parsePatientHistoryLookup,
  type PatientHistorySearchParams,
} from '@/lib/patient-history-navigation';

export default async function DoctorPatientHistoryPage({
  searchParams,
}: {
  searchParams?: Promise<PatientHistorySearchParams>;
}) {
  const initialHistoryLookup = parsePatientHistoryLookup((await searchParams) ?? {});
  return <DoctorPortalContent section="history" initialHistoryLookup={initialHistoryLookup} />;
}
