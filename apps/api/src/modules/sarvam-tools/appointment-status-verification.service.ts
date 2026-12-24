import { createHmac } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { ApiEnv } from '@vaidya/config';
import { DatabaseService, type Repositories } from '@vaidya/db';
import { ADAPTER_TOKENS, AppError, type MessagingProvider, uuidSchema } from '@vaidya/shared';
import {
  APPOINTMENT_STATUS_OTP_PURPOSE,
  normalizeWhatsAppRecipient,
} from '../../common/adapters/whatsapp-message-templates';
import { generateOtp, matchesOtpHash } from '../../common/crypto/otp';
import { patientLookupPhoneVariants } from '../../common/verified-caller';
import { API_ENV } from '../../config/api-config.module';
import { isDefiniteOtpDeliveryFailure, sendWhatsAppOtp } from '../auth/otp-delivery';

const CODE_LIFETIME_MS = 5 * 60 * 1_000;
const CALLER_COOLDOWN_MS = 60 * 1_000;

export interface AppointmentStatusCall {
  clinicId: string;
  sessionId: string;
  callerPhone: string;
}

@Injectable()
export class AppointmentStatusVerificationService {
  constructor(
    @Inject('REPOSITORIES') private readonly repos: Repositories,
    @Inject(DatabaseService) private readonly database: DatabaseService,
    @Inject(API_ENV) private readonly env: ApiEnv,
    @Inject(ADAPTER_TOKENS.MessagingProvider) private readonly messaging: MessagingProvider,
  ) {}

  async requestCode(call: AppointmentStatusCall, phone: string) {
    const recipient = this.normalizePhone(phone);
    if (!recipient) return { error: 'invalid_phone', challengeId: '' };
    const caller = this.normalizePhone(call.callerPhone);
    if (!caller) return { error: 'verified_call_required', challengeId: '' };
    if (!this.env.EVOLUTION_ENABLED) return { error: 'verification_unavailable', challengeId: '' };

    const callerKey = this.digest('appointment-status-send', 'caller', caller);
    const recipientKey = this.digest('appointment-status-send', 'recipient', recipient);
    if (
      !(await this.database.claimApiRequest(callerKey, CALLER_COOLDOWN_MS)) ||
      !(await this.database.claimApiRequest(recipientKey, CODE_LIFETIME_MS))
    ) {
      return { error: 'verification_rate_limited', challengeId: '' };
    }

    const purpose = `appointment_status:${call.sessionId}`;
    const identifier = this.digest('appointment-status-phone', call.clinicId, purpose, recipient);
    const otp = generateOtp();
    const result = await this.repos.auth.issueBoundOtpChallenge({
      identifier,
      purpose,
      otpHash: this.digest('appointment-status-code', identifier, otp),
      expiresAt: new Date(Date.now() + CODE_LIFETIME_MS),
      cooldownMs: CODE_LIFETIME_MS,
    });
    if (result.retryAfterMs > 0) {
      return { error: 'verification_rate_limited', challengeId: '' };
    }
    if (!result.challenge) return { error: 'verification_unavailable', challengeId: '' };
    const challengeId = result.challenge.id;

    try {
      await sendWhatsAppOtp(this.messaging, recipient, otp, APPOINTMENT_STATUS_OTP_PURPOSE);
    } catch (error) {
      if (isDefiniteOtpDeliveryFailure(error)) {
        await this.repos.auth.invalidateOtpChallenge(challengeId, purpose);
        return { error: 'verification_unavailable', challengeId: '' };
      }
      // A provider timeout can still deliver the code. Keep the challenge usable
      // and let the caller check WhatsApp before trying to verify.
      if (!(error instanceof AppError) || error.details?.deliveryUncertain !== true) {
        throw error;
      }
    }
    return { error: '', challengeId };
  }

  async verifyCode(call: AppointmentStatusCall, phone: string, challengeId: string, otp: string) {
    const recipient = this.normalizePhone(phone);
    if (!recipient || !uuidSchema.safeParse(challengeId).success || !/^\d{6}$/.test(otp)) {
      return null;
    }
    const purpose = `appointment_status:${call.sessionId}`;
    const identifier = this.digest('appointment-status-phone', call.clinicId, purpose, recipient);
    const [challenge] = await this.repos.auth.findActiveOtpChallenge(challengeId);
    if (challenge?.purpose !== purpose || challenge.identifier !== identifier) return null;

    const otpHash = this.digest('appointment-status-code', identifier, otp);
    if (!matchesOtpHash(otpHash, challenge.otpHash)) {
      await this.repos.auth.rejectOtpChallengeAttempt(challengeId, purpose);
      return null;
    }
    const [consumed] = await this.repos.auth.consumeOtpChallenge(challengeId, purpose, otpHash);
    return consumed ? patientLookupPhoneVariants(recipient) : null;
  }

  private normalizePhone(phone: string) {
    if (!patientLookupPhoneVariants(phone)) return null;
    try {
      return `+${normalizeWhatsAppRecipient(phone, this.env.WHATSAPP_DEFAULT_COUNTRY_CODE)}`;
    } catch (error) {
      if (error instanceof AppError && error.code === 'VALIDATION_ERROR') return null;
      throw error;
    }
  }

  private digest(...parts: string[]) {
    return createHmac('sha256', this.env.JWT_SECRET).update(JSON.stringify(parts)).digest('hex');
  }
}
