import { useEffect, useRef } from 'react';

export const CLINIC_DOCTOR_DETAILS_UPDATED_EVENT = 'vaidya:clinic-doctor-details-updated';

export function notifyClinicDoctorDetailsUpdated(clinicId: string) {
  window.dispatchEvent(
    new CustomEvent(CLINIC_DOCTOR_DETAILS_UPDATED_EVENT, {
      detail: { clinicId },
    }),
  );
}

export function useClinicDoctorDetailsRefresh(
  clinicId: string | null,
  load: (preserveDraft: boolean) => Promise<void>,
  saving: boolean,
) {
  const pendingClinicId = useRef<string | null>(null);

  useEffect(() => {
    if (pendingClinicId.current !== clinicId) pendingClinicId.current = null;
    if (!clinicId) return;

    const refresh = () => {
      if (saving) {
        pendingClinicId.current = clinicId;
        return;
      }
      pendingClinicId.current = null;
      void load(true);
    };
    const onUpdate = (event: Event) => {
      if ((event as CustomEvent<{ clinicId?: string }>).detail?.clinicId === clinicId) refresh();
    };

    window.addEventListener(CLINIC_DOCTOR_DETAILS_UPDATED_EVENT, onUpdate);
    if (pendingClinicId.current === clinicId && !saving) refresh();
    return () => window.removeEventListener(CLINIC_DOCTOR_DETAILS_UPDATED_EVENT, onUpdate);
  }, [clinicId, load, saving]);
}

export const CLINIC_SETUP_UPDATED_EVENT = 'vaidya:clinic-setup-updated';

export function notifyClinicSetupUpdated(clinicId: string) {
  window.dispatchEvent(new CustomEvent(CLINIC_SETUP_UPDATED_EVENT, { detail: { clinicId } }));
}
