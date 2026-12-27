import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

import { Inject, Injectable, Logger } from '@nestjs/common';
import { FastifyRequest } from 'fastify';
import { getApiLogger } from '../../common/logger/logger.service';

import { type ApiEnv } from '@vaidya/config';
import { createRepositories, DatabaseService, type Repositories } from '@vaidya/db';
import {
  AppError,
  ADAPTER_TOKENS,
  type AuthContext,
  type ClinicRole,
  type MessagingProvider,
  type PlatformRole,
  type ResetDoctorPasswordInput,
  type VerifyDoctorPasswordResetCodeInput,
} from '@vaidya/shared';

import { hashPassword, verifyPassword } from '../../common/crypto/password';
import {
  generateOtp,
  hashAccountOtp,
  hashOtp,
  matchesOtpHash,
  verifyOtp,
  type AccountOtpState,
} from '../../common/crypto/otp';
import {
  DEV_AUTH_HEADERS,
  DOCTOR_PASSWORD_RESET_PURPOSE,
} from '../../common/constants/auth.constants';
import { API_ENV } from '../../config/api-config.module';
import { DATABASE_CONNECTION } from '../../modules/database/database.module';
import { EmailService } from '../email/email.service';
import { normalizeWhatsAppRecipient } from '../../common/adapters/whatsapp-message-templates';
import { isDefiniteOtpDeliveryFailure, sendWhatsAppOtp } from './otp-delivery';
import type { DatabaseConnection, OtpPurpose } from '@vaidya/db';
import type {
  ForgotPasswordInput,
  ResetPasswordInput,
  SendVerificationCodeInput,
  VerifyEmailInput,
  VerifyOtpInput,
  VerifyPasswordResetCodeInput,
} from '../platform/platform.schemas';

const DEV_STUB_OTP = '000000';
const OTP_TTL_MS = 10 * 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_UNKNOWN_RESET_COOLDOWNS = 1024;
const PORTAL_IDLE_TIMEOUT_MS = 48 * 60 * 60 * 1000;
const PASSWORD_CHANGE_MESSAGE = 'Set a new password to finish signing in.';
const INVALID_DOCTOR_RESET_CODE =
  'Invalid or expired verification code. Request a new code if needed.';

export type MeResponse = {
  user: {
    id: string;
    name: string | null;
    email: string | null;
    phone: string | null;
    platform_role: PlatformRole | null;
    active: boolean;
  };
  clinics: Array<{
    clinic_id: string;
    role: ClinicRole;
    doctor_id: string | null;
    active: boolean;
  }>;
  session_expires_in_ms?: number;
};

type DevAuthHint = {
  userId?: string;
  clinicId?: string;
  clinicRole?: ClinicRole;
  doctorId?: string;
};

type LoginScope = { clinicId: string; clinicRole: ClinicRole };
type AccessTokenPayload = {
  sub: string;
  sessionVersion?: number;
  clinicId?: string;
  clinicRole?: ClinicRole;
} & ({ idle: true } | { idle?: false; exp: number });

