import { z } from 'zod';

import { auditTimestampsSchema, timestamptzSchema, uuidSchema } from './common';

export const CALL_INBOX_OUTCOMES = [
  'appointment_booked',
  'appointment_cancelled',
  'appointment_rescheduled',
  'general_inquiry',
  'callback_requested',
  'emergency',
  'other',
] as const;

export const callInboxOutcomeSchema = z.enum(CALL_INBOX_OUTCOMES);

const OUTCOME_ALIASES: Readonly<Record<string, (typeof CALL_INBOX_OUTCOMES)[number]>> = {
  appointment_booked: 'appointment_booked',
  appointment_created: 'appointment_booked',
  appointment_confirmed: 'appointment_booked',
  booking_confirmed: 'appointment_booked',
  booked: 'appointment_booked',
  appointment_cancelled: 'appointment_cancelled',
  appointment_canceled: 'appointment_cancelled',
  cancelled_appointment: 'appointment_cancelled',
  canceled_appointment: 'appointment_cancelled',
  cancelled: 'appointment_cancelled',
  canceled: 'appointment_cancelled',
  appointment_rescheduled: 'appointment_rescheduled',
  rescheduled_appointment: 'appointment_rescheduled',
  rescheduled: 'appointment_rescheduled',
  general_inquiry: 'general_inquiry',
  general_enquiry: 'general_inquiry',
  clinic_enquiry: 'general_inquiry',
  clinic_inquiry: 'general_inquiry',
  inquiry: 'general_inquiry',
  enquiry: 'general_inquiry',
  callback_requested: 'callback_requested',
  callback_needed: 'callback_requested',
  emergency: 'emergency',
  emergency_case: 'emergency',
  other: 'other',
};

/** A summary remains visible even when its provider did not classify the call. */
export function normalizeCallInboxOutcome(value: unknown): (typeof CALL_INBOX_OUTCOMES)[number] {
  if (typeof value !== 'string') return 'other';
  const key = value
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  return Object.hasOwn(OUTCOME_ALIASES, key) ? OUTCOME_ALIASES[key]! : 'other';
}

export const callInboxSourceSchema = z.enum([
  'appointment_request',
  'appointment_action_request',
  'callback_request',
  'emergency_incident',
  'conversation_message',
  'call',
]);

export const callInboxItemSchema = z
  .object({
    id: uuidSchema,
    clinic_id: uuidSchema,
    session_id: uuidSchema.nullable(),
    patient_phone: z.string().nullable(),
    patient_id: uuidSchema.nullable(),
    provider: z.string().nullable(),
    provider_call_id: z.string().nullable(),
    started_at: timestamptzSchema.nullable(),
    ended_at: timestamptzSchema.nullable(),
    duration_seconds: z.number().int().nullable(),
    patient_name: z.string().nullable().optional(),
    call_id: uuidSchema.nullable().optional(),
    source_type: callInboxSourceSchema.optional(),
    source_id: uuidSchema.optional(),
    occurred_at: timestamptzSchema.optional(),
    // IST clock for presentation; unlike occurred_at, this has no UTC offset.
    occurred_at_local: z.string().optional(),
    outcome: callInboxOutcomeSchema.nullable(),
    action_needed: z
      .enum([
        'confirmation_needed',
        'appointment_action_needed',
        'callback_needed',
        'emergency_response',
        'none',
      ])
      .optional(),
    summary: z.string().nullable(),
    recording_url: z.string().nullable(),
    recording_storage_key: z.string().nullable(),
    recording_expires_at: timestamptzSchema.nullable(),
    recording_deleted_at: timestamptzSchema.nullable(),
    transcript_expires_at: timestamptzSchema.nullable(),
    transcript_available: z.boolean().optional(),
    created_appointment_request_id: uuidSchema.nullable(),
    created_callback_request_id: uuidSchema.nullable(),
    created_emergency_incident_id: uuidSchema.nullable().optional(),
    appointment_action_request_id: uuidSchema.nullable().optional(),
    source_status: z.string().nullable().optional(),
  })
  .merge(auditTimestampsSchema);

export const callTranscriptEntrySchema = z.object({
  id: uuidSchema,
  clinic_id: uuidSchema,
  call_id: uuidSchema,
  speaker: z.enum(['patient', 'assistant', 'system']),
  transcript_text: z.string().min(1),
  started_at_ms: z.number().int().nullable(),
  ended_at_ms: z.number().int().nullable(),
  created_at: timestamptzSchema,
});

export const callInboxTranscriptResponseSchema = z.object({
  turns: z.array(callTranscriptEntrySchema.pick({ id: true, speaker: true, transcript_text: true })),
});

export const callInboxListResponseSchema = z.object({
  items: z.array(callInboxItemSchema),
  next_cursor: z.string().nullable(),
});

export type CallInboxItem = z.infer<typeof callInboxItemSchema>;
export type CallTranscriptEntry = z.infer<typeof callTranscriptEntrySchema>;
export type CallInboxTranscriptResponse = z.infer<typeof callInboxTranscriptResponseSchema>;
export type CallInboxListResponse = z.infer<typeof callInboxListResponseSchema>;
export type CallInboxOutcome = z.infer<typeof callInboxOutcomeSchema>;
export type CallInboxSource = z.infer<typeof callInboxSourceSchema>;
