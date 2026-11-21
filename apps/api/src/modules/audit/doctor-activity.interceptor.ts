import {
  type CallHandler,
  type ExecutionContext,
  Inject,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { type Observable, concatMap } from 'rxjs';
import type { AuthContext } from '@vaidya/shared';

import { AUTH_CONTEXT_KEY } from '../../common/guards/auth.guard';
import { AppLogger } from '../../common/logger/logger.service';
import { DoctorActivityService } from './doctor-activity.service';

type ActivityEntry = Parameters<DoctorActivityService['recordAutomatic']>[1];
type ActivityRequest = FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext };

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function date(value: unknown): string | undefined {
  const valueText = value instanceof Date ? value.toISOString() : text(value);
  return valueText?.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
}

function appointmentSummary(result: Record<string, unknown>, fallback: string): string {
  const appointment = record(result.appointment);
  const patientName = text(appointment.patient_name ?? appointment.patientName);
  const start = text(appointment.appointment_start ?? appointment.appointmentStart);
  const slot = start?.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
  return `${fallback}${patientName ? ` for ${patientName}` : ''}${slot ? ` (${slot[1]}, ${slot[2]})` : ''}.`;
}

/** Only user actions belong here: polling, previews, and background work are excluded. */
export function describeDoctorActivity(
  controller: string,
  handler: string,
  params: Record<string, unknown>,
  query: Record<string, unknown>,
  resultValue: unknown,
): ActivityEntry | null {
  const envelope = record(resultValue);
  if (envelope.success === false || envelope.error) return null;
  const result =
    envelope.data && (envelope.success === true || envelope.meta)
      ? record(envelope.data)
      : envelope;

  // Saved changes are logged inside their own database transactions. This
  // interceptor records user-initiated reads only, without duplicating writes.
  if (controller === 'AppointmentsController' && handler === 'getAppointment') {
    const appointment = record(result.appointment);
    const targetId = text(params.appointmentId) ?? text(appointment.id);
    return {
      action: 'appointment_viewed',
      summary: appointmentSummary(result, 'Viewed appointment details'),
      targetType: 'appointment',
      ...(targetId ? { targetId } : {}),
    };
  }

  if (controller !== 'ClinicClinicalController') return null;
  if (handler === 'searchPatientHistory') {
    const filters = [
      text(query.phone) ? 'phone number' : null,
      text(query.name) ? 'patient name' : null,
      text(query.age) ? 'age' : null,
      date(query.date) ? `appointment date (${date(query.date)})` : null,
    ].filter(Boolean);
    const count = Array.isArray(result.patients) ? result.patients.length : null;
    return {
      action: 'patient_history_searched',
      summary: `Searched patient history${filters.length ? ` by ${filters.join(', ')}` : ''}${count === null ? '' : `; ${count} patient${count === 1 ? '' : 's'} found`}.`,
      targetType: 'patient_history',
    };
  }
  return null;
}

@Injectable()
export class DoctorActivityInterceptor implements NestInterceptor {
  constructor(
    @Inject(DoctorActivityService) private readonly activity: DoctorActivityService,
    @Inject(AppLogger) private readonly logger: AppLogger,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<ActivityRequest>();
    const auth = request[AUTH_CONTEXT_KEY];
    const params = record(request.params);
    if (
      auth?.clinicRole !== 'doctor' ||
      !auth.doctorId ||
      !auth.userId ||
      !auth.clinicId ||
      params.clinicId !== auth.clinicId
    )
      return next.handle();

    return next.handle().pipe(
      concatMap(async (result: unknown) => {
        const entry = describeDoctorActivity(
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
            // Read logging is best effort: an unavailable log must not block
            // access to appointment or patient-history information.
            this.logger.error(
              `Doctor activity could not be recorded (action=${entry.action}, doctor=${auth.doctorId}, request=${request.id}).`,
              undefined,
              'DoctorActivityInterceptor',
            );
          }
        }
        return result;
      }),
    );
  }
}
