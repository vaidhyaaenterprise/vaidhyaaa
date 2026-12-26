import { Inject, Injectable, Logger } from '@nestjs/common';
import { createRepositories, type DatabaseConnection, type Repositories } from '@vaidya/db';
import {
  ADAPTER_TOKENS,
  AppError,
  isValidPhoneVerificationNumber,
  PHONE_VERIFICATION_VALIDATION_MESSAGE,
  type AuthContext,
  type MessagingProvider,
} from '@vaidya/shared';
import type { ApiEnv } from '@vaidya/config';
import { DATABASE_CONNECTION } from '../database/database.module';
import { API_ENV } from '../../config/api-config.module';
import { generateOtp, hashAccountOtp, matchesOtpHash } from '../../common/crypto/otp';
import { normalizeWhatsAppRecipient } from '../../common/adapters/whatsapp-message-templates';
import {
  isDefiniteOtpDeliveryFailure,
  isWhatsAppRecipientRejected,
  sendWhatsAppOtp,
} from './otp-delivery';

@Injectable()
export class PhoneVerificationService {
  private readonly repos: Repositories;
  private readonly logger = new Logger(PhoneVerificationService.name);
  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(API_ENV) private readonly env: ApiEnv,
    @Inject(ADAPTER_TOKENS.MessagingProvider) private readonly messaging: MessagingProvider,
  ) {
    this.repos = createRepositories(connection.db);
  }

  async request(auth: AuthContext, rawPhone: string) {
    const [user] = await this.repos.auth.findUserById(auth.userId);
    if (!user?.active) throw new AppError('UNAUTHORIZED', 'An active account is required.');
    if (!isValidPhoneVerificationNumber(rawPhone, this.env.WHATSAPP_DEFAULT_COUNTRY_CODE)) {
      throw new AppError('VALIDATION_ERROR', PHONE_VERIFICATION_VALIDATION_MESSAGE);
    }
    if (!this.env.EVOLUTION_ENABLED)
      throw new AppError('PROVIDER_FAILURE', 'WhatsApp messaging is not enabled.', {
        channel: 'whatsapp',
        provider: 'evolution',
        reason: 'provider_disabled',
      });
    const phone = `+${normalizeWhatsAppRecipient(rawPhone, this.env.WHATSAPP_DEFAULT_COUNTRY_CODE)}`;
    const otp = generateOtp(6);
    const purpose = `phone_verify:${auth.userId}`;
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    const result = await this.repos.auth.issueBoundOtpChallenge({
      identifier: phone,
      purpose,
      otpHash: hashAccountOtp(otp, this.env.JWT_SECRET, user, `phone-verification:${phone}`),
      expiresAt,
    });
    if (result.retryAfterMs > 0)
      throw new AppError('RATE_LIMITED', 'Please wait a minute before requesting another code.');
    if (!result.challenge)
      throw new AppError('INTERNAL_ERROR', 'Could not create a phone verification code.');
    try {
      await sendWhatsAppOtp(this.messaging, phone, otp, 'phone verification');
    } catch (error) {
      if (isDefiniteOtpDeliveryFailure(error)) {
        try {
          await this.repos.auth.invalidateOtpChallenge(result.challenge.id, purpose);
        } catch {
          this.logger.warn('A rejected phone verification code could not be invalidated.');
        }
      }
      if (isWhatsAppRecipientRejected(error)) {
        throw new AppError(
          'VALIDATION_ERROR',
          'That number could not be verified on WhatsApp. Check the number and try again.',
        );
      }
      throw error;
    }
    return { challenge_id: result.challenge.id, expires_at: expiresAt.toISOString() };
  }

  async verify(auth: AuthContext, input: { challenge_id: string; otp: string }) {
    const purpose = `phone_verify:${auth.userId}`;
    const [challenge] = await this.repos.auth.findActiveOtpChallenge(input.challenge_id);
    if (!challenge || challenge.purpose !== purpose)
      throw new AppError('VALIDATION_ERROR', 'Invalid or expired phone verification code.');
    const [user] = await this.repos.auth.findUserById(auth.userId);
    if (!user?.active)
      throw new AppError('VALIDATION_ERROR', 'Invalid or expired phone verification code.');
    const otpHash = hashAccountOtp(
      input.otp,
      this.env.JWT_SECRET,
      user,
      `phone-verification:${challenge.identifier}`,
    );
    if (!matchesOtpHash(otpHash, challenge.otpHash)) {
      await this.repos.auth.rejectOtpChallengeAttempt(challenge.id, purpose);
      throw new AppError('VALIDATION_ERROR', 'Invalid phone verification code. Please try again.');
    }
    const updated = await this.repos.auth.consumePhoneChallenge({
      challengeId: challenge.id,
      userId: auth.userId,
      purpose,
      phone: challenge.identifier,
      otpHash,
      sessionVersion: user.sessionVersion ?? 0,
      otpFactorVersion: user.otpFactorVersion ?? 0,
      ...(auth.clinicRole === 'doctor' && auth.clinicId ? { doctorClinicId: auth.clinicId } : {}),
    });
    if (!updated)
      throw new AppError('VALIDATION_ERROR', 'Invalid or expired phone verification code.');
    return { verified: true as const, phone: updated.phone };
  }
}
