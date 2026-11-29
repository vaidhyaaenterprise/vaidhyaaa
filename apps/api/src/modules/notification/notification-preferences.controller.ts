import { Body, Controller, Get, Inject, Param, Patch, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import type { AppointmentNotificationPatch } from '@vaidya/db';
import { AppError, type AuthContext } from '@vaidya/shared';
import { z } from 'zod';

import { ClinicScoped } from '../../common/decorators/clinic-scoped.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AUTH_CONTEXT_KEY, getAuthContext } from '../../common/guards/auth.guard';
import { NotificationPreferencesService } from './notification-preferences.service';

const updatePreferencesSchema = z.object({ major_updates_opt_in: z.boolean() }).strict();
const appointmentRecipientPatchSchema = z
  .object({ clinic_admin: z.boolean().optional(), doctor: z.boolean().optional() })
  .strict()
  .refine((value) => Object.values(value).some((item) => typeof item === 'boolean'));
const appointmentNotificationPatchSchema = z
  .object({
    pending_appointment: appointmentRecipientPatchSchema.optional(),
    confirmed_appointment: appointmentRecipientPatchSchema.optional(),
    cancelled_appointment: appointmentRecipientPatchSchema.optional(),
    missed_appointment_actions: appointmentRecipientPatchSchema.optional(),
    visited_appointment: appointmentRecipientPatchSchema.optional(),
    reschedule_cancel_requests: appointmentRecipientPatchSchema.optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0);
const updateAppointmentPreferencesSchema = z
  .object({ appointment_notifications: appointmentNotificationPatchSchema })
  .strict();

@Controller('clinics/:clinicId/notification-preferences')
@ClinicScoped()
@Roles('clinic_admin', 'doctor')
export class NotificationPreferencesController {
  constructor(
    @Inject(NotificationPreferencesService)
    private readonly preferences: NotificationPreferencesService,
  ) {}

  @Get()
  get(
    @Param('clinicId') clinicId: string,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    return this.preferences.get(clinicId, getAuthContext(request));
  }

  @Patch()
  update(
    @Param('clinicId') clinicId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const parsed = updatePreferencesSchema.safeParse(body);
    if (!parsed.success)
      throw new AppError('VALIDATION_ERROR', 'Choose whether to receive major app updates.');
    return this.preferences.update(
      clinicId,
      getAuthContext(request),
      parsed.data.major_updates_opt_in,
    );
  }

  @Get('appointments')
  @Roles('clinic_admin')
  getAppointmentPreferences(
    @Param('clinicId') clinicId: string,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    return this.preferences.getAppointmentPreferences(clinicId, getAuthContext(request));
  }

  @Patch('appointments')
  @Roles('clinic_admin')
  updateAppointmentPreferences(
    @Param('clinicId') clinicId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const parsed = updateAppointmentPreferencesSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Choose at least one admin or doctor appointment notification setting.',
      );
    }
    return this.preferences.updateAppointmentPreferences(
      clinicId,
      getAuthContext(request),
      parsed.data.appointment_notifications as AppointmentNotificationPatch,
    );
  }
}
