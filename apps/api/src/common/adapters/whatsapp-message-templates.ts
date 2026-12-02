import { AppError } from '@vaidya/shared';

export const WHATSAPP_TEMPLATE_KEYS = [
  'whatsapp.otp',
  'whatsapp.booking.patient',
  'whatsapp.booking.doctor',
  'whatsapp.booking.admin',
  'whatsapp.pending.doctor',
  'whatsapp.pending.admin',
  'whatsapp.confirmed.patient',
  'whatsapp.confirmed.doctor',
  'whatsapp.confirmed.admin',
  'whatsapp.reschedule.patient',
  'whatsapp.reschedule.doctor',
  'whatsapp.reschedule.admin',
  'whatsapp.cancel.patient',
  'whatsapp.cancel.doctor',
  'whatsapp.cancel.admin',
  'whatsapp.visited.doctor',
  'whatsapp.visited.admin',
  'whatsapp.missed_action.doctor',
  'whatsapp.missed_action.admin',
  'whatsapp.action_request.doctor',
  'whatsapp.action_request.admin',
  'whatsapp.reminder.patient',
  'whatsapp.digest.admin',
  'whatsapp.major_update',
] as const;
export type WhatsAppTemplateKey = (typeof WHATSAPP_TEMPLATE_KEYS)[number];
export const WHATSAPP_ANNOUNCEMENT_CATEGORIES = [
  'app_release',
  'new_feature',
  'policy_change',
  'terms_change',
  'scheduled_maintenance',
  'downtime_notice',
] as const;

function invalid(message = 'WhatsApp notification details are incomplete or invalid.'): never {
  throw new AppError('VALIDATION_ERROR', message);
}

/** Normalize individual recipients only; group/broadcast/LID addresses are never accepted. */
export function normalizeWhatsAppRecipient(recipient: string, countryCode = '91'): string {
  if (
    !/^[1-9]\d{0,2}$/.test(countryCode) ||
    typeof recipient !== 'string' ||
    recipient.length > 128
  )
    invalid('A valid WhatsApp recipient phone number is required.');
  let value = recipient.trim();
  if (value.includes('@')) {
    const jid = /^(\+?\d+)(?::\d+)?@(?:s\.whatsapp\.net|c\.us)$/i.exec(value);
    if (!jid?.[1]) invalid('A valid individual WhatsApp recipient is required.');
    value = jid[1];
  }
  if (!/^\+?[\d\s().-]+$/.test(value))
    invalid('A valid WhatsApp recipient phone number is required.');
  value = value.replace(/[\s().-]/g, '');
  const international = value.startsWith('+') || value.startsWith('00');
  if (value.startsWith('+')) value = value.slice(1);
  else if (value.startsWith('00')) value = value.slice(2);
  if (!international && value.length === 11 && value.startsWith('0')) value = value.slice(1);
  if (!international && value.length === 10) value = `${countryCode}${value}`;
  if (
    !/^[1-9]\d{7,14}$/.test(value) ||
    (countryCode === '91' && value.startsWith('91') && value.length !== 12)
  )
    invalid('A valid WhatsApp recipient phone number is required.');
  return value;
}

function text(payload: Record<string, unknown>, key: string, max = 200): string {
  const value = payload[key];
  if (typeof value !== 'string') invalid();
  const normalized = value
    .replace(/\p{Cc}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized || normalized.length > max) invalid();
  return normalized;
}

function dateLabel(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) invalid();
  const date = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) invalid();
  return `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}`;
}

/** Date/time payloads are clinic-local display values supplied by the event producer. */
function appointmentWhen(payload: Record<string, unknown>, previous = false): string {
  let date: string, time: string;
  if (!previous && payload.date !== undefined && payload.time !== undefined) {
    date = text(payload, 'date');
    time = text(payload, 'time');
  } else {
    const timestamp = text(payload, previous ? 'previous_appointment_start' : 'appointment_start');
    const match =
      /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/.exec(
        timestamp,
      );
    if (!match?.[1] || !match[2]) invalid();
    date = match[1];
    time = match[2];
  }
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time)) invalid();
  return `${dateLabel(date)} at ${time.slice(0, 5)}`;
}

function count(payload: Record<string, unknown>, key: string): number {
  const value = payload[key];
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value))) invalid();
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0) invalid();
  return number;
}

