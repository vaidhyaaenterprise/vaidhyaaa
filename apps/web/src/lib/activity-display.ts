import { formatDoctorName, stripDoctorPrefix } from '@/lib/doctor-name';

const DOCTOR_NAME_SUMMARIES: Record<string, string> = {
  admin_create_doctor: 'Added a doctor: ',
  admin_update_doctor: 'Updated doctor details: ',
  admin_link_doctor_login: 'Linked a doctor login: ',
};

/** Apply doctor titles only to known generated summaries; keep the audit record intact. */
export function formatActivitySummary(entry: {
  action: string;
  source: 'automatic' | 'manual';
  summary: string;
}): string {
  const prefix = DOCTOR_NAME_SUMMARIES[entry.action];
  if (
    entry.source !== 'automatic' ||
    !prefix ||
    !entry.summary.startsWith(prefix) ||
    !entry.summary.endsWith('.')
  ) {
    return entry.summary;
  }

  const name = entry.summary.slice(prefix.length, -1);
  if (!stripDoctorPrefix(name) || /[\r\n]/.test(name)) return entry.summary;
  return `${prefix}${formatDoctorName(name)}.`;
}
