import { createContext } from 'react';

import type { ClinicSetupSnapshot } from '@/lib/clinic-setup-status';

// Setup editors share the progress check's initial data. Saves and retries
// continue to use each editor's existing requests.
export const ClinicSetupSnapshotContext = createContext<() => ClinicSetupSnapshot | undefined>(
  () => undefined,
);
