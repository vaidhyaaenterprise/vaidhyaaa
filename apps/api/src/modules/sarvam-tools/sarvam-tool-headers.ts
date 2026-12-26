import type { FastifyRequest } from 'fastify';

export const SARVAM_INTERACTION_ID_HEADER = 'x-sarvam-interaction-id';
export const SARVAM_INTERACTION_ID_PATTERN = /^[\w-][\w./:-]{0,199}$/;

// Sarvam tools also accept these inputs as underscore or hyphenated headers.
export const SARVAM_TOOL_HEADER_PARAMETERS = [
  'after_time',
  'appointment_id',
  'before_time',
  'call_id',
  'caller_phone',
  'clinic_id',
  'clinic_service_id',
  'date',
  'day',
  'doctor_id',
  'doctor_name',
  'exclude_doctor_ids',
  'from_date',
  'interaction_id',
  'is_followup',
  'mode',
  'name',
  'new_date',
  'new_time',
  'outcome',
  'patient_name',
  'phone',
  'provider',
  'provider_call_id',
  'query',
  'reason',
  'reason_for_visit',
  'recording_storage_key',
  'recording_url',
  'service_key',
  'session_id',
  'slot_id',
  'summary',
  'time',
  'time_preference',
  'to_date',
  'topic',
] as const;

export type SarvamToolHeaderParameter = (typeof SARVAM_TOOL_HEADER_PARAMETERS)[number];

export function parseToolInput(input: unknown): Record<string, unknown> {
  if (typeof input === 'string') {
    try {
      const parsed: unknown = JSON.parse(input);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    const fields = input as Record<string, unknown>;
    if ('(raw)' in fields) {
      const raw = fields['(raw)'];
      return typeof raw === 'string'
        ? parseToolInput(raw)
        : typeof raw === 'object' && raw !== null
          ? (raw as Record<string, unknown>)
          : {};
    }
    return fields;
  }
  return {};
}

export function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

export function readParam(
  fields: Record<string, unknown>,
  request: FastifyRequest,
  name: SarvamToolHeaderParameter,
): string | null {
  return (
    readString(fields[name]) ??
    readString(request.headers[name]) ??
    readString(request.headers[name.replace(/_/g, '-')])
  );
}
