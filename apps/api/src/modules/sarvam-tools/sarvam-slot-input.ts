import type { FastifyRequest } from 'fastify';
import { extractActivePreferredDate, uuidSchema } from '@vaidya/shared';

import { SLOT_DATE_ERROR, slotDateSchema } from '../slots/slot-input';
import { parseToolInput, readParam } from './sarvam-tool-headers';

export function resolveSarvamSlotDate(value: string | null, referenceDate: string) {
  if (!value) return null;
  const parsed = slotDateSchema.safeParse(extractActivePreferredDate(value, referenceDate));
  return parsed.success ? parsed.data : null;
}

export function validateSarvamSlotQuery(request: FastifyRequest) {
  const fields = parseToolInput(request.query);
  const date = readParam(fields, request, 'date');
  const mode = readParam(fields, request, 'mode') ?? 'search';
  const from = readParam(fields, request, 'from_date');
  const to = readParam(fields, request, 'to_date');

  // A leap-year reference checks the input independently of the clinic's clock.
  // The controller still resolves relative dates and the booking horizon in the clinic timezone.
  const canResolve = (value: string) => resolveSarvamSlotDate(value, '2000-01-01') !== null;
  if (date && !canResolve(date)) {
    return { success: false, error: 'invalid_date', message: SLOT_DATE_ERROR };
  }
  if ((from && !canResolve(from)) || (to && !canResolve(to))) {
    return {
      success: false,
      error: 'invalid_date_range',
      message: 'from_date and to_date must be valid calendar dates.',
    };
  }
  if (mode === 'search' && !date) return { success: false, error: 'date_required' };

  for (const field of ['clinic_id', 'doctor_id', 'clinic_service_id'] as const) {
    const value = readParam(fields, request, field);
    if (value && !uuidSchema.safeParse(value).success) {
      return { success: false, error: `invalid_${field}`, message: `${field} must be a valid UUID.` };
    }
  }
  return null;
}

export function validateSarvamBookingDate(request: FastifyRequest) {
  const date = readParam(parseToolInput(request.body), request, 'date');
  return date && !slotDateSchema.safeParse(date).success
    ? { error: 'invalid_date', message: SLOT_DATE_ERROR }
    : null;
}