/** Fixed transactional templates; unlisted payload fields and medical notes are ignored. */
export function renderWhatsAppMessage(
  templateKey: string,
  payload: Record<string, unknown>,
): string {
  if (!WHATSAPP_TEMPLATE_KEYS.includes(templateKey as WhatsAppTemplateKey))
    invalid('This WhatsApp notification type is not supported.');
  if (templateKey === 'whatsapp.otp') {
    const otp = text(payload, 'otp', 6);
    if (!/^\d{6}$/.test(otp)) invalid();
    return `Your Vaidhyaa verification code is ${otp}. Do not share this code with anyone.`;
  }
  const clinic = text(payload, 'clinic_name');
  if (templateKey === 'whatsapp.major_update') {
    const category = text(payload, 'announcement_category', 80);
    if (
      !WHATSAPP_ANNOUNCEMENT_CATEGORIES.includes(
        category as (typeof WHATSAPP_ANNOUNCEMENT_CATEGORIES)[number],
      )
    )
      invalid('This WhatsApp announcement category is not supported.');
    return `${clinic}\n${text(payload, 'title', 180)}\n${text(payload, 'message', 2000)}`;
  }
  if (templateKey === 'whatsapp.digest.admin') {
    // Consultation fees are not proof of payment; there is no payment ledger.
    return [
      `${clinic}\nDaily clinic summary — ${dateLabel(text(payload, 'report_date'))}`,
      `Bookings: ${count(payload, 'bookings')}`,
      `Cancellations: ${count(payload, 'cancellations')}`,
      'Revenue: Not recorded',
      `Pending approvals: ${count(payload, 'pending_approvals')}`,
    ].join('\n');
  }
  const patient = text(payload, 'patient_name');
  const doctor = `Dr. ${text(payload, 'doctor_name').replace(/^(?:dr\.?\s+)+/i, '')}`;
  const when = appointmentWhen(payload);
  const location =
    typeof payload.clinic_address === 'string' && payload.clinic_address.trim()
      ? text(payload, 'clinic_address', 1500)
      : '';
  const whenAt = `${when}${location ? ` at ${location}` : ''}`;
  const patientRecipient = templateKey.endsWith('.patient');
  const doctorRecipient = templateKey.endsWith('.doctor');
  const greeting = `Hi ${patientRecipient ? patient : doctorRecipient ? doctor : 'Admin'}, `;
  const subject = patientRecipient
    ? `your appointment with ${clinic}`
    : `the appointment for ${patient}${doctorRecipient ? '' : ` with ${doctor}`} at ${clinic}`;
  const request = patientRecipient
    ? `your appointment request with ${clinic}`
    : `the appointment request for ${patient}${doctorRecipient ? '' : ` with ${doctor}`} at ${clinic}`;
  const reference =
    payload.appointment_id === undefined
      ? ''
      : `Booking ID: ${text(payload, 'appointment_id', 120)}`;
  const message = (body: string, extra: string[] = []) =>
    [
      `${greeting}${body}`,
      ...(patientRecipient ? [`Doctor: ${doctor}`] : []),
      ...extra,
      ...(!location ? ['Location: Please contact the clinic for the address.'] : []),
      reference,
    ]
      .filter(Boolean)
      .join('\n');
  const reason = () =>
    `Reason: ${typeof payload.reason === 'string' && payload.reason.trim() ? text(payload, 'reason', 1000) : 'Not provided'}`;
  if (templateKey === 'whatsapp.reminder.patient') {
    const hours = count(payload, 'reminder_hours');
    if (hours !== 1 && hours !== 24) invalid();
    return message(`this is a reminder that ${subject} is scheduled for ${whenAt}.`);
  }
  if (templateKey.startsWith('whatsapp.reschedule.')) {
    const previous =
      payload.previous_appointment_start === undefined
        ? []
        : [`Previous appointment: ${appointmentWhen(payload, true)}`];
    return message(`${subject} has been rescheduled to ${whenAt}.`, [...previous, reason()]);
  }
  if (templateKey.startsWith('whatsapp.cancel.'))
    return message(`${subject} scheduled for ${whenAt} has been cancelled.`, [reason()]);
  if (templateKey.startsWith('whatsapp.confirmed.'))
    return message(`${subject} is confirmed for ${whenAt}.`);
  if (templateKey.startsWith('whatsapp.pending.') || templateKey.startsWith('whatsapp.booking.')) {
    // Legacy queued booking templates also use the refreshed, current status.
    if (templateKey.startsWith('whatsapp.booking.') && payload.booking_status === 'confirmed')
      return message(`${subject} is confirmed for ${whenAt}.`);
    return message(
      `${request} for ${whenAt} ${patientRecipient ? 'has been received and is' : 'is'} awaiting clinic confirmation.`,
    );
  }
  if (templateKey.startsWith('whatsapp.visited.'))
    return message(`${subject} on ${whenAt} has been marked as visited.`);
  if (templateKey.startsWith('whatsapp.missed_action.'))
    return message(
      `${request} for ${whenAt} still needs review. Please review it in the clinic portal.`,
    );
  if (templateKey.startsWith('whatsapp.action_request.')) {
    const requestType = text(payload, 'request_type', 20);
    if (requestType !== 'reschedule' && requestType !== 'cancel')
      invalid('A valid appointment request type is required.');
    return message(
      `a ${requestType === 'cancel' ? 'cancellation' : 'reschedule'} request has been received for ${subject} on ${whenAt}. Please review it in the clinic portal.`,
    );
  }
  return invalid('This WhatsApp notification type is not supported.');
}
