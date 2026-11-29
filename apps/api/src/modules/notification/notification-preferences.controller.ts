import { Body, Controller, Get, Inject, Param, Patch, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { AppError, type AuthContext } from '@vaidya/shared';
import { z } from 'zod';

import { ClinicScoped } from '../../common/decorators/clinic-scoped.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AUTH_CONTEXT_KEY, getAuthContext } from '../../common/guards/auth.guard';
import { NotificationPreferencesService } from './notification-preferences.service';

const updatePreferencesSchema = z.object({ major_updates_opt_in: z.boolean() }).strict();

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
}
