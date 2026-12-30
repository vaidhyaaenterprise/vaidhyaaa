import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { FastifyRequest } from 'fastify';
import { z } from 'zod';

import {
  AppError,
  manualAppointmentCreateSchema,
  markAppointmentVisitedSchema,
  rescheduleAppointmentSchema,
  resolveAppointmentActionRequestSchema,
  updateAppointmentPatientNameSchema,
  updateAppointmentStatusSchema,
  uuidSchema,
  type AuthContext,
} from '@vaidya/shared';

import { ClinicScoped } from '../../common/decorators/clinic-scoped.decorator';
import { RequestPreflight } from '../../common/decorators/request-preflight.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AUTH_CONTEXT_KEY, getAuthContext } from '../../common/guards/auth.guard';
import { DoctorOwnershipGuard } from '../../common/guards/doctor-ownership.guard';
import { SLOT_DATE_ERROR, slotDateSchema } from '../slots/slot-input';

import { AppointmentAdminService } from './appointment-admin.service';
import { AppointmentLifecycleService } from './appointment-lifecycle.service';
import { AppointmentsService } from './appointments.service';

const clinicAnalyticsQuerySchema = z
  .object({
    doctor_id: z.string().uuid().optional(),
    from: z.string().optional(),
    to: z.string().optional(),
  })
  .strict();

const availableSlotQuerySchema = z.object({
  date: slotDateSchema,
  doctor_id: uuidSchema,
  clinic_service_id: uuidSchema,
});

function parseAvailableSlotQuery(query: unknown) {
  const parsed = availableSlotQuerySchema.safeParse(query);
  if (parsed.success) return parsed.data;
  const field = parsed.error.issues[0]?.path[0];
  switch (field) {
    case 'date':
      throw new AppError('VALIDATION_ERROR', SLOT_DATE_ERROR, { field, reason: 'invalid_date' });
    case 'doctor_id':
    case 'clinic_service_id':
      throw new AppError('VALIDATION_ERROR', `${field} must be a valid UUID.`, { field });
    default:
      throw new AppError(
        'VALIDATION_ERROR',
        'doctor_id, clinic_service_id, and date are required query params.',
      );
  }
}

function validateAvailableSlotQuery(request: FastifyRequest) {
  parseAvailableSlotQuery(request.query);
  return null;
}

function appointmentDoctorId(auth: AuthContext, clinicId: string): string | undefined {
  if (auth.clinicRole !== 'doctor') return undefined;
  if (!auth.doctorId || auth.clinicId !== clinicId) {
    throw new AppError('FORBIDDEN', 'A doctor profile for this clinic is required.');
  }
  return auth.doctorId;
}

@Controller('clinics/:clinicId/appointments')
@ClinicScoped()
export class AppointmentsController {
  constructor(
    @Inject(AppointmentsService) private readonly appointmentsService: AppointmentsService,
    @Inject(AppointmentLifecycleService)
    private readonly appointmentLifecycleService: AppointmentLifecycleService,
    @Inject(AppointmentAdminService)
    private readonly appointmentAdminService: AppointmentAdminService,
  ) {}

  @Get()
  @Roles('clinic_admin', 'doctor')
  async listAppointments(
    @Param('clinicId') clinicId: string,
    @Query('status') status: string | undefined,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
    @Query('date') date?: string,
  ) {
    const doctorId = appointmentDoctorId(getAuthContext(request), clinicId);
    const statuses = status
      ?.split(',')
      .map((value) => value.trim())
      .filter(Boolean);
    const appointments = await this.appointmentsService.listAppointments({
      clinicId,
      ...(doctorId ? { doctorId } : {}),
      ...(statuses?.length ? { status: statuses } : {}),
      ...(date !== undefined ? { date } : {}),
    });
    return { appointments };
  }

  @Get('dashboard')
  @Roles('clinic_admin', 'doctor')
  async getDashboardAppointments(
    @Param('clinicId') clinicId: string,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const doctorId = appointmentDoctorId(getAuthContext(request), clinicId);
    return this.appointmentsService.getDashboardAppointments({
      clinicId,
      ...(doctorId ? { doctorId } : {}),
    });
  }

