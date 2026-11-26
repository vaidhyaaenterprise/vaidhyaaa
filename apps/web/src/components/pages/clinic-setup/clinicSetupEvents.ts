export const CLINIC_DOCTOR_DETAILS_UPDATED_EVENT = 'vaidya:clinic-doctor-details-updated';

export function notifyClinicDoctorDetailsUpdated(clinicId: string) {
  window.dispatchEvent(
    new CustomEvent(CLINIC_DOCTOR_DETAILS_UPDATED_EVENT, {
      detail: { clinicId },
    }),
  );
}

export const CLINIC_SETUP_UPDATED_EVENT = 'vaidya:clinic-setup-updated';

export function notifyClinicSetupUpdated(clinicId: string) {
  window.dispatchEvent(new CustomEvent(CLINIC_SETUP_UPDATED_EVENT, { detail: { clinicId } }));
}
