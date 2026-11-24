import { PortalLayout } from '@/components/layout/PortalLayout';
import { PatientHistoryPageContent } from '@/components/pages/PatientHistoryPageContent';

import {
  parsePatientHistoryLookup,
  type PatientHistorySearchParams,
} from '@/lib/patient-history-navigation';

export default async function PatientHistoryPage({
  searchParams,
}: {
  searchParams?: Promise<PatientHistorySearchParams>;
}) {
  const initialLookup = parsePatientHistoryLookup((await searchParams) ?? {});
  return (
    <PortalLayout>
      <PatientHistoryPageContent initialLookup={initialLookup} />
    </PortalLayout>
  );
}
