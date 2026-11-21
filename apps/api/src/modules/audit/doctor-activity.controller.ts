import { Body, Controller, Get, Inject, Param, Post, Query, Req } from '@nestjs/common';
import { type AuthContext } from '@vaidya/shared';
import { type FastifyRequest } from 'fastify';
import { ClinicScoped } from '../../common/decorators/clinic-scoped.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AUTH_CONTEXT_KEY, getAuthContext } from '../../common/guards/auth.guard';
import { DoctorActivityService } from './doctor-activity.service';

type DoctorRequest = FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext };

@Controller('clinics/:clinicId/doctor-activity')
@ClinicScoped()
@Roles('doctor')
export class DoctorActivityController {
  constructor(@Inject(DoctorActivityService) private readonly activity: DoctorActivityService) {}

  @Get()
  list(@Param('clinicId') clinicId: string, @Query() query: unknown, @Req() request: DoctorRequest) {
    return this.activity.list(getAuthContext(request), clinicId, query);
  }

  @Post()
  add(@Param('clinicId') clinicId: string, @Body() body: unknown, @Req() request: DoctorRequest) {
    return this.activity.addManual(getAuthContext(request), clinicId, body);
  }

  @Post('events')
  event(@Param('clinicId') clinicId: string, @Body() body: unknown, @Req() request: DoctorRequest) {
    return this.activity.recordClientEvent(getAuthContext(request), clinicId, body);
  }
}
