import { z } from 'zod';

export const slotDateSchema = z.string().date().refine((date) => !date.startsWith('0000-'));
export const SLOT_DATE_ERROR = 'date must be a valid calendar date in YYYY-MM-DD format.';
