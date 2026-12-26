import { Body, Controller, Inject, Post, Req } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { AppError, PHONE_VERIFICATION_VALIDATION_MESSAGE, type AuthContext } from '@vaidya/shared';
import { z } from 'zod';
import { AUTH_CONTEXT_KEY, getAuthContext } from '../../common/guards/auth.guard';
import { PhoneVerificationService } from './phone-verification.service';

const requestSchema = z.object({ phone: z.string().trim().min(1).max(64) }).strict();
const verifySchema = z
  .object({ challenge_id: z.string().uuid(), otp: z.string().regex(/^\d{6}$/) })
  .strict();

@Controller('auth/phone')
export class PhoneVerificationController {
  constructor(
    @Inject(PhoneVerificationService) private readonly phones: PhoneVerificationService,
  ) {}
  @Post('request')
  request(
    @Body() body: unknown,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success)
      throw new AppError('VALIDATION_ERROR', PHONE_VERIFICATION_VALIDATION_MESSAGE);
    return this.phones.request(getAuthContext(request), parsed.data.phone);
  }
  @Post('verify')
  verify(
    @Body() body: unknown,
    @Req() request: FastifyRequest & { [AUTH_CONTEXT_KEY]?: AuthContext },
  ) {
    const parsed = verifySchema.safeParse(body);
    if (!parsed.success)
      throw new AppError('VALIDATION_ERROR', 'Enter the 6-digit code sent to your phone.');
    return this.phones.verify(getAuthContext(request), parsed.data);
  }
}
