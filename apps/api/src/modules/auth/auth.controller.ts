import { Body, Controller, HttpCode, Post, Inject, Req, SetMetadata } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';

import {
  AppError,
  changeTemporaryPasswordSchema,
  REQUEST_ID_HEADER,
  requestDoctorPasswordResetSchema,
  resetDoctorPasswordSchema,
  verifyDoctorPasswordResetCodeSchema,
} from '@vaidya/shared';
import { REQUEST_ID_CONTEXT_KEY } from '../../common/constants';

import { Public } from '../../common/decorators/public.decorator';
import { PASSWORD_LOGIN_LIMIT } from '../../common/guards/api-ip-rate-limit.guard';
import { getAuthContext } from '../../common/guards/auth.guard';
import {
  forgotPasswordSchema,
  loginWithUsernamePasswordSchema,
  registerClinicAdminSchema,
  requestOtpSchema,
  resendPasswordResetCodeSchema,
  resendVerificationCodeSchema,
  resetPasswordSchema,
  sendVerificationCodeSchema,
  verifyEmailSchema,
  verifyOtpSchema,
  verifyPasswordResetCodeSchema,
} from '../platform/platform.schemas';

import { AuthService } from './auth.service';
import { ClinicRegistrationService } from './clinic-registration.service';

const sessionActivitySchema = z.object({ idle_for_ms: z.number().int().min(0).max(60_000) });

