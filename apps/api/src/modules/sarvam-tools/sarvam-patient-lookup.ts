export function normalizePatientLookupName(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}
