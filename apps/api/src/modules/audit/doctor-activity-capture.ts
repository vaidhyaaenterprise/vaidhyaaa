import type { Repositories } from '@vaidya/db';
import { AppError } from '@vaidya/shared';

/** Derived from the verified portal session, never a request-body field. */
export type DoctorActivityActor =
  | { userId: string; doctorId: string; role?: 'doctor' }
  | { userId: string; role: 'clinic_admin' };

export async function recordPortalMutationActivity(
  repos: Repositories,
  clinicId: string,
  actor: DoctorActivityActor,
  entry: { action: string; summary: string; targetType?: string; targetId?: string },
) {
  if (actor.role === 'clinic_admin') {
    await repos.portalActivity.insertAdmin({ clinicId, actorUserId: actor.userId, source: 'automatic', ...entry });
  } else {
    await repos.doctorActivity.insert({ clinicId, doctorId: actor.doctorId, actorUserId: actor.userId, source: 'automatic', ...entry });
  }
}

type RuleActivityValues = {
  id: string; doctorId: string; slotDurationMinutes: number; capacityPerSlot: number;
  effectiveFrom: string; active: boolean;
};

export async function recordDoctorRuleActivity(
  repos: Repositories,
  clinicId: string,
  rule: RuleActivityValues,
  actor?: DoctorActivityActor,
) {
  if (!actor) return;
  if (actor.role !== 'clinic_admin' && actor.doctorId !== rule.doctorId) {
    throw new AppError('FORBIDDEN', 'Doctors may only change their own booking rules.');
  }
  await recordPortalMutationActivity(repos, clinicId, actor, {
    action: 'booking_rules_updated', targetType: 'booking_rule', targetId: rule.id,
    summary: `Updated booking rules: ${rule.slotDurationMinutes}-minute slots, ${rule.capacityPerSlot} patient${rule.capacityPerSlot === 1 ? '' : 's'} per slot, effective from ${rule.effectiveFrom}${rule.active ? '' : '; rule inactive'}.`,
  });
}

export function appointmentActivitySummary(
  prefix: string,
  appointment: { patientName: string; appointmentStart: string },
) {
  const slot = appointment.appointmentStart.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
  return `${prefix}${appointment.patientName ? ` for ${appointment.patientName}` : ''}${slot ? ` (${slot[1]}, ${slot[2]})` : ''}.`.slice(0, 1000);
}