@Injectable()
export class AuthService {
  private readonly repos: Repositories;
  private readonly unknownResetCooldowns = new Map<string, number>();
  private readonly emailLogger = new Logger('AuthEmail');

  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(DatabaseService) private readonly dbService: DatabaseService,
    @Inject(API_ENV) private readonly env: ApiEnv,
    @Inject(EmailService) private readonly emailService: EmailService,
    @Inject(ADAPTER_TOKENS.MessagingProvider) private readonly messaging: MessagingProvider,
  ) {
    this.repos = createRepositories(connection.db);
  }

  assertDevAuthAllowed(): void {
    if (this.env.AUTH_MODE !== 'dev') {
      throw new AppError('FORBIDDEN', 'Dev auth is not enabled.');
    }

    if (
      this.env.NODE_ENV === 'production' ||
      this.env.APP_ENV === 'production' ||
      this.env.APP_ENV === 'staging'
    ) {
      throw new AppError('FORBIDDEN', 'Dev auth is disabled in this environment.');
    }
  }

  readDevAuthHint(request: FastifyRequest): DevAuthHint {
    const headerUserId = request.headers[DEV_AUTH_HEADERS.USER_ID];
    const headerClinicId = request.headers[DEV_AUTH_HEADERS.CLINIC_ID];
    const headerRole = request.headers[DEV_AUTH_HEADERS.USER_ROLE];
    const headerDoctorId = request.headers[DEV_AUTH_HEADERS.DOCTOR_ID];

    const userId =
      (typeof headerUserId === 'string' ? headerUserId : undefined) ?? this.env.DEV_USER_ID;
    const clinicIdFromHeader =
      typeof headerClinicId === 'string' && headerClinicId.length > 0 ? headerClinicId : undefined;
    const clinicId = clinicIdFromHeader ?? this.env.DEV_CLINIC_ID;
    const rawRole =
      (typeof headerRole === 'string' ? headerRole : undefined) ??
      this.env.DEV_USER_ROLE ??
      undefined;
    const doctorId =
      (typeof headerDoctorId === 'string' ? headerDoctorId : undefined) ?? this.env.DEV_DOCTOR_ID;

    return {
      ...(userId ? { userId } : {}),
      ...(clinicId ? { clinicId } : {}),
      ...(rawRole === 'clinic_admin' || rawRole === 'doctor' ? { clinicRole: rawRole } : {}),
      ...(doctorId ? { doctorId } : {}),
    };
  }

  async resolveAuthContext(
    hint: DevAuthHint,
    session?: { tokenHash: string; version: number; idle: boolean },
  ): Promise<AuthContext> {
    if (!hint.userId) {
      throw new AppError('UNAUTHORIZED', 'User identity is required.');
    }

    const [portalSession] = session?.idle
      ? await this.repos.auth.findActivePortalSessionUser(hint.userId, session.tokenHash)
      : [];
    if (session?.idle && !portalSession) {
      throw new AppError('UNAUTHORIZED', 'Portal session expired. Please sign in again.');
    }

    const user =
      portalSession?.user ??
      (await this.repos.auth.findUserById(hint.userId, session?.tokenHash))[0];
    if (!user || !user.active || (session && (user.sessionVersion ?? 0) !== session.version)) {
      throw new AppError('UNAUTHORIZED', 'User account is inactive or not found.');
    }
    if (user.passwordChangeRequired) {
      throw new AppError('PASSWORD_CHANGE_REQUIRED', PASSWORD_CHANGE_MESSAGE);
    }

    const identity = {
      userId: user.id,
      ...(portalSession ? { sessionExpiresInMs: portalSession.expiresInMs } : {}),
    };
    const platformRole = user.platformRole as PlatformRole | null;
    if (platformRole === 'platform_admin' || platformRole === 'support') {
      return {
        ...identity,
        platformRole,
        ...(hint.clinicId ? { clinicId: hint.clinicId } : {}),
      };
    }

    const memberships = await this.repos.auth.listActiveClinicMemberships(user.id);
    if (memberships.length === 0) {
      throw new AppError('FORBIDDEN', 'User has no active clinic membership.');
    }

    const membership = memberships.find(
      (row) =>
        (!hint.clinicId || row.clinicId === hint.clinicId) &&
        (!hint.clinicRole || row.role === hint.clinicRole),
    );

    if (!membership) {
      throw new AppError('FORBIDDEN', 'Requested clinic membership was not found.');
    }
    if (!membership.active) {
      throw new AppError('FORBIDDEN', 'Clinic membership is inactive.');
    }

    const clinicRole = membership.role as ClinicRole;
    if (hint.clinicRole && hint.clinicRole !== clinicRole) {
      throw new AppError('FORBIDDEN', 'Requested clinic role does not match membership.');
    }

    const doctorId =
      clinicRole === 'doctor' ? (hint.doctorId ?? membership.doctorId ?? undefined) : undefined;

    if (clinicRole === 'doctor' && !doctorId) {
      throw new AppError('DOCTOR_NOT_OWNER', 'Doctor profile is not linked to this account.');
    }

    return {
      ...identity,
      clinicId: membership.clinicId,
      clinicRole,
      doctorId,
    };
  }

  async authenticateDevRequest(request: FastifyRequest): Promise<AuthContext> {
    this.assertDevAuthAllowed();
    const hint = this.readDevAuthHint(request);
    return this.resolveAuthContext(hint);
  }

  async authenticateBearerToken(token: string): Promise<AuthContext> {
    const payload = this.readAccessToken(token);
    return this.resolveAuthContext(
      {
        userId: payload.sub,
        ...(payload.clinicId ? { clinicId: payload.clinicId } : {}),
        ...(payload.clinicRole ? { clinicRole: payload.clinicRole } : {}),
      },
      {
        tokenHash: createHash('sha256').update(token).digest('hex'),
        version: payload.sessionVersion ?? 0,
        idle: payload.idle === true,
      },
    );
  }

  async recordPortalSessionActivity(auth: AuthContext, token: string, idleForMs: number) {
    if (auth.sessionExpiresInMs === undefined) {
      throw new AppError('UNAUTHORIZED', 'An active portal session is required.');
    }
    const expiresInMs = await this.repos.auth.extendPortalSession(
      auth.userId,
      createHash('sha256').update(token).digest('hex'),
      PORTAL_IDLE_TIMEOUT_MS - idleForMs,
    );
    if (expiresInMs === undefined) {
      throw new AppError('UNAUTHORIZED', 'Portal session expired. Please sign in again.');
    }
    return { session_expires_in_ms: expiresInMs };
  }

  async revokeAccessToken(token: string, requestId: string): Promise<void> {
    const payload = this.readAccessToken(token);
    const auth = await this.authenticateBearerToken(token);
    const tokenHash = createHash('sha256').update(token).digest('hex');
    await this.dbService.withTransaction(async (tx) => {
      const revoked =
        payload.idle === true
          ? await this.repos.auth.deletePortalSession(tokenHash, tx)
          : await this.repos.auth.revokeSession(tokenHash, new Date(payload.exp * 1000), tx);
      if (!revoked || !auth.clinicId) return;

      const attribution = { clinicId: auth.clinicId, actorUserId: auth.userId, requestId };
      if (auth.clinicRole === 'doctor' && auth.doctorId) {
        await this.repos.portalActivity.insertSignOut(
          { ...attribution, actorRole: 'doctor', doctorId: auth.doctorId },
          tx,
        );
      } else if (auth.clinicRole === 'clinic_admin') {
        await this.repos.portalActivity.insertSignOut(
          { ...attribution, actorRole: 'clinic_admin' },
          tx,
        );
      }
    });
  }

  async getMe(auth: AuthContext): Promise<MeResponse> {
    const [user] = await this.repos.auth.findUserById(auth.userId);
    if (!user) {
      throw new AppError('NOT_FOUND', 'User not found.');
    }

    const sessionExpiry =
      auth.sessionExpiresInMs === undefined
        ? {}
        : { session_expires_in_ms: auth.sessionExpiresInMs };
    if (auth.platformRole === 'platform_admin' || auth.platformRole === 'support') {
      return {
        ...sessionExpiry,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          platform_role: auth.platformRole,
          active: user.active,
        },
        clinics: [],
      };
    }

    const memberships = await this.repos.auth.listActiveClinicMemberships(user.id);
    return {
      ...sessionExpiry,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        platform_role: null,
        active: user.active,
      },
      clinics: memberships
        .filter((membership) => membership.role === auth.clinicRole)
        .map((membership) => ({
          clinic_id: membership.clinicId,
          role: membership.role as ClinicRole,
          doctor_id: membership.doctorId,
          active: membership.active,
        })),
    };
  }

  async requestOtp(identifier: string): Promise<{ challenge_id: string; expires_at: string }> {
    const [user] = await this.repos.auth.findUserByIdentifier(identifier);
    if (!user || !user.active || user.passwordChangeRequired) {
      throw new AppError('UNAUTHORIZED', 'Login is allowed only for invited users.');
    }

    const platformAccount =
      user.platformRole === 'platform_admin' || user.platformRole === 'support';
    const memberships = platformAccount
      ? []
      : await this.repos.auth.listActiveClinicMemberships(user.id);
    if (!platformAccount && memberships.length === 0) {
      throw new AppError('UNAUTHORIZED', 'Login is allowed only for invited users.');
    }

    const localStub = this.useLocalLoginOtp();
    if (!localStub && !this.env.EVOLUTION_ENABLED) {
      throw new AppError('PROVIDER_FAILURE', 'WhatsApp messaging is not enabled.', {
        channel: 'whatsapp',
        provider: 'evolution',
        reason: 'provider_disabled',
      });
    }
    const phoneInvitation =
      Boolean(user.phone) &&
      !user.phoneInviteRedeemedAt &&
      !user.email &&
      !user.passwordHash &&
      !user.passwordSalt &&
      memberships.some((membership) => Boolean(membership.invitedByUserId));
    if (!localStub && (!user.phone || (!user.phoneVerifiedAt && !phoneInvitation))) {
      throw new AppError(
        'FORBIDDEN',
        'Verify your WhatsApp number in Settings before using it to sign in.',
      );
    }
    const phone = localStub
      ? null
      : normalizeWhatsAppRecipient(user.phone ?? '', this.env.WHATSAPP_DEFAULT_COUNTRY_CODE);
    const otp = localStub ? DEV_STUB_OTP : generateOtp(6);
    const expiresAt = new Date(Date.now() + OTP_TTL_MS);
    const purpose = `login:${user.id}`;
    const { challenge, retryAfterMs } = await this.repos.auth.issueBoundOtpChallenge({
      identifier: user.id,
      purpose,
      otpHash: hashAccountOtp(otp, this.env.JWT_SECRET, user, localStub ? 'local-login' : 'login'),
      expiresAt,
    });

    if (retryAfterMs > 0)
      throw new AppError('RATE_LIMITED', 'Please wait a minute before requesting another code.');

    if (!challenge) {
      throw new AppError('INTERNAL_ERROR', 'Failed to create OTP challenge.');
    }

    if (phone) {
      try {
        await sendWhatsAppOtp(this.messaging, phone, otp, 'portal login');
      } catch (error) {
        if (isDefiniteOtpDeliveryFailure(error)) {
          try {
            await this.repos.auth.invalidateOtpChallenge(challenge.id, purpose);
          } catch {
            this.emailLogger.warn('A rejected sign-in code could not be invalidated.');
          }
        }
        throw error;
      }
    }

    return {
      challenge_id: challenge.id,
      expires_at: expiresAt.toISOString(),
    };
  }

  async verifyOtp(
    input: VerifyOtpInput,
    requestId?: string,
  ): Promise<MeResponse & { access_token: string }> {
    const [challenge] = await this.repos.auth.findActiveOtpChallenge(input.challenge_id);

    if (!challenge || challenge.purpose !== `login:${challenge.identifier}`) {
      throw new AppError('UNAUTHORIZED', 'Invalid or expired OTP.');
    }
    const [user] = await this.repos.auth.findUserById(challenge.identifier);
    if (!user || !user.active) {
      throw new AppError('UNAUTHORIZED', 'User account is inactive or not found.');
    }

    const localStub = this.useLocalLoginOtp();
    const otpHash = hashAccountOtp(
      input.otp,
      this.env.JWT_SECRET,
      user,
      localStub ? 'local-login' : 'login',
    );
    if (!matchesOtpHash(otpHash, challenge.otpHash)) {
      await this.repos.auth.rejectOtpChallengeAttempt(challenge.id, challenge.purpose);
      throw new AppError('UNAUTHORIZED', 'Invalid or expired OTP.');
    }
    const consumed = await this.repos.auth.consumeLoginChallenge({
      challengeId: challenge.id,
      userId: user.id,
      otpHash,
      sessionVersion: user.sessionVersion ?? 0,
      otpFactorVersion: user.otpFactorVersion ?? 0,
      localStub,
    });
    if (!consumed) throw new AppError('UNAUTHORIZED', 'Invalid or expired OTP.');

    const auth = await this.resolveAuthContext({
      userId: user.id,
      ...(input.clinic_id ? { clinicId: input.clinic_id } : {}),
    });

    const me = await this.getMe(auth);
    const scope =
      auth.clinicId && auth.clinicRole
        ? { clinicId: auth.clinicId, clinicRole: auth.clinicRole }
        : undefined;
    const accessToken = await this.createAccessToken(user.id, scope, consumed.session_version);
    this.logSuccessfulSignIn(user.id, requestId);
    return {
      access_token: accessToken,
      ...me,
      session_expires_in_ms: PORTAL_IDLE_TIMEOUT_MS,
    };
  }

  private useLocalLoginOtp(): boolean {
    return (
      this.env.EVOLUTION_ENABLED === false &&
      this.env.APP_ENV === 'local' &&
      this.env.NODE_ENV === 'test' &&
      !this.env.EVOLUTION_API_URL &&
      !this.env.EVOLUTION_API_KEY &&
      !this.env.EVOLUTION_INSTANCE
    );
  }

  async loginWithUsernamePassword(
    username: string,
    password: string,
    requestedRole?: ClinicRole,
    requestId?: string,
    newPassword?: string,
  ) {
    const normalized = username.trim().toLowerCase();
    const invalidCredentialsMessage = requestedRole
      ? 'Invalid username or password for the selected role.'
      : 'Invalid username or password.';
    const [user] = await this.repos.auth.findUserByUsernameOrEmail(normalized, requestedRole);
    if (!user || !user.active) {
      throw new AppError('UNAUTHORIZED', invalidCredentialsMessage);
    }

    if (!user.passwordHash || !user.passwordSalt) {
      throw new AppError('UNAUTHORIZED', invalidCredentialsMessage);
    }

    if (!(await this.repos.auth.takePasswordAttempt(user.id))) {
      throw new AppError('RATE_LIMITED', 'Too many sign-in attempts. Please try again later.');
    }

    if (!verifyPassword(password, user.passwordSalt, user.passwordHash)) {
      throw new AppError('UNAUTHORIZED', invalidCredentialsMessage);
    }

    const platformRole = user.platformRole as PlatformRole | null;
    let clinics: MeResponse['clinics'] = [];
    let loginScope: LoginScope | undefined;

    if (requestedRole && (platformRole === 'platform_admin' || platformRole === 'support')) {
      throw new AppError('FORBIDDEN', 'This account cannot sign in with the selected clinic role.');
    }

    if (platformRole !== 'platform_admin' && platformRole !== 'support') {
      // Login already loaded the user. Resolve and return memberships once
      // instead of reloading them through resolveAuthContext() and getMe().
      const memberships = (await this.repos.auth.listActiveClinicMemberships(user.id)).filter(
        (row) => !requestedRole || row.role === requestedRole,
      );
      const membership = memberships[0];
      if (!membership) {
        throw new AppError(
          'FORBIDDEN',
          'This account has no active membership for the selected role.',
        );
      }

      const clinicRole = membership.role as ClinicRole;
      if (clinicRole === 'doctor' && !membership.doctorId) {
        throw new AppError('DOCTOR_NOT_OWNER', 'Doctor profile is not linked to this account.');
      }

      loginScope = { clinicId: membership.clinicId, clinicRole };

      clinics = memberships.map((row) => ({
        clinic_id: row.clinicId,
        role: row.role as ClinicRole,
        doctor_id: row.doctorId,
        active: row.active,
      }));
    }

    if (newPassword === undefined && user.passwordChangeRequired) {
      await this.repos.auth.clearPasswordAttempts(user.id);
      throw new AppError('PASSWORD_CHANGE_REQUIRED', PASSWORD_CHANGE_MESSAGE);
    }

    let sessionVersion = user.sessionVersion;
    if (newPassword !== undefined) {
      if (!user.passwordChangeRequired) {
        throw new AppError('CONFLICT', 'Sign in with your current password.');
      }
      if (newPassword === password) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Choose a password different from the temporary password.',
        );
      }
      const [updated] = await this.repos.users.updatePasswordHash(user.id, {
        ...hashPassword(newPassword),
        expectedTemporaryPasswordVersion: user.sessionVersion,
      });
      if (!updated) throw new AppError('UNAUTHORIZED', invalidCredentialsMessage);
      sessionVersion = updated.sessionVersion;
    }

    await this.repos.auth.touchUserLastLogin(user.id);
    await this.repos.auth.clearPasswordAttempts(user.id);
    const accessToken = await this.createAccessToken(user.id, loginScope, sessionVersion);
    if (loginScope) this.logSuccessfulSignIn(user.id, requestId);

    return {
      access_token: accessToken,
      session_expires_in_ms: PORTAL_IDLE_TIMEOUT_MS,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        platform_role:
          platformRole === 'platform_admin' || platformRole === 'support' ? platformRole : null,
        active: user.active,
      },
      clinics,
    };
  }

  async sendVerificationCode(input: SendVerificationCodeInput): Promise<{ ok: true }> {
    const email = this.normalizeEmail(input.email);

    const [existingUser] = await this.repos.auth.findUserByEmail(email);
    if (existingUser) {
      throw new AppError('VALIDATION_ERROR', 'Email is already registered.');
    }

    await this.issueOtp(email, 'EMAIL_VERIFICATION', (otp) =>
      this.emailService.sendVerificationCode(email, otp),
    );
    return { ok: true };
  }

  async resendVerificationCode(input: SendVerificationCodeInput): Promise<{ ok: true }> {
    const email = this.normalizeEmail(input.email);

    const [existingUser] = await this.repos.auth.findUserByEmail(email);
    if (existingUser) {
      throw new AppError('VALIDATION_ERROR', 'Email is already registered.');
    }

    await this.issueOtp(email, 'EMAIL_VERIFICATION', (otp) =>
      this.emailService.sendVerificationCode(email, otp),
    );
    return { ok: true };
  }

  async verifyEmail(input: VerifyEmailInput): Promise<{ ok: true }> {
    const email = this.normalizeEmail(input.email);
    const [latest] = await this.repos.otp.findLatestForEmail(email, 'EMAIL_VERIFICATION');
    await this.verifyOtpToken(latest, input.otp, { consumeOnSuccess: true });
    return { ok: true };
  }

  async forgotPassword(input: ForgotPasswordInput): Promise<{ ok: true }> {
    await this.issuePasswordResetCode(this.normalizeEmail(input.email));
    return { ok: true };
  }

  async requestDoctorPasswordReset(username: string): Promise<{ challenge_id: string }> {
    if (!this.env.EVOLUTION_ENABLED) {
      throw new AppError('PROVIDER_FAILURE', 'WhatsApp verification is currently unavailable.');
    }
    const normalized = username.trim().toLowerCase();
    const requestKey = createHmac('sha256', this.env.JWT_SECRET)
      .update(`doctor-password-reset-request:${normalized}`)
      .digest('hex');
    if (!(await this.dbService.claimApiRequest(requestKey, RESEND_COOLDOWN_MS))) {
      throw new AppError('RATE_LIMITED', 'Please wait a minute before requesting another code.');
    }

    const [account] = await this.repos.auth.findDoctorPasswordRecoveryAccount({
      username: normalized,
    });
    const phone = this.normalizeRecoveryPhone(account?.recoveryPhone);
    // Return the same response shape without revealing a user's account or phone.
    if (!account || !phone) return { challenge_id: randomUUID() };

    const { user, membershipId } = account;
    const purpose = `${DOCTOR_PASSWORD_RESET_PURPOSE}:${user.id}`;
    const otp = generateOtp(6);
    const { challenge } = await this.repos.auth.issueBoundOtpChallenge({
      identifier: user.id,
      purpose,
      otpHash: hashAccountOtp(
        otp,
        this.env.JWT_SECRET,
        user,
        `${purpose}:${membershipId}:${phone}`,
      ),
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
    });
    if (!challenge) return { challenge_id: randomUUID() };

    try {
      await sendWhatsAppOtp(this.messaging, phone, otp, 'doctor password reset');
    } catch (error) {
      getApiLogger().warn('Doctor password reset code delivery could not be confirmed.');
      if (isDefiniteOtpDeliveryFailure(error)) {
        try {
          await this.repos.auth.invalidateOtpChallenge(challenge.id, purpose);
        } catch {
          getApiLogger().warn('A rejected doctor password reset code could not be invalidated.');
        }
      }
    }
    return { challenge_id: challenge.id };
  }

  async verifyDoctorPasswordResetCode(
    input: VerifyDoctorPasswordResetCodeInput,
  ): Promise<{ ok: true }> {
    if (!(await this.checkDoctorPasswordResetCode(this.repos, input))) {
      throw new AppError('VALIDATION_ERROR', INVALID_DOCTOR_RESET_CODE);
    }
    return { ok: true };
  }

  async resetDoctorPassword(input: ResetDoctorPasswordInput): Promise<{ ok: true }> {
    const changed = await this.dbService.withTransaction(async (tx) => {
      const repos = createRepositories(tx);
      const verified = await this.checkDoctorPasswordResetCode(repos, input, true);
      if (!verified) return false;

      const { challenge, otpHash, user } = verified;
      if (
        user.passwordHash &&
        user.passwordSalt &&
        verifyPassword(input.new_password, user.passwordSalt, user.passwordHash)
      ) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Choose a password different from your current password.',
        );
      }

      const [claimed] = await repos.auth.consumeOtpChallenge(
        challenge.id,
        challenge.purpose,
        otpHash,
      );
      if (!claimed) return false;
      const [updated] = await repos.users.updatePasswordHash(
        user.id,
        hashPassword(input.new_password),
      );
      if (!updated) throw new AppError('VALIDATION_ERROR', INVALID_DOCTOR_RESET_CODE);
      await repos.auth.clearPasswordAttempts(user.id);
      return true;
    });
    if (!changed) throw new AppError('VALIDATION_ERROR', INVALID_DOCTOR_RESET_CODE);
    return { ok: true };
  }

  private normalizeRecoveryPhone(phone: string | null | undefined): string | null {
    if (!phone) return null;
    try {
      return normalizeWhatsAppRecipient(phone, this.env.WHATSAPP_DEFAULT_COUNTRY_CODE);
    } catch {
      return null;
    }
  }

  private async checkDoctorPasswordResetCode(
    repos: Repositories,
    input: VerifyDoctorPasswordResetCodeInput,
    lockAccount = false,
  ) {
    const [challenge] = await repos.auth.findActiveOtpChallenge(input.challenge_id);
    if (
      !challenge ||
      challenge.purpose !== `${DOCTOR_PASSWORD_RESET_PURPOSE}:${challenge.identifier}`
    )
      return null;

    const [account] = await repos.auth.findDoctorPasswordRecoveryAccount(
      { userId: challenge.identifier },
      lockAccount,
    );
    const phone = this.normalizeRecoveryPhone(account?.recoveryPhone);
    if (!account || !phone) return null;

    const { user, membershipId } = account;
    const otpHash = hashAccountOtp(
      input.otp,
      this.env.JWT_SECRET,
      user,
      `${challenge.purpose}:${membershipId}:${phone}`,
    );
    if (!matchesOtpHash(otpHash, challenge.otpHash)) {
      await repos.auth.rejectOtpChallengeAttempt(challenge.id, challenge.purpose);
      return null;
    }
    return { challenge, otpHash, user };
  }

  async resendPasswordResetCode(input: ForgotPasswordInput): Promise<{ ok: true }> {
    await this.issuePasswordResetCode(this.normalizeEmail(input.email));
    return { ok: true };
  }

  async verifyPasswordResetCode(input: VerifyPasswordResetCodeInput): Promise<{ ok: true }> {
    const email = this.normalizeEmail(input.email);
    const [latest] = await this.repos.otp.findLatestForEmail(email, 'PASSWORD_RESET');
    const [user] = await this.repos.auth.findUserForPasswordReset(email);
    if (!user?.active) throw new AppError('VALIDATION_ERROR', 'Invalid verification code.');
    await this.verifyOtpToken(latest, input.otp, {
      consumeOnSuccess: false,
      accountCodeHash: hashAccountOtp(input.otp, this.env.JWT_SECRET, user, 'password-reset'),
    });
    return { ok: true };
  }

  async resetPassword(input: ResetPasswordInput): Promise<{ ok: true }> {
    const email = this.normalizeEmail(input.email);
    const [latest] = await this.repos.otp.findLatestForEmail(email, 'PASSWORD_RESET');
    if (!latest) {
      throw new AppError('VALIDATION_ERROR', 'Invalid verification code.');
    }
    const [user] = await this.repos.auth.findUserForPasswordReset(email);
    if (!user || !user.active) {
      throw new AppError('VALIDATION_ERROR', 'Invalid verification code.');
    }
    const otpHash = hashAccountOtp(input.otp, this.env.JWT_SECRET, user, 'password-reset');
    await this.verifyOtpToken(latest, input.otp, {
      consumeOnSuccess: false,
      accountCodeHash: otpHash,
    });
    if (
      user.passwordChangeRequired &&
      user.passwordSalt &&
      user.passwordHash &&
      verifyPassword(input.new_password, user.passwordSalt, user.passwordHash)
    ) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Choose a password different from the temporary password.',
      );
    }

    const { hash, salt } = hashPassword(input.new_password);
    await this.dbService.withTransaction(async (tx) => {
      const repositories = createRepositories(tx);
      const [account] = await repositories.auth.lockOtpAccount(
        user.id,
        email,
        user.sessionVersion ?? 0,
        user.otpFactorVersion ?? 0,
      );
      if (!account) throw new AppError('VALIDATION_ERROR', 'Invalid verification code.');
      const [claimed] = await repositories.otp.consumePasswordReset(latest.id, otpHash);
      if (!claimed) throw new AppError('VALIDATION_ERROR', 'Invalid verification code.');
      const [updated] = await repositories.users.updatePasswordHash(user.id, { hash, salt });
      if (!updated) throw new AppError('VALIDATION_ERROR', 'Account not found for this email.');
      await repositories.auth.clearPasswordAttempts(user.id);
    });
    return { ok: true };
  }

  private normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
  }

  private async reserveOtp(email: string, purpose: OtpPurpose, account?: AccountOtpState) {
    const otp = generateOtp(6);
    const { token, retryAfterMs } = await this.repos.otp.issueWithCooldown({
      email,
      otpHash: account
        ? hashAccountOtp(otp, this.env.JWT_SECRET, account, 'password-reset')
        : hashOtp(otp, this.env.JWT_SECRET),
      purpose,
      ttlMs: OTP_TTL_MS,
      cooldownMs: RESEND_COOLDOWN_MS,
    });
    if (retryAfterMs > 0) {
      throw new AppError('RATE_LIMITED', 'Please wait a moment before requesting another code.');
    }
    if (!token) {
      throw new AppError('INTERNAL_ERROR', 'Failed to create verification code.');
    }
    return { otp, tokenId: token.id };
  }

  private async issueOtp(
    email: string,
    purpose: OtpPurpose,
    send: (otp: string) => Promise<{ messageId: string }>,
  ): Promise<void> {
    const { otp, tokenId } = await this.reserveOtp(email, purpose);
    try {
      await send(otp);
    } catch (error) {
      if (isDefiniteOtpDeliveryFailure(error)) await this.invalidateRejectedEmailOtp(tokenId);
      throw error;
    }
  }

  private async issuePasswordResetCode(email: string): Promise<void> {
    const [user] = await this.repos.auth.findUserForPasswordReset(email);
    if (!user || !user.active) {
      await this.throttleUnknownReset(email);
      return;
    }

    const { otp, tokenId } = await this.reserveOtp(email, 'PASSWORD_RESET', user);
    let phone: string | null = null;
    if (this.env.EVOLUTION_ENABLED && user.phone && user.phoneVerifiedAt) {
      try {
        phone = normalizeWhatsAppRecipient(user.phone, this.env.WHATSAPP_DEFAULT_COUNTRY_CODE);
      } catch {
        /* An invalid saved phone cannot replace the valid email destination. */
      }
    }
    const deliveries = await Promise.allSettled([
      this.emailService.sendPasswordResetCode(email, otp),
      ...(phone ? [sendWhatsAppOtp(this.messaging, phone, otp, 'password reset')] : []),
    ]);
    if (!deliveries.some((delivery) => delivery.status === 'fulfilled')) {
      const failures = deliveries.filter(
        (delivery): delivery is PromiseRejectedResult => delivery.status === 'rejected',
      );
      const error: unknown =
        failures[0]?.reason ??
        new AppError('PROVIDER_FAILURE', 'Verification delivery could not be confirmed.');
      if (failures.every((failure) => isDefiniteOtpDeliveryFailure(failure.reason))) {
        await this.invalidateRejectedEmailOtp(tokenId);
      }
      throw error;
    }
  }

  private async throttleUnknownReset(email: string): Promise<void> {
    const [latest] = await this.repos.otp.findLatestForEmail(email, 'PASSWORD_RESET');
    const now = Date.now();
    const lastRequest = Math.max(
      this.unknownResetCooldowns.get(email) ?? 0,
      latest?.lastSentAt.getTime() ?? 0,
    );
    if (now - lastRequest < RESEND_COOLDOWN_MS) {
      throw new AppError('RATE_LIMITED', 'Please wait a moment before requesting another code.');
    }

    // Preserve the generic unknown-account response without storing an OTP for it.
    this.unknownResetCooldowns.delete(email);
    for (const [address, lastSent] of this.unknownResetCooldowns) {
      if (
        now - lastSent < RESEND_COOLDOWN_MS &&
        this.unknownResetCooldowns.size < MAX_UNKNOWN_RESET_COOLDOWNS
      ) {
        break;
      }
      this.unknownResetCooldowns.delete(address);
    }
    this.unknownResetCooldowns.set(email, now);
  }

  private async invalidateRejectedEmailOtp(tokenId: string): Promise<void> {
    try {
      // Scope cleanup to this attempt. A concurrent request may have issued a
      // newer token while the email provider was responding.
      await this.repos.otp.markDeliveryRejected(tokenId);
    } catch {
      this.emailLogger.warn('A rejected email verification code could not be invalidated.');
    }
  }

  private async verifyOtpToken(
    token:
      | { id: string; otpHash: string; attempts: number; expiresAt: Date; usedAt: Date | null }
      | undefined,
    otp: string,
    options: { consumeOnSuccess: boolean; accountCodeHash?: string },
  ): Promise<void> {
    if (!token || token.usedAt) {
      throw new AppError('VALIDATION_ERROR', 'Invalid verification code.');
    }

    if (token.expiresAt.getTime() < Date.now()) {
      throw new AppError(
        'VALIDATION_ERROR',
        'This verification code has expired. Please request a new code.',
      );
    }

    if (token.attempts >= MAX_OTP_ATTEMPTS) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Too many incorrect attempts. Please request a new code.',
      );
    }

    const valid = options.accountCodeHash
      ? matchesOtpHash(options.accountCodeHash, token.otpHash)
      : verifyOtp(otp, token.otpHash, this.env.JWT_SECRET);
    if (!valid) {
      const [updated] = await this.repos.otp.incrementAttempts(token.id);
      if (updated && updated.attempts >= MAX_OTP_ATTEMPTS) {
        await this.repos.otp.markUsed(token.id);
      }
      throw new AppError('VALIDATION_ERROR', 'Invalid verification code. Please try again.');
    }

    if (options.consumeOnSuccess) {
      await this.repos.otp.markVerified(token.id);
    } else {
      await this.repos.otp.markVerifiedOnly(token.id);
    }
  }

  /** Called only after a new password/OTP sign-in succeeds, never for token restoration. */
  private logSuccessfulSignIn(userId: string, requestId?: string): void {
    getApiLogger().info('Portal sign-in succeeded', {
      event: 'authentication_succeeded',
      user_id: userId,
      ...(requestId ? { request_id: requestId } : {}),
    });
  }

  async createAccessToken(userId: string, scope?: LoginScope, sessionVersion = 0): Promise<string> {
    const payload = Buffer.from(
      JSON.stringify({
        sub: userId,
        idle: true,
        jti: randomUUID(),
        sessionVersion,
        ...scope,
      }),
    ).toString('base64url');
    const signature = createHmac('sha256', this.env.JWT_SECRET)
      .update(`portal-session:${payload}`)
      .digest('base64url');
    const token = `${payload}.${signature}`;
    const tokenHash = createHash('sha256').update(token).digest('hex');
    await this.repos.auth.createPortalSession(userId, tokenHash, PORTAL_IDLE_TIMEOUT_MS);
    return token;
  }

  private readAccessToken(token: string): AccessTokenPayload {
    const [payloadPart, signaturePart, extra] = token.split('.');
    if (!payloadPart || !signaturePart || extra !== undefined) {
      throw new AppError('UNAUTHORIZED', 'Invalid access token.');
    }

    const expectedSignature = createHmac('sha256', this.env.JWT_SECRET)
      .update(`portal-session:${payloadPart}`)
      .digest('base64url');

    const actual = Buffer.from(signaturePart);
    const expected = Buffer.from(expectedSignature);
    // Existing sessions expire naturally during rollout and retain revocation checks.
    const legacy = Buffer.from(
      createHash('sha256').update(`${payloadPart}.${this.env.JWT_SECRET}`).digest('base64url'),
    );
    if (
      actual.length !== expected.length ||
      (!timingSafeEqual(actual, expected) && !timingSafeEqual(actual, legacy))
    ) {
      throw new AppError('UNAUTHORIZED', 'Invalid access token.');
    }

    const payload = JSON.parse(
      Buffer.from(payloadPart, 'base64url').toString(),
    ) as AccessTokenPayload;

    if (
      !payload.sub ||
      (payload.idle !== true &&
        (!Number.isFinite(payload.exp) || payload.exp < Math.floor(Date.now() / 1000)))
    ) {
      throw new AppError('UNAUTHORIZED', 'Access token expired.');
    }

    if (
      payload.clinicRole !== undefined &&
      (typeof payload.clinicId !== 'string' ||
        !['clinic_admin', 'doctor'].includes(payload.clinicRole))
    ) {
      throw new AppError('UNAUTHORIZED', 'Invalid access token.');
    }

    return payload;
  }
}