  @Get('analytics')
  @Roles('doctor')
  async getDoctorAnalytics(
    @Param('clinicId') clinicId: string,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const auth = getAuthContext(request);
    if (auth.clinicRole !== 'doctor' || auth.clinicId !== clinicId || !auth.doctorId) {
      throw new AppError('FORBIDDEN', 'A doctor profile for this clinic is required.');
    }
    const analytics = await this.appointmentsService.getDoctorAnalytics({
      clinicId,
      doctorId: auth.doctorId,
    });
    return { analytics };
  }

  @Get('admin-analytics')
  @Roles('clinic_admin')
  async getClinicAnalytics(
    @Param('clinicId') clinicId: string,
    @Query() query: unknown,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const auth = getAuthContext(request);
    if (auth.clinicRole !== 'clinic_admin' || auth.clinicId !== clinicId) {
      throw new AppError('FORBIDDEN', 'An administrator for this clinic is required.');
    }
    const parsed = clinicAnalyticsQuerySchema.safeParse(query);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Invalid clinic analytics filters.');
    }
    return this.appointmentsService.getClinicAnalytics({
      clinicId,
      ...(parsed.data.doctor_id ? { doctorId: parsed.data.doctor_id } : {}),
      ...(parsed.data.from ? { from: parsed.data.from } : {}),
      ...(parsed.data.to ? { to: parsed.data.to } : {}),
    });
  }

  @Get('action-requests')
  @Roles('clinic_admin')
  async listActionRequests(
    @Param('clinicId') clinicId: string,
    @Query('include_missed') includeMissed?: string,
  ) {
    const action_requests = await this.appointmentsService.listActionRequests(
      clinicId,
      includeMissed === 'true',
    );
    return { action_requests };
  }

  @Get('activity')
  @Roles('clinic_admin')
  async listAppointmentActivity(@Param('clinicId') clinicId: string) {
    const activities = await this.appointmentsService.listAppointmentActivities(clinicId);
    return { activities };
  }

  @Get('available-slots')
  @Roles('clinic_admin', 'doctor')
  @RequestPreflight(validateAvailableSlotQuery)
  async listAvailableSlots(
    @Param('clinicId') clinicId: string,
    @Query() query: unknown,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const {
      date,
      doctor_id: doctorId,
      clinic_service_id: clinicServiceId,
    } = parseAvailableSlotQuery(query);
    const auth = getAuthContext(request);
    if (auth.clinicRole === 'doctor' && auth.doctorId && auth.doctorId !== doctorId) {
      throw new AppError('FORBIDDEN', 'Doctors may only fetch slots for themselves.');
    }

    const slots = await this.appointmentsService.listAvailableSlots({
      clinicId,
      doctorId,
      clinicServiceId,
      date,
    });

    return { slots };
  }

  @Post()
  @Roles('clinic_admin')
  async createManualAppointment(
    @Param('clinicId') clinicId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const parsed = manualAppointmentCreateSchema.safeParse(body);
    if (!parsed.success) {
      const phoneIssue = parsed.error.issues.find((issue) => issue.path[0] === 'patient_phone');
      throw new AppError(
        'VALIDATION_ERROR',
        phoneIssue?.message ?? 'Invalid manual appointment payload.',
      );
    }
    const auth = getAuthContext(request);
    const appointment = await this.appointmentAdminService.createManualAppointment(
      clinicId,
      parsed.data,
      auth.userId,
    );
    return { appointment };
  }

  @Patch('action-requests/:actionRequestId')
  @Roles('clinic_admin')
  async resolveActionRequest(
    @Param('clinicId') clinicId: string,
    @Param('actionRequestId') actionRequestId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const parsed = resolveAppointmentActionRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Invalid action request resolution payload.');
    }
    const auth = getAuthContext(request);
    return this.appointmentAdminService.resolveActionRequest({
      clinicId,
      actionRequestId,
      body: parsed.data,
      actorUserId: auth.userId,
    });
  }

  @Get(':appointmentId')
  @Roles('clinic_admin', 'doctor')
  @UseGuards(DoctorOwnershipGuard)
  async getAppointment(
    @Param('clinicId') clinicId: string,
    @Param('appointmentId') appointmentId: string,
  ) {
    const appointment = await this.appointmentsService.getAppointment(clinicId, appointmentId);
    return { appointment };
  }

  @Patch(':appointmentId/confirm')
  @Roles('clinic_admin')
  async confirmAppointment(
    @Param('clinicId') clinicId: string,
    @Param('appointmentId') appointmentId: string,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const auth = getAuthContext(request);
    const appointment = await this.appointmentLifecycleService.confirmAppointment({
      clinicId,
      appointmentId,
      actorUserId: auth.userId,
    });
    return { appointment };
  }

  @Patch(':appointmentId/cancel')
  @Roles('clinic_admin')
  async cancelAppointment(
    @Param('clinicId') clinicId: string,
    @Param('appointmentId') appointmentId: string,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const auth = getAuthContext(request);
    const appointment = await this.appointmentLifecycleService.cancelAppointment({
      clinicId,
      appointmentId,
      actorUserId: auth.userId,
    });
    return { appointment };
  }

  @Patch(':appointmentId/patient-name')
  @Roles('clinic_admin')
  async updatePatientName(
    @Param('clinicId') clinicId: string,
    @Param('appointmentId') appointmentId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const parsed = updateAppointmentPatientNameSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Patient name must contain 2 to 120 characters.');
    }
    const auth = getAuthContext(request);
    return this.appointmentAdminService.updatePatientName({
      clinicId,
      appointmentId,
      patientName: parsed.data.patient_name,
      actorUserId: auth.userId,
    });
  }

  @Patch(':appointmentId/status')
  @Roles('clinic_admin', 'doctor')
  @UseGuards(DoctorOwnershipGuard)
  async updateAppointmentStatus(
    @Param('clinicId') clinicId: string,
    @Param('appointmentId') appointmentId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const parsed = updateAppointmentStatusSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Choose confirmed, cancelled, no show, or visited. Only appointment status can be changed.',
      );
    }
    const auth = getAuthContext(request);
    return this.appointmentAdminService.correctStatus({
      clinicId,
      appointmentId,
      status: parsed.data.status,
      actorUserId: auth.userId,
      ...(auth.clinicRole === 'clinic_admin' || auth.clinicRole === 'doctor'
        ? { actorClinicRole: auth.clinicRole }
        : {}),
      ...(auth.clinicRole === 'doctor' && auth.doctorId ? { actorDoctorId: auth.doctorId } : {}),
    });
  }

  @Patch(':appointmentId/reschedule')
  @Roles('clinic_admin')
  async rescheduleAppointment(
    @Param('clinicId') clinicId: string,
    @Param('appointmentId') appointmentId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const parsed = rescheduleAppointmentSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Invalid appointment reschedule payload.');
    }
    const auth = getAuthContext(request);
    const appointment = await this.appointmentLifecycleService.rescheduleAppointmentTime({
      clinicId,
      appointmentId,
      newSlotId: parsed.data.new_slot_id,
      actorUserId: auth.userId,
      ...(parsed.data.reason ? { reason: parsed.data.reason } : {}),
    });
    return { appointment };
  }

  @Patch(':appointmentId/mark-visited')
  @Roles('clinic_admin', 'doctor')
  @UseGuards(DoctorOwnershipGuard)
  async markVisited(
    @Param('clinicId') clinicId: string,
    @Param('appointmentId') appointmentId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const parsed = markAppointmentVisitedSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Invalid mark-visited payload.');
    }
    const auth = getAuthContext(request);
    return this.appointmentAdminService.markVisited({
      clinicId,
      appointmentId,
      visitReason: parsed.data.visit_reason,
      ...(parsed.data.examination_notes !== undefined
        ? { examinationNotes: parsed.data.examination_notes }
        : {}),
      ...(parsed.data.diagnosis !== undefined ? { diagnosis: parsed.data.diagnosis } : {}),
      ...(parsed.data.advice !== undefined ? { advice: parsed.data.advice } : {}),
      actorUserId: auth.userId,
      ...(auth.clinicRole === 'clinic_admin' || auth.clinicRole === 'doctor'
        ? { actorClinicRole: auth.clinicRole }
        : {}),
      ...(auth.clinicRole === 'doctor' && auth.doctorId ? { actorDoctorId: auth.doctorId } : {}),
    });
  }
}
