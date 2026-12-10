import type { NotificationEventRow } from '@vaidya/db';

const PROVIDER_STATUSES = new Set(['accepted', 'sent', 'delivered', 'read', 'failed']);
const DETAIL_KEYS = new Set([
  'appointment_id',
  'appointment_start',
  'appointment_end',
  'clinic_name',
  'doctor_name',
  'booking_status',
  'schedule_version',
  'reminder_hours',
  'report_date',
  'bookings',
  'cancellations',
  'pending_approvals',
  'announcement_id',
  'announcement_category',
]);

export function platformNotificationView(row: NotificationEventRow) {
  const source =
    row.payloadJson && typeof row.payloadJson === 'object' && !Array.isArray(row.payloadJson)
      ? (row.payloadJson as Record<string, unknown>)
      : {};
  const otp = row.eventType === 'patient.otp' || row.templateKey === 'whatsapp.otp';
  const payload: Record<string, string | number> = {};
  if (!otp)
    for (const [key, value] of Object.entries(source)) {
      if (!DETAIL_KEYS.has(key)) continue;
      if (typeof value === 'string' && value.length <= 256 && !/\p{Cc}/u.test(value))
        payload[key] = value;
      if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)
        payload[key] = value;
    }
  const legacy =
    row.providerResponseJson && typeof row.providerResponseJson === 'object'
      ? (row.providerResponseJson as Record<string, unknown>)
      : {};
  const rawId = row.providerMessageId ?? legacy.provider_message_id;
  const providerMessageId =
    typeof rawId === 'string' && rawId.length <= 500 && !/\p{Cc}/u.test(rawId) ? rawId : null;
  return {
    id: row.id,
    clinic_id: row.clinicId,
    event_type: row.eventType,
    channel: row.channel,
    status: row.status,
    recipient_phone: row.recipientPhone,
    recipient_email: row.recipientEmail,
    scheduled_at: row.scheduledAt?.toISOString() ?? row.createdAt.toISOString(),
    sent_at: row.sentAt?.toISOString() ?? null,
    attempt_count: row.attemptCount,
    last_error:
      row.channel === 'whatsapp' && row.lastError && !/^whatsapp_[a-z_]+$/.test(row.lastError)
        ? 'WhatsApp delivery could not be completed. Check its delivery status.'
        : row.lastError,
    created_at: row.createdAt.toISOString(),
    provider_message_id: providerMessageId,
    provider_status:
      row.providerStatus && PROVIDER_STATUSES.has(row.providerStatus) ? row.providerStatus : null,
    provider_updated_at: row.providerUpdatedAt?.toISOString() ?? null,
    payload_json: payload,
  };
}
