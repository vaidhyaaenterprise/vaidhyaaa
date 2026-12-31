import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { FastifyRequest } from 'fastify';

import {
  AppError,
  clinicProfilePatchSchema,
  clinicSettingsPatchSchema,
  type AgentNumberStatus,
  type AuthContext,
} from '@vaidya/shared';

import { deriveLoginNumber } from '../../common/crypto/password';
import { ClinicAdmin } from '../../common/decorators/platform-admin.decorator';
import { ClinicScoped } from '../../common/decorators/clinic-scoped.decorator';
import { AUTH_CONTEXT_KEY, getAuthContext } from '../../common/guards/auth.guard';
import {
  createClinicUserLoginSchema,
  inviteClinicUserSchema,
  updateClinicUserLoginSchema,
} from '../platform/platform.schemas';

import { ClinicSettingsService } from './clinic-settings.service';
import { ClinicAgentNumberService } from './clinic-agent-number.service';
import { ClinicAgentDeploymentService } from './clinic-agent-deployment.service';
import { ClinicUsersService } from './clinic-users.service';

function mapSettingsResponse(
  settings: {
    clinicId: string;
    agentEnabled: boolean;
    answeringMode: string;
    fallbackPhone: string | null;
    overflowAfterRings: number | null;
    bookingMode: string;
    maxConcurrentCalls: number;
    recordingRetentionDays: number;
    transcriptRetentionDays: number;
    notifyStaffOnPendingAppointment: boolean;
    pendingAppointmentNotificationChannel: string | null;
    allowDoctorServiceEdit: boolean;
    allowPatientAutoCancel: boolean;
  },
  agentNumber: AgentNumberStatus,
  bookingRulesConfirmed: boolean,
) {
  return {
    clinic_id: settings.clinicId,
    agent_enabled: settings.agentEnabled,
    ...agentNumber,
    booking_rules_confirmed: bookingRulesConfirmed,
    answering_mode: settings.answeringMode,
    fallback_phone: settings.fallbackPhone,
    overflow_after_rings: settings.overflowAfterRings,
    booking_mode: settings.bookingMode,
    max_concurrent_calls: settings.maxConcurrentCalls,
    recording_retention_days: settings.recordingRetentionDays,
    transcript_retention_days: settings.transcriptRetentionDays,
    notify_staff_on_pending_appointment: settings.notifyStaffOnPendingAppointment,
    pending_appointment_notification_channel: settings.pendingAppointmentNotificationChannel,
    allow_doctor_service_edit: settings.allowDoctorServiceEdit,
    allow_patient_auto_cancel: settings.allowPatientAutoCancel,
  };
}

function mapClinicProfileResponse(
  profile: Awaited<ReturnType<ClinicSettingsService['getClinicProfile']>>,
) {
  return {
    name: profile.name,
    clinic_unique_number: profile.uniqueNumber,
    primary_phone: profile.primaryPhone,
    address_line1: profile.addressLine1,
    address_line2: profile.addressLine2,
    city: profile.city,
    state: profile.state,
    postal_code: profile.postalCode,
    country: profile.country,
    timezone: profile.timezone,
  };
}

function mapClinicUserRows(rows: Awaited<ReturnType<ClinicUsersService['listUsers']>>['users']) {
  return rows.map((row) => ({
    id: row.membership.id,
    clinic_id: row.membership.clinicId,
    user_id: row.membership.userId,
    role: row.membership.role,
    doctor_id: row.membership.doctorId,
    notification_phone: row.membership.notificationPhone,
    active: row.membership.active,
    doctor:
      row.membership.role === 'doctor'
        ? {
            qualification: row.doctorQualification,
            service_name: row.doctorServiceName,
          }
        : null,
    user: {
      id: row.user.id,
      name: row.user.name,
      email: row.user.email,
      phone: row.user.phone,
      username: row.user.username ?? null,
      active: row.user.active,
    },
  }));
}

function resolveClinicIdFromLegacyRequest(
  request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
): string {
  const auth = getAuthContext(request);

  // Legacy routes have no :clinicId parameter for RBAC to compare. Trust only
  // the clinic context already resolved by authentication; never read a raw
  // request header here. Platform operators without a resolved clinic must use
  // the canonical /clinics/:clinicId/users routes.
  if (auth.clinicId) {
    return auth.clinicId;
  }
  throw new AppError('FORBIDDEN', 'Clinic context is required.');
}

@Controller('clinics/:clinicId/profile')
@ClinicScoped()
export class ClinicProfileController {
  constructor(
    @Inject(ClinicSettingsService) private readonly settingsService: ClinicSettingsService,
  ) {}

  @Get()
  async getProfile(@Param('clinicId') clinicId: string) {
    const profile = await this.settingsService.getClinicProfile(clinicId);
    return { clinic: mapClinicProfileResponse(profile) };
  }

