import {
  type CallHandler,
  type ExecutionContext,
  Inject,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { concatMap, type Observable } from 'rxjs';
import type { AuthContext } from '@vaidya/shared';
import { AUTH_CONTEXT_KEY } from '../../common/guards/auth.guard';
import { AppLogger } from '../../common/logger/logger.service';
import { describeDoctorActivity } from './doctor-activity.interceptor';
import { PortalActivityService } from './portal-activity.service';

type Entry = Parameters<PortalActivityService['recordAutomatic']>[1];
type ActivityRequest = FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext };
function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
function label(value: unknown) {
  return typeof value === 'string' && value.trim()
    ? value.trim().replace(/\s+/g, ' ').slice(0, 120)
    : undefined;
}

// Appointment mutations and personal schedule/holiday/booking-rule saves record
// their activity in the same transaction as the saved change. This whitelist
// covers the remaining clinic-admin actions, excluding polling and previews.
const MUTATIONS: Record<string, Record<string, string>> = {
  ClinicProfileController: { patchProfile: 'Updated clinic details' },
  ClinicSettingsController: { patchSettings: 'Updated clinic settings' },
  ClinicUsersController: {
    inviteUser: 'Invited a clinic user',
    createLogin: 'Created a portal login',
    updateLogin: 'Updated a portal login',
    revokeLogin: 'Removed a portal login',
    disableUser: 'Disabled a portal login',
    enableUser: 'Enabled a portal login',
  },
  ClinicUsersLegacyController: {
    inviteUser: 'Invited a clinic user',
    disableUser: 'Disabled a portal login',
    enableUser: 'Enabled a portal login',
  },
  DoctorsController: {
    createDoctor: 'Added a doctor',
    updateDoctor: 'Updated doctor details',
    linkDoctorLogin: 'Linked a doctor login',
  },
  ClinicMembersController: { updateMembership: 'Updated clinic-user access' },
  ClinicClinicalController: {
    patchService: 'Updated a clinic service',
    deleteDoctor: 'Removed a doctor',
    deleteService: 'Removed a clinic service',
    deleteDoctorServiceMapping: 'Removed a doctor service assignment',
    createService: 'Added a clinic service',
    patchDoctorService: 'Updated a doctor service assignment or fee',
    createDoctorService: 'Assigned a service to a doctor',
    replaceHours: 'Updated clinic working hours',
    replaceAllDoctorSchedules: 'Updated working hours for all doctors',
  },
  ClinicSubscriptionController: { replaceClinicLanguages: 'Updated clinic languages' },
  KnowledgeController: {
    importManualTemplate: 'Imported the knowledge template',
    createManualEntry: 'Added a knowledge question',
    createManualSection: 'Added a knowledge section',
    updateManualSection: 'Updated a knowledge section',
    removeManualSection: 'Removed a knowledge section',
    removeManualQuestion: 'Removed a knowledge question',
    regenerateEmbeddings: 'Requested a knowledge refresh',
    retryEmbedding: 'Retried a knowledge update',
    bulkApproveKnowledgeEntries: 'Approved knowledge entries',
    patchKnowledgeEntry: 'Updated a knowledge question',
  },
  SlotReconciliationController: { retry: 'Retried appointment-slot updates' },
};

export function describeAdminActivity(
  controller: string,
  handler: string,
  params: Record<string, unknown>,
  query: Record<string, unknown>,
  value: unknown,
): Entry | null {
  const envelope = record(value);
  if (envelope.error || envelope.success === false) return null;
  const result =
    envelope.data && (envelope.meta || envelope.success === true)
      ? record(envelope.data)
      : envelope;
  const viewed = describeDoctorActivity(controller, handler, params, query, result);
  if (viewed) return viewed;

  if (controller === 'AppointmentsController' && handler === 'resolveActionRequest') {
    const action = record(result.action_request);
    if (action.status !== 'rejected') return null;
    const targetId = label(params.actionRequestId);
    return {
      action: 'appointment_request_rejected',
      summary: 'Rejected an appointment change request.',
      targetType: 'appointment_action_request',
      ...(targetId ? { targetId } : {}),
    };
  }
  const summary = MUTATIONS[controller]?.[handler];
  if (!summary) return null;
  // Read only explicitly allowed response fields. Bodies may contain passwords,
  // contact numbers, clinical notes, or uploaded content and are never copied.
  const entity = record(
    result.doctor ?? result.user ?? result.knowledge ?? result.section ?? result.service,
  );
  const name = label(entity.name ?? entity.title ?? entity.service_name);
  const targetId = label(
    params.doctorId ??
      params.serviceId ??
      params.mappingId ??
      params.clinicUserId ??
      params.membershipId ??
      params.knowledgeId ??
      entity.id,
  );
  return {
    action: `admin_${handler.replace(/[A-Z]/g, (character) => `_${character.toLowerCase()}`)}`,
    summary: `${summary}${name ? `: ${name}` : ''}.`,
    targetType: controller.replace(/Controller$/, ''),
    ...(targetId ? { targetId } : {}),
  };
}

@Injectable()
export class PortalActivityInterceptor implements NestInterceptor {
  constructor(
    @Inject(PortalActivityService) private readonly activity: PortalActivityService,
    @Inject(AppLogger) private readonly logger: AppLogger,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<ActivityRequest>();
    const auth = request[AUTH_CONTEXT_KEY];
    const params = record(request.params);
    if (
      auth?.clinicRole !== 'clinic_admin' ||
      !auth.clinicId ||
      !auth.userId ||
      (params.clinicId !== undefined && params.clinicId !== auth.clinicId)
    )
      return next.handle();
    return next.handle().pipe(
      concatMap(async (result: unknown) => {
        const entry = describeAdminActivity(
          context.getClass().name,
          context.getHandler().name,
          params,
          record(request.query),
          result,
        );
        if (entry) {
          try {
            await this.activity.recordAutomatic(auth, entry);
          } catch {
            // Never turn an already committed booking or setting into a reported failure.
            this.logger.error(
              `Admin activity capture failed (action=${entry.action}, clinic=${auth.clinicId}, request=${request.id}).`,
              undefined,
              'PortalActivityInterceptor',
            );
          }
        }
        return result;
      }),
    );
  }
}
