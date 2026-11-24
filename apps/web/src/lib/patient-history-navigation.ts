export type PatientHistoryLookup = {
  phone: string;
  appointmentId?: string | undefined;
  clinicId?: string | undefined;
};

export type PatientHistorySearchParams = Record<string, string | string[] | undefined>;

function scalarValue(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value.trim() || undefined : undefined;
}

/** Keep lookup identity separate from the phone number shared by family members. */
export function parsePatientHistoryLookup(
  params: PatientHistorySearchParams,
): PatientHistoryLookup | undefined {
  if ([params.phone, params.appointment_id, params.clinic_id].some(Array.isArray)) {
    return undefined;
  }
  const phone = scalarValue(params.phone);
  if (!phone) return undefined;
  const appointmentId = scalarValue(params.appointment_id);
  const clinicId = scalarValue(params.clinic_id);
  return {
    phone,
    ...(appointmentId ? { appointmentId } : {}),
    ...(clinicId ? { clinicId } : {}),
  };
}

export function buildPatientHistoryHref({
  role,
  phone,
  appointmentId,
  clinicId,
}: {
  role: 'admin' | 'doctor';
  phone: string;
  appointmentId?: string | undefined;
  clinicId?: string | undefined;
}): string {
  const pathname = role === 'doctor' ? '/doctor/patient-history' : '/patient-history';
  const params = new URLSearchParams();
  const lookup = parsePatientHistoryLookup({
    phone,
    appointment_id: appointmentId,
    clinic_id: clinicId,
  });
  if (!lookup) return pathname;
  params.set('phone', lookup.phone);
  if (lookup.appointmentId) params.set('appointment_id', lookup.appointmentId);
  if (lookup.clinicId) params.set('clinic_id', lookup.clinicId);
  return `${pathname}?${params.toString()}`;
}