  @Patch()
  @ClinicAdmin()
  async patchProfile(
    @Param('clinicId') clinicId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const parsed = clinicProfilePatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', parsed.error.issues[0]!.message, {
        fields: parsed.error.issues,
      });
    }

    const auth = getAuthContext(request);
    const profile = await this.settingsService.patchClinicProfile(
      clinicId,
      parsed.data,
      auth.userId,
    );
    return { clinic: mapClinicProfileResponse(profile) };
  }
}

@Controller('clinics/:clinicId/settings')
@ClinicScoped()
export class ClinicSettingsController {
  constructor(
    @Inject(ClinicSettingsService) private readonly settingsService: ClinicSettingsService,
    @Inject(ClinicAgentNumberService) private readonly agentNumbers: ClinicAgentNumberService,
    @Inject(ClinicAgentDeploymentService) private readonly agentDeployment: ClinicAgentDeploymentService,
  ) {}

  private async agentUsageResponse(clinicId: string, includeUsage: boolean) {
    if (includeUsage) {
      try {
        const usage = await this.agentDeployment.getVoiceUsageSnapshot(clinicId);
        return { agent_usage: usage, agent_limit_reached: usage?.agent_limit_reached ?? false };
      } catch {
        // Settings and the switch are still useful when the optional usage read fails.
      }
    }
    return { agent_limit_reached: await this.settingsService.getAgentLimitReached(clinicId) };
  }

  private async settingsResponse(
    settings: Awaited<ReturnType<ClinicSettingsService['getSettings']>>,
    includeUsage = false,
  ) {
    const [agentNumber, guide, usage] = await Promise.all([
      this.agentNumbers.status(settings),
      this.settingsService.getSetupGuide(settings.clinicId),
      this.agentUsageResponse(settings.clinicId, includeUsage),
    ]);
    return {
      settings: {
        ...mapSettingsResponse(settings, agentNumber, guide.bookingRulesConfirmed),
        setup_completed_once: guide.completedOnce,
        ...usage,
      },
    };
  }

  @Get()
  @ClinicAdmin()
  async getSettings(
    @Param('clinicId') clinicId: string,
    @Query('include_agent_usage') includeAgentUsage?: string,
  ) {
    const settings = await this.settingsService.getSettings(clinicId);
    return this.settingsResponse(settings, includeAgentUsage === 'true');
  }

  @Post('agent-number-request')
  @ClinicAdmin()
  @HttpCode(200)
  async requestAgentNumber(@Param('clinicId') clinicId: string, @Req() request: FastifyRequest) {
    const settings = await this.agentNumbers.request(clinicId, getAuthContext(request).userId);
    return this.settingsResponse(settings);
  }

  @Patch()
  @ClinicAdmin()
  async patchSettings(
    @Param('clinicId') clinicId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const parsed = clinicSettingsPatchSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Invalid clinic settings payload.', {
        fields: parsed.error.issues,
      });
    }

    const auth = getAuthContext(request);
    const settings = await this.settingsService.patchSettings(clinicId, parsed.data, auth.userId);
    return this.settingsResponse(settings);
  }
}

@Controller('clinics/:clinicId/setup-guide')
@ClinicScoped()
export class ClinicSetupGuideController {
  constructor(
    @Inject(ClinicSettingsService) private readonly settingsService: ClinicSettingsService,
  ) {}

  @Get()
  @ClinicAdmin()
  async getSetupGuide(@Param('clinicId') clinicId: string) {
    const result = await this.settingsService.getSetupGuide(clinicId);
    return {
      setup_guide: {
        completed_once: result.completedOnce,
        booking_rules_confirmed: result.bookingRulesConfirmed,
      },
    };
  }

  @Post()
  @HttpCode(200)
  @ClinicAdmin()
  async completeSetupGuide(
    @Param('clinicId') clinicId: string,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const auth = getAuthContext(request);
    const result = await this.settingsService.completeSetupGuide(clinicId, auth.userId);
    return {
      setup_guide: {
        completed_once: result.completedOnce,
        booking_rules_confirmed: result.bookingRulesConfirmed,
      },
    };
  }
}

@Controller('clinics/:clinicId/users')
@ClinicScoped()
export class ClinicUsersController {
  constructor(
    @Inject(ClinicUsersService) private readonly clinicUsersService: ClinicUsersService,
  ) {}

  @Get()
  @ClinicAdmin()
  async listUsers(@Param('clinicId') clinicId: string) {
    const result = await this.clinicUsersService.listUsers(clinicId);
    return {
      users: mapClinicUserRows(result.users),
      clinic_login_number: String(result.clinicLoginNumber ?? deriveLoginNumber(clinicId)),
      doctor_login_limit: result.doctorLoginLimit,
    };
  }

  @Post('invite')
  @ClinicAdmin()
  async inviteUser(
    @Param('clinicId') clinicId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const parsed = inviteClinicUserSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Invalid clinic user invite payload.');
    }

