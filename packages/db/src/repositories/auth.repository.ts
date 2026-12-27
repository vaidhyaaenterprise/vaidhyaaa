import { and, asc, desc, eq, exists, gt, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';

import type { ClinicRole } from '@vaidya/shared';

import type { Database } from '../client';
import { authPortalSessions, clinics, clinicUsers, doctors, otpChallenges, users } from '../schema';

const portalSessionRemainingMs = sql<number>`
  (extract(epoch FROM (${authPortalSessions.expiresAt} - now())) * 1000)::integer
`;

export class AuthRepository {
  constructor(private readonly db: Database) {}

  findUserById(userId: string, tokenHash?: string) {
    return this.db
      .select()
      .from(users)
      .where(
        and(
          eq(users.id, userId),
          tokenHash
            ? sql`NOT EXISTS (
          SELECT 1 FROM auth_revoked_sessions WHERE token_hash = ${tokenHash}
            AND expires_at > now()
        )`
            : undefined,
        ),
      )
      .limit(1);
  }

  async revokeSession(tokenHash: string, expiresAt: Date, db: Database = this.db): Promise<boolean> {
    const inserted = await db.execute<{ token_hash: string }>(sql`
      WITH expired AS (DELETE FROM auth_revoked_sessions WHERE expires_at <= now())
      INSERT INTO auth_revoked_sessions (token_hash, expires_at)
      SELECT ${tokenHash}, ${expiresAt.toISOString()}::timestamptz
      WHERE ${expiresAt.toISOString()}::timestamptz > now()
      ON CONFLICT (token_hash) DO NOTHING
      RETURNING token_hash
    `);
    return inserted.length === 1;
  }

  async createPortalSession(userId: string, tokenHash: string, timeoutMs: number): Promise<void> {
    await this.db.execute(sql`
      WITH expired AS (
        DELETE FROM ${authPortalSessions} WHERE ${authPortalSessions.expiresAt} <= now()
      )
      INSERT INTO ${authPortalSessions} (token_hash, user_id, expires_at)
      VALUES (${tokenHash}, ${userId}, now() + ${timeoutMs}::integer * interval '1 millisecond')
    `);
  }

  findActivePortalSessionUser(userId: string, tokenHash: string) {
    return this.db
      .select({ user: users, expiresInMs: portalSessionRemainingMs })
      .from(authPortalSessions)
      .innerJoin(users, eq(users.id, authPortalSessions.userId))
      .where(
        and(
          eq(authPortalSessions.userId, userId),
          eq(authPortalSessions.tokenHash, tokenHash),
          gt(authPortalSessions.expiresAt, sql`now()`),
        ),
      )
      .limit(1);
  }

  async extendPortalSession(userId: string, tokenHash: string, remainingMs: number) {
    const [session] = await this.db
      .update(authPortalSessions)
      .set({
        expiresAt: sql`greatest(
          ${authPortalSessions.expiresAt},
          now() + ${remainingMs}::integer * interval '1 millisecond'
        )`,
      })
      .where(
        and(
          eq(authPortalSessions.userId, userId),
          eq(authPortalSessions.tokenHash, tokenHash),
          gt(authPortalSessions.expiresAt, sql`now()`),
        ),
      )
      .returning({ expiresInMs: portalSessionRemainingMs });
    return session?.expiresInMs;
  }

  async deletePortalSession(tokenHash: string, db: Database = this.db): Promise<boolean> {
    const deleted = await db
      .delete(authPortalSessions)
      .where(eq(authPortalSessions.tokenHash, tokenHash))
      .returning({ tokenHash: authPortalSessions.tokenHash });
    return deleted.length === 1;
  }

  async takePasswordAttempt(userId: string): Promise<boolean> {
    const rows = await this.db.execute<{ user_id: string }>(sql`
      INSERT INTO auth_login_limits (user_id, attempts, expires_at)
      VALUES (${userId}, 1, now() + interval '10 minutes')
      ON CONFLICT (user_id) DO UPDATE SET
        attempts = CASE WHEN auth_login_limits.expires_at <= now()
          THEN 1 ELSE auth_login_limits.attempts + 1 END,
        expires_at = CASE WHEN auth_login_limits.expires_at <= now()
          THEN EXCLUDED.expires_at ELSE auth_login_limits.expires_at END
      WHERE auth_login_limits.expires_at <= now() OR auth_login_limits.attempts < 10
      RETURNING user_id
    `);
    return rows.length === 1;
  }

  async clearPasswordAttempts(userId: string): Promise<void> {
    await this.db.execute(sql`DELETE FROM auth_login_limits WHERE user_id = ${userId}`);
  }

  findUserByIdentifier(identifier: string) {
    return this.db
      .select()
      .from(users)
      .where(or(eq(users.email, identifier), eq(users.phone, identifier)))
      .limit(1);
  }

  findUserByEmailOrPhone(identifier: string) {
    return this.findUserByIdentifier(identifier);
  }

  findUserByEmail(email: string) {
    return this.db.select().from(users).where(eq(users.email, email)).limit(1);
  }

  findUserForPasswordReset(email: string) {
    return this.db
      .select()
      .from(users)
      .where(and(eq(users.email, email), this.passwordResetAllowed()))
      .limit(1);
  }

  findDoctorPasswordRecoveryAccount(
    lookup: { username: string } | { userId: string },
    lock = false,
  ) {
    // A clinic-maintained contact can recover only a login created by that clinic.
    // Shared and email-backed accounts use a phone verified by the account holder.
    const recoveryPhone = sql<string | null>`CASE
      WHEN ${users.email} IS NULL AND ${users.authProviderId} IS NULL
        AND ${users.username} IS NOT NULL AND ${users.passwordHash} IS NOT NULL
        AND ${clinicUsers.notificationPhone} IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM audit_logs a
          WHERE a.clinic_id = ${clinicUsers.clinicId} AND a.entity_id = ${clinicUsers.id}
            AND a.entity_type = 'clinic_user' AND a.event_type = 'clinic.user.login_created'
        )
        AND NOT EXISTS (
          SELECT 1 FROM clinic_users other
          WHERE other.user_id = ${users.id} AND other.id <> ${clinicUsers.id}
            AND other.deleted_at IS NULL
        )
        THEN ${clinicUsers.notificationPhone}
      WHEN ${users.phoneVerifiedAt} IS NOT NULL THEN ${users.phone}
      END`;
    const query = this.db
      .select({ user: users, membershipId: clinicUsers.id, recoveryPhone })
      .from(clinicUsers)
      .innerJoin(users, eq(clinicUsers.userId, users.id))
      .innerJoin(clinics, eq(clinicUsers.clinicId, clinics.id))
      .where(
        and(
          'userId' in lookup
            ? eq(users.id, lookup.userId)
            : or(
                sql`lower(${users.username}) = ${lookup.username}`,
                eq(users.email, lookup.username),
              ),
          eq(users.active, true),
          or(isNull(users.platformRole), eq(users.platformRole, 'none')),
          eq(clinicUsers.role, 'doctor'),
          eq(clinicUsers.active, true),
          isNotNull(clinicUsers.doctorId),
          isNull(clinicUsers.deletedAt),
          eq(clinics.active, true),
          isNull(clinics.deletedAt),
        ),
      )
      .orderBy(asc(clinicUsers.id))
      .limit(1);
    return lock ? query.for('update', { of: [clinicUsers, users] }) : query;
  }

  private passwordResetAllowed() {
    return sql<boolean>`(
      ${users.platformRole} IN ('platform_admin', 'support')
      OR NOT EXISTS (
        SELECT 1 FROM clinic_users cu JOIN clinics c ON c.id = cu.clinic_id
        WHERE cu.user_id = ${users.id} AND c.deleted_at IS NOT NULL
      )
      OR EXISTS (
        SELECT 1 FROM clinic_users cu JOIN clinics c ON c.id = cu.clinic_id
        WHERE cu.user_id = ${users.id} AND cu.active AND cu.deleted_at IS NULL AND c.active
      )
    )`;
  }

  lockOtpAccount(userId: string, email: string, sessionVersion: number, otpFactorVersion: number) {
    return this.db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.id, userId),
          eq(users.email, email),
          eq(users.active, true),
          this.passwordResetAllowed(),
          eq(users.sessionVersion, sessionVersion),
          eq(users.otpFactorVersion, otpFactorVersion),
        ),
      )
      .for('update');
  }

  findUserByUsername(username: string) {
    const normalized = username.trim().toLowerCase();
    return this.db
      .select()
      .from(users)
      .where(sql<boolean>`lower(${users.username}) = ${normalized}`)
      .limit(1);
  }

  findUserByUsernameOrEmail(identifier: string, role?: ClinicRole) {
    const normalized = identifier.trim().toLowerCase();
    return this.db
      .select()
      .from(users)
      .where(
        and(
          or(sql<boolean>`lower(${users.username}) = ${normalized}`, eq(users.email, normalized)),
          role
            ? exists(
                this.db
                  .select({ id: clinicUsers.id })
                  .from(clinicUsers)
                  .where(
                    and(
                      eq(clinicUsers.userId, users.id),
                      eq(clinicUsers.role, role),
                      eq(clinicUsers.active, true),
                      isNull(clinicUsers.deletedAt),
                    ),
                  ),
              )
            : undefined,
        ),
      )
      .limit(1);
  }

  touchUserLastLogin(userId: string) {
    return this.db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, userId));
  }

  listActiveClinicMemberships(userId: string) {
    return this.db
      .select()
      .from(clinicUsers)
      .where(
        and(
          eq(clinicUsers.userId, userId),
          eq(clinicUsers.active, true),
          isNull(clinicUsers.deletedAt),
          exists(
            this.db
              .select({ id: clinics.id })
              .from(clinics)
              .where(
                and(
                  eq(clinics.id, clinicUsers.clinicId),
                  eq(clinics.active, true),
                  isNull(clinics.deletedAt),
                ),
              ),
          ),
        ),
      );
  }

  findClinicMembership(userId: string, clinicId: string) {
    return this.db
      .select()
      .from(clinicUsers)
      .where(
        and(
          eq(clinicUsers.userId, userId),
          eq(clinicUsers.clinicId, clinicId),
          isNull(clinicUsers.deletedAt),
        ),
      )
      .limit(1);
  }

  updateUserActive(userId: string, active: boolean) {
    return this.db
      .update(users)
      .set({ active })
      .where(eq(users.id, userId))
      .returning({
        id: users.id,
        name: users.name,
        email: users.email,
        phone: users.phone,
        username: users.username,
        platformRole: users.platformRole,
        active: users.active,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
      });
  }

  updateClinicMembershipActive(clinicId: string, membershipId: string, active: boolean) {
    return this.db
      .update(clinicUsers)
      .set({ active, updatedAt: new Date() })
      .where(
        and(
          eq(clinicUsers.clinicId, clinicId),
          eq(clinicUsers.id, membershipId),
          isNull(clinicUsers.deletedAt),
        ),
      )
      .returning();
  }

  listClinicUsers(clinicId: string) {
    return this.db
      .select({
        membership: clinicUsers,
        user: users,
        doctorQualification: doctors.qualification,
        doctorServiceName: sql<string | null>`(
          select cs.service_name
          from doctor_services ds
          inner join clinic_services cs
            on cs.clinic_id = ds.clinic_id
           and cs.id = ds.clinic_service_id
          where ds.clinic_id = ${clinicId}
            and ds.doctor_id = ${clinicUsers.doctorId}
          order by ds.active desc, ds.updated_at desc
          limit 1
        )`,
      })
      .from(clinicUsers)
      .innerJoin(users, eq(clinicUsers.userId, users.id))
      .leftJoin(
        doctors,
        and(eq(doctors.clinicId, clinicUsers.clinicId), eq(doctors.id, clinicUsers.doctorId)),
      )
      .where(and(eq(clinicUsers.clinicId, clinicId), isNull(clinicUsers.deletedAt)))
      .orderBy(asc(clinicUsers.role), asc(clinicUsers.createdAt));
  }

  findClinicMembershipById(clinicId: string, membershipId: string) {
    return this.db
      .select()
      .from(clinicUsers)
      .where(
        and(
          eq(clinicUsers.clinicId, clinicId),
          eq(clinicUsers.id, membershipId),
          isNull(clinicUsers.deletedAt),
        ),
      )
      .limit(1);
  }

  createOtpChallenge(input: { identifier: string; otpHash: string; expiresAt: Date }) {
    return this.db
      .insert(otpChallenges)
      .values({
        identifier: input.identifier,
        otpHash: input.otpHash,
        purpose: 'login',
        expiresAt: input.expiresAt,
      })
      .returning({ id: otpChallenges.id });
  }

  issueBoundOtpChallenge(input: {
    identifier: string;
    purpose: string;
    otpHash: string;
    expiresAt: Date;
    cooldownMs?: number;
  }) {
    return this.db.transaction(async (transaction) => {
      await transaction.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${input.purpose}))`);
      const [latest] = await transaction
        .select()
        .from(otpChallenges)
        .where(eq(otpChallenges.purpose, input.purpose))
        .orderBy(desc(otpChallenges.createdAt))
        .limit(1);
      const retryAfterMs = latest
        ? Math.max(0, (input.cooldownMs ?? 60_000) - (Date.now() - latest.createdAt.getTime()))
        : 0;
      if (retryAfterMs > 0) return { challenge: null, retryAfterMs };
      await this.invalidateActiveOtpChallenges(input.purpose, transaction);
      const [challenge] = await transaction
        .insert(otpChallenges)
        .values({
          identifier: input.identifier,
          purpose: input.purpose,
          otpHash: input.otpHash,
          expiresAt: input.expiresAt,
        })
        .returning();
      return { challenge: challenge ?? null, retryAfterMs: 0 };
    });
  }

  findActiveOtpChallenge(challengeId: string) {
    return this.db
      .select()
      .from(otpChallenges)
      .where(
        and(
          eq(otpChallenges.id, challengeId),
          isNull(otpChallenges.consumedAt),
          gt(otpChallenges.expiresAt, new Date()),
          lt(otpChallenges.attemptCount, 5),
        ),
      )
      .limit(1);
  }

  consumeOtpChallenge(challengeId: string, purpose: string, otpHash: string) {
    return this.db
      .update(otpChallenges)
      .set({ consumedAt: new Date() })
      .where(
        and(
          eq(otpChallenges.id, challengeId),
          eq(otpChallenges.purpose, purpose),
          eq(otpChallenges.otpHash, otpHash),
          isNull(otpChallenges.consumedAt),
          gt(otpChallenges.expiresAt, new Date()),
          lt(otpChallenges.attemptCount, 5),
        ),
      )
      .returning();
  }

  async consumeLoginChallenge(input: {
    challengeId: string;
    userId: string;
    otpHash: string;
    sessionVersion: number;
    otpFactorVersion: number;
    localStub: boolean;
  }) {
    const rows = await this.db.execute<{ id: string; session_version: number }>(sql`
      WITH account AS MATERIALIZED (
        SELECT u.id, u.session_version, u.phone_verified_at
        FROM users u
        WHERE u.id = ${input.userId}::uuid AND u.active
          AND NOT u.password_change_required
          AND u.session_version = ${input.sessionVersion}
          AND u.otp_factor_version = ${input.otpFactorVersion}
          AND (${input.localStub} OR (
            u.phone IS NOT NULL AND (
              u.phone_verified_at IS NOT NULL OR (
                u.phone_invite_redeemed_at IS NULL AND u.email IS NULL
                AND u.password_hash IS NULL AND u.password_salt IS NULL
                AND COALESCE(u.platform_role, 'none') = 'none'
                AND EXISTS (
                  SELECT 1 FROM clinic_users cu JOIN clinics c ON c.id = cu.clinic_id
                  WHERE cu.user_id = u.id AND cu.active AND cu.deleted_at IS NULL
                    AND cu.invited_by_user_id IS NOT NULL AND c.active
                )
              )
            )
          ))
        FOR UPDATE
      ), claimed AS (
        UPDATE otp_challenges oc SET consumed_at = now()
        FROM account
        WHERE oc.id = ${input.challengeId}::uuid
          AND oc.purpose = 'login:' || account.id::text
          AND oc.identifier = account.id::text AND oc.otp_hash = ${input.otpHash}
          AND oc.consumed_at IS NULL AND oc.expires_at > now() AND oc.attempt_count < 5
        RETURNING account.id, account.session_version, account.phone_verified_at
      ), verified AS (
        UPDATE users u SET phone_verified_at = now(), phone_invite_redeemed_at = now(), updated_at = now()
        FROM claimed
        WHERE u.id = claimed.id AND claimed.phone_verified_at IS NULL
          AND NOT ${input.localStub}
      )
      SELECT id, session_version FROM claimed
    `);
    return rows[0] ?? null;
  }

  rejectOtpChallengeAttempt(challengeId: string, purpose: string) {
    return this.db
      .update(otpChallenges)
      .set({
        attemptCount: sql`${otpChallenges.attemptCount} + 1`,
        consumedAt: sql`CASE WHEN ${otpChallenges.attemptCount} + 1 >= 5 THEN now() ELSE ${otpChallenges.consumedAt} END`,
      })
      .where(
        and(
          eq(otpChallenges.id, challengeId),
          eq(otpChallenges.purpose, purpose),
          isNull(otpChallenges.consumedAt),
          gt(otpChallenges.expiresAt, new Date()),
          lt(otpChallenges.attemptCount, 5),
        ),
      )
      .returning();
  }

  invalidateOtpChallenge(challengeId: string, purpose: string) {
    return this.db
      .delete(otpChallenges)
      .where(
        and(
          eq(otpChallenges.id, challengeId),
          eq(otpChallenges.purpose, purpose),
          isNull(otpChallenges.consumedAt),
        ),
      )
      .returning();
  }

  invalidateActiveOtpChallenges(purpose: string, db: Database = this.db) {
    return db
      .update(otpChallenges)
      .set({ consumedAt: new Date() })
      .where(and(eq(otpChallenges.purpose, purpose), isNull(otpChallenges.consumedAt)));
  }

  async consumePhoneChallenge(input: {
    challengeId: string;
    userId: string;
    purpose: string;
    phone: string;
    otpHash: string;
    sessionVersion: number;
    otpFactorVersion: number;
    doctorClinicId?: string;
  }) {
    const rows = await this.db.execute<{ phone: string }>(sql`
      WITH account AS MATERIALIZED (
        SELECT id FROM users WHERE id = ${input.userId}::uuid AND active
          AND session_version = ${input.sessionVersion}
          AND otp_factor_version = ${input.otpFactorVersion}
        FOR UPDATE
      ), claimed AS (
        UPDATE otp_challenges oc SET consumed_at = now()
        FROM account
        WHERE oc.id = ${input.challengeId}::uuid AND oc.purpose = ${input.purpose}
          AND oc.purpose = 'phone_verify:' || account.id::text
          AND oc.identifier = ${input.phone} AND oc.otp_hash = ${input.otpHash}
          AND oc.consumed_at IS NULL AND oc.expires_at > now() AND oc.attempt_count < 5
        RETURNING oc.identifier
      ), updated_user AS (
        UPDATE users SET phone = claimed.identifier, phone_verified_at = now(),
          phone_invite_redeemed_at = coalesce(phone_invite_redeemed_at, now()), updated_at = now()
        FROM claimed WHERE users.id = ${input.userId}::uuid AND users.active = true
        RETURNING users.phone
      )
      ${
        input.doctorClinicId
          ? sql`, verified_membership AS (
        UPDATE clinic_users SET notification_phone = updated_user.phone,
          notification_phone_verified_at = now(), updated_at = now()
        FROM updated_user
        WHERE clinic_users.clinic_id = ${input.doctorClinicId}::uuid
          AND clinic_users.user_id = ${input.userId}::uuid
          AND clinic_users.role = 'doctor' AND clinic_users.active
          AND clinic_users.deleted_at IS NULL
      )`
          : sql``
      }
      SELECT phone FROM updated_user
    `);
    return rows[0] ?? null;
  }
}
