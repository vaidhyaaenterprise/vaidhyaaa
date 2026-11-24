/** Keep names unprefixed in form submissions; the title belongs to the UI. */
export function stripDoctorPrefix(name: string | null | undefined): string {
  return (name ?? '')
    .trim()
    .replace(/^(?:dr(?:\.\s*|\s+|$))+/i, '')
    .trim();
}

/** Format a doctor label without changing the name returned by the API. */
export function formatDoctorName(name: string | null | undefined, fallback = 'Doctor'): string {
  const plainName = stripDoctorPrefix(name);
  return plainName ? `Dr. ${plainName}` : fallback;
}