    const auth = getAuthContext(request);
    const result = await this.clinicUsersService.inviteUser(clinicId, parsed.data, auth.userId);
    return {
      user: result.user,
      membership: result.membership,
    };
  }

  @Post()
  @ClinicAdmin()
  async createLogin(
    @Param('clinicId') clinicId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const parsed = createClinicUserLoginSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Invalid clinic user login payload.');
    }

    const auth = getAuthContext(request);
    const result = await this.clinicUsersService.createLogin(clinicId, parsed.data, auth.userId);
    return {
      user: {
        id: result.user.id,
        name: result.user.name,
        phone: result.user.phone,
        username: result.user.username,
        active: result.user.active,
      },
      notification_phone: result.membership.notificationPhone,
      membership: result.membership,
    };
  }

  @Patch(':clinicUserId')
  @ClinicAdmin()
  async updateLogin(
    @Param('clinicId') clinicId: string,
    @Param('clinicUserId') clinicUserId: string,
    @Body() body: unknown,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const parsed = updateClinicUserLoginSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Invalid clinic user credential payload.', {
        fields: parsed.error.issues,
      });
    }

    const auth = getAuthContext(request);
    const result = await this.clinicUsersService.updateLogin(
      clinicId,
      clinicUserId,
      parsed.data,
      auth.userId,
    );
    return {
      user: {
        id: result.user.id,
        name: result.user.name,
        phone: result.user.phone,
        username: result.user.username,
        active: result.user.active,
      },
      notification_phone: result.membership.notificationPhone,
      membership: result.membership,
    };
  }

  @Delete(':clinicUserId')
  @ClinicAdmin()
  async revokeLogin(
    @Param('clinicId') clinicId: string,
    @Param('clinicUserId') clinicUserId: string,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const auth = getAuthContext(request);
    const result = await this.clinicUsersService.revokeLogin(clinicId, clinicUserId, auth.userId);
    return {
      deleted: true,
      revoked: true,
      clinic_user_id: result.membership.id,
      credentials_revoked: result.credentialsRevoked,
    };
  }

  @Post(':clinicUserId/disable')
  @ClinicAdmin()
  async disableUser(
    @Param('clinicId') clinicId: string,
    @Param('clinicUserId') clinicUserId: string,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const auth = getAuthContext(request);
    const membership = await this.clinicUsersService.setMembershipActive(
      clinicId,
      clinicUserId,
      false,
      auth.userId,
    );
    return { membership };
  }

  @Post(':clinicUserId/enable')
  @ClinicAdmin()
  async enableUser(
    @Param('clinicId') clinicId: string,
    @Param('clinicUserId') clinicUserId: string,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const auth = getAuthContext(request);
    const membership = await this.clinicUsersService.setMembershipActive(
      clinicId,
      clinicUserId,
      true,
      auth.userId,
    );
    return { membership };
  }
}

/** @deprecated Use `/v1/clinics/:clinicId/users` — kept for backward compatibility. */
@Controller('clinic/users')
@ClinicScoped()
export class ClinicUsersLegacyController {
  constructor(
    @Inject(ClinicUsersService) private readonly clinicUsersService: ClinicUsersService,
  ) {}

  @Get()
  @ClinicAdmin()
  async listUsers(@Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext }) {
    const clinicId = resolveClinicIdFromLegacyRequest(request);
    const result = await this.clinicUsersService.listUsers(clinicId);
    return {
      users: mapClinicUserRows(result.users),
      clinic_login_number: String(result.clinicLoginNumber ?? deriveLoginNumber(clinicId)),
      doctor_login_limit: result.doctorLoginLimit,
    };
  }

  @Post('invite')
  @ClinicAdmin()
  async inviteUser(
    @Body() body: unknown,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const parsed = inviteClinicUserSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Invalid clinic user invite payload.');
    }
    const clinicId = resolveClinicIdFromLegacyRequest(request);
    const auth = getAuthContext(request);
    const result = await this.clinicUsersService.inviteUser(clinicId, parsed.data, auth.userId);
    return { user: result.user, membership: result.membership };
  }

  @Post(':clinicUserId/disable')
  @ClinicAdmin()
  async disableUser(
    @Param('clinicUserId') clinicUserId: string,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const clinicId = resolveClinicIdFromLegacyRequest(request);
    const auth = getAuthContext(request);
    const membership = await this.clinicUsersService.setMembershipActive(
      clinicId,
      clinicUserId,
      false,
      auth.userId,
    );
    return { membership };
  }

  @Post(':clinicUserId/enable')
  @ClinicAdmin()
  async enableUser(
    @Param('clinicUserId') clinicUserId: string,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const clinicId = resolveClinicIdFromLegacyRequest(request);
    const auth = getAuthContext(request);
    const membership = await this.clinicUsersService.setMembershipActive(
      clinicId,
      clinicUserId,
      true,
      auth.userId,
    );
    return { membership };
  }
}
