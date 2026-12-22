import { Controller, Delete, Inject, Param, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';

import { ClinicScoped } from '../../common/decorators/clinic-scoped.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { getAuthContext } from '../../common/guards/auth.guard';
import { ClinicAgentDeploymentService } from './clinic-agent-deployment.service';

@Controller('clinics/:clinicId/settings/account')
@ClinicScoped()
export class ClinicAccountController {
  constructor(
    @Inject(ClinicAgentDeploymentService)
    private readonly agentDeployment: ClinicAgentDeploymentService,
  ) {}

  @Delete()
  @Roles('clinic_admin')
  async deleteClinicAccount(@Param('clinicId') clinicId: string, @Req() request: FastifyRequest) {
    await this.agentDeployment.deleteClinicAccount(clinicId, getAuthContext(request).userId);
    return { deleted: true };
  }
}