function signInRequestId(request?: FastifyRequest): [] | [string] {
  const raw = request?.raw as { [REQUEST_ID_CONTEXT_KEY]?: string } | undefined;
  const requestId = raw?.[REQUEST_ID_CONTEXT_KEY] ?? request?.headers[REQUEST_ID_HEADER];
  return typeof requestId === 'string' && requestId.length > 0 ? [requestId] : [];
}

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(ClinicRegistrationService)
    private readonly clinicRegistrationService: ClinicRegistrationService,
  ) {}

  @Public()
  @Post('register')
  async registerClinic(@Body() body: unknown) {
    const parsed = registerClinicAdminSchema.safeParse(body);
    if (!parsed.success) {
      const fieldIssue = parsed.error.issues.find(
        (issue) =>
          issue.path[0] === 'clinic_name' ||
          (issue.path[0] === 'address_line1' && issue.code === 'too_big'),
      );
      throw new AppError(
        'VALIDATION_ERROR',
        fieldIssue?.message ?? 'Invalid clinic registration payload.',
      );
    }

    return this.clinicRegistrationService.register(parsed.data);
  }

  @Public()
  @Post('login')
  @SetMetadata(PASSWORD_LOGIN_LIMIT, true)
  async loginWithUsernamePassword(@Body() body: unknown, @Req() request?: FastifyRequest) {
    const parsed = loginWithUsernamePasswordSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Invalid login payload.');
    }

    return this.authService.loginWithUsernamePassword(
      parsed.data.username,
      parsed.data.password,
      parsed.data.role,
      ...signInRequestId(request),
    );
  }

  @Public()
  @Post('change-temporary-password')
  @SetMetadata(PASSWORD_LOGIN_LIMIT, true)
  async changeTemporaryPassword(@Body() body: unknown, @Req() request: FastifyRequest) {
    const parsed = changeTemporaryPasswordSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Enter a new password.',
      );
    }
    const { username, password, new_password } = parsed.data;
    return this.authService.loginWithUsernamePassword(
      username,
      password,
      'doctor',
      signInRequestId(request)[0],
      new_password,
    );
  }

  @Public()
  @Post('request-otp')
  async requestOtp(@Body() body: unknown) {
    const parsed = requestOtpSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Invalid OTP request payload.');
    }

    return this.authService.requestOtp(parsed.data.identifier);
  }

  @Public()
  @Post('verify-otp')
  async verifyOtp(@Body() body: unknown, @Req() request?: FastifyRequest) {
    const parsed = verifyOtpSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Invalid OTP verification payload.');
    }

    return this.authService.verifyOtp(parsed.data, ...signInRequestId(request));
  }

  @Public()
  @Post('send-verification-code')
  async sendVerificationCode(@Body() body: unknown) {
    const parsed = sendVerificationCodeSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Enter a valid email address.');
    }

    return this.authService.sendVerificationCode(parsed.data);
  }

  @Public()
  @Post('resend-verification-code')
  async resendVerificationCode(@Body() body: unknown) {
    const parsed = resendVerificationCodeSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Enter a valid email address.');
    }

    return this.authService.resendVerificationCode(parsed.data);
  }

  @Public()
  @Post('verify-email')
  async verifyEmail(@Body() body: unknown) {
    const parsed = verifyEmailSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Enter your email and 6-digit verification code.');
    }

    return this.authService.verifyEmail(parsed.data);
  }

  @Public()
  @Post('forgot-password')
  async forgotPassword(@Body() body: unknown) {
    const parsed = forgotPasswordSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Enter a valid email address.');
    }

    return this.authService.forgotPassword(parsed.data);
  }

  @Public()
  @Post('resend-password-reset-code')
  async resendPasswordResetCode(@Body() body: unknown) {
    const parsed = resendPasswordResetCodeSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Enter a valid email address.');
    }

    return this.authService.resendPasswordResetCode(parsed.data);
  }

  @Public()
  @Post('verify-password-reset-code')
  async verifyPasswordResetCode(@Body() body: unknown) {
    const parsed = verifyPasswordResetCodeSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Enter your email and 6-digit verification code.');
    }

    return this.authService.verifyPasswordResetCode(parsed.data);
  }

  @Public()
  @Post('reset-password')
  async resetPassword(@Body() body: unknown) {
    const parsed = resetPasswordSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Enter your email, code, and a new password.');
    }

    return this.authService.resetPassword(parsed.data);
  }

  @Public()
  @Post('doctor-password-reset/request')
  async requestDoctorPasswordReset(@Body() body: unknown) {
    const parsed = requestDoctorPasswordResetSchema.safeParse(body);
    if (!parsed.success)
      throw new AppError('VALIDATION_ERROR', 'Enter your doctor username or email.');
    return this.authService.requestDoctorPasswordReset(parsed.data.username);
  }

  @Public()
  @Post('doctor-password-reset/verify')
  async verifyDoctorPasswordResetCode(@Body() body: unknown) {
    const parsed = verifyDoctorPasswordResetCodeSchema.safeParse(body);
    if (!parsed.success)
      throw new AppError('VALIDATION_ERROR', 'Enter your 6-digit verification code.');
    return this.authService.verifyDoctorPasswordResetCode(parsed.data);
  }

  @Public()
  @Post('doctor-password-reset/complete')
  async resetDoctorPassword(@Body() body: unknown) {
    const parsed = resetDoctorPasswordSchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError(
        'VALIDATION_ERROR',
        parsed.error.issues[0]?.message ?? 'Enter a new password.',
      );
    }
    return this.authService.resetDoctorPassword(parsed.data);
  }

  @Post('session/activity')
  @HttpCode(200)
  async recordSessionActivity(@Body() body: unknown, @Req() request: FastifyRequest) {
    const authorization = request.headers.authorization;
    if (!authorization?.startsWith('Bearer ')) {
      throw new AppError('UNAUTHORIZED', 'Authentication is required.');
    }
    const parsed = sessionActivitySchema.safeParse(body);
    if (!parsed.success) {
      throw new AppError('VALIDATION_ERROR', 'Invalid portal activity payload.');
    }
    return this.authService.recordPortalSessionActivity(
      getAuthContext(request),
      authorization.slice('Bearer '.length),
      parsed.data.idle_for_ms,
    );
  }

  @Post('logout')
  async logout(@Req() request: FastifyRequest) {
    const authorization = request.headers.authorization;
    if (authorization?.startsWith('Bearer ')) {
      await this.authService.revokeAccessToken(authorization.slice('Bearer '.length), request.id);
    }
    return { ok: true };
  }
}
