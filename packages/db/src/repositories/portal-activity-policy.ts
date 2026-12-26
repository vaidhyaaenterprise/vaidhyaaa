/** Historical automatic events excluded from the Activity Log feeds. */
export const IGNORED_PORTAL_ACTIVITY_ACTIONS = [
  'portal_signed_in',
  'portal_page_viewed',
  'patient_history_viewed',
  'patient_history_searched',
  'appointment_viewed',
  'call_viewed',
  'inbox_item_viewed',
  'consultation_started',
  'consultation_skipped',
  'consultation_draft_saved',
] as const;

export function assertPortalActivityCanBeRecorded(action: string, source: 'automatic' | 'manual') {
  if (
    source === 'manual' ||
    action === 'manual_activity_added' ||
    (IGNORED_PORTAL_ACTIVITY_ACTIONS as readonly string[]).includes(action)
  ) {
    throw new Error('Only saved changes and sign-outs can be recorded.');
  }
}
