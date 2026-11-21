import { z } from 'zod';
import { doctorActivityQuerySchema } from './doctor-activity.schemas';

export const portalActivityQuerySchema = doctorActivityQuerySchema.extend({
  doctor_id: z.string().uuid().optional(),
  actor_role: z.literal('clinic_admin').optional(),
}).refine((query) => !(query.doctor_id && query.actor_role), {
  message: 'Choose either a doctor or clinic administrator activity.',
});
export type PortalActivityQuery = z.infer<typeof portalActivityQuerySchema>;

export const portalActivityEventSchema = z.discriminatedUnion('event', [
  z.object({ event: z.literal('portal_page_viewed'), page: z.enum([
    'home', 'call-inbox', 'appointments', 'patient-history', 'clinic-setup',
    'knowledge-base', 'settings', 'activity-log',
  ]) }).strict(),
  z.object({ event: z.literal('portal_signed_out') }).strict(),
  z.object({ event: z.literal('inbox_item_viewed') }).strict(),
  z.object({ event: z.literal('patient_history_viewed'), target_id: z.string().uuid() }).strict(),
  z.object({ event: z.literal('call_viewed'), target_id: z.string().uuid() }).strict(),
]);
