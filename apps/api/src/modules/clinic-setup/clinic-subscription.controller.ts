import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Req,
} from '@nestjs/common';
import type { FastifyRequest } from 'fastify';

import {
  AppError,
  clinicSubscriptionUpgradeRequestSchema,
  replaceClinicLanguagesSchema,
} from '@vaidya/shared';

import { ClinicAdmin } from '../../common/decorators/platform-admin.decorator';
import { ClinicScoped } from '../../common/decorators/clinic-scoped.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { getAuthContext } from '../../common/guards/auth.guard';

import { ClinicSubscriptionService } from './clinic-subscription.service';
import { ClinicAgentDeploymentService } from './clinic-agent-deployment.service';

@Controller('clinics/:clinicId')
@ClinicScoped()
export class ClinicSubscriptionController {
  constructor(
    @Inject(ClinicSubscriptionService)
    private readonly subscriptionService: ClinicSubscriptionService,
    @Inject(ClinicAgentDeploymentService)
    private readonly agentDeployment: ClinicAgentDeploymentService,
  ) {}

  @Get('subscription')
  @Roles('clinic_admin', 'doctor')
  async getSubscription(@Param('clinicId') clinicId: string) {
    const subscription = await this.subscriptionService.getSubscription(clinicId);
    return { subscription };
  }

  @Post('subscription/upgrade-request')
  @Roles('clinic_admin')
  @HttpCode(202)
  async requestSubscriptionUpgrade(
    @Param('clinicId') clinicId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest,
  ) {
    const auth = getAuthContext(request);
    if (auth.clinicId !== clinicId) {
      throw new AppError('FORBIDDEN', 'Clinic access denied.');
    }
    const parsed = clinicSubscriptionUpgradeRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Enter the plan you want to request and try again.');
    }
    return this.subscriptionService.requestUpgrade(clinicId, auth.userId, parsed.data);
  }

  @Get('usage/current-month')
  @Roles('clinic_admin', 'doctor')
  async getCurrentMonthUsage(@Param('clinicId') clinicId: string) {
    const usage = await this.subscriptionService.getCurrentMonthUsage(clinicId);
    return { usage };
  }

  @Get('usage/today')
  @ClinicAdmin()
  @Header('Cache-Control', 'private, no-store')
  async getTodayVoiceUsage(@Param('clinicId') clinicId: string) {
    const usage = await this.agentDeployment.getVoiceUsageSnapshot(clinicId);
    return { usage };
  }

  @Get('languages')
  @Roles('clinic_admin', 'doctor')
  async getClinicLanguages(@Param('clinicId') clinicId: string) {
    const languages = await this.subscriptionService.getClinicLanguages(clinicId);
    return { languages };
  }

  @Put('languages')
  @ClinicAdmin()
  async replaceClinicLanguages(
    @Param('clinicId') clinicId: string,
    @Body() body: unknown,
  ) {
    const parsed = replaceClinicLanguagesSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Invalid clinic languages payload.');
    }
    const languages = await this.subscriptionService.replaceClinicLanguages(clinicId, parsed.data);
    return { languages };
  }
}

@Controller('languages')
export class SupportedLanguagesController {
  constructor(
    @Inject(ClinicSubscriptionService)
    private readonly subscriptionService: ClinicSubscriptionService,
  ) {}

  @Get()
  async listSupportedLanguages() {
    const languages = await this.subscriptionService.listSupportedLanguages();
    return { languages };
  }
}
