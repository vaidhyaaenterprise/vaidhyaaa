import { Body, Controller, Get, Inject, Param, Post, Query, Req } from '@nestjs/common';
import { type AuthContext } from '@vaidya/shared';
import { type FastifyRequest } from 'fastify';
import { ClinicScoped } from '../../common/decorators/clinic-scoped.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AUTH_CONTEXT_KEY, getAuthContext } from '../../common/guards/auth.guard';
import { PortalActivityService } from './portal-activity.service';

type PortalRequest = FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext };

@Controller('clinics/:clinicId/activity-log')
@ClinicScoped()
@Roles('clinic_admin')
export class PortalActivityController {
  constructor(@Inject(PortalActivityService) private readonly activity: PortalActivityService) {}

  @Get()
  list(@Param('clinicId') clinicId: string, @Query() query: unknown, @Req() request: PortalRequest) {
    return this.activity.list(getAuthContext(request), clinicId, query);
  }

  @Post()
  add(@Param('clinicId') clinicId: string, @Body() body: unknown, @Req() request: PortalRequest) {
    return this.activity.addManual(getAuthContext(request), clinicId, body);
  }

  @Post('events')
  event(@Param('clinicId') clinicId: string, @Body() body: unknown, @Req() request: PortalRequest) {
    return this.activity.recordClientEvent(getAuthContext(request), clinicId, body);
  }
}
