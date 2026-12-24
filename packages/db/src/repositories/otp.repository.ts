import { and, desc, eq, isNull, sql } from 'drizzle-orm';

import type { Database } from '../client';
import { otpTokens } from '../schema';

export type OtpPurpose = 'EMAIL_VERIFICATION' | 'PASSWORD_RESET';

export class OtpRepository {
  constructor(private readonly db: Database) {}

  insert(input: { email: string; otpHash: string; purpose: OtpPurpose; expiresAt: Date }) {
    return this.db
      .insert(otpTokens)
      .values({
        email: input.email,
        otpHash: input.otpHash,
        purpose: input.purpose,
        expiresAt: input.expiresAt,
      })
      .returning();
  }

  findLatestForEmail(email: string, purpose: OtpPurpose) {
    return this.db
      .select()
      .from(otpTokens)
      .where(and(eq(otpTokens.email, email), eq(otpTokens.purpose, purpose)))
      .orderBy(desc(otpTokens.createdAt))
      .limit(1);
  }

  issueWithCooldown(input: {
    email: string;
    otpHash: string;
    purpose: OtpPurpose;
    ttlMs: number;
    cooldownMs: number;
  }) {
    return this.db.transaction(async (transaction) => {
      const { email, otpHash, purpose, ttlMs, cooldownMs } = input;
      // Serialize the check and replacement across API instances.
      await transaction.execute(
        sql`SELECT pg_advisory_xact_lock(hashtextextended(${`portal-email-otp:${purpose}:${email}`}, 0))`,
      );
      const [clock] = await transaction.execute<{ now_ms: number }>(
        sql`SELECT floor(extract(epoch FROM clock_timestamp()) * 1000)::double precision AS now_ms`,
      );
      if (!clock) throw new Error('Unable to determine OTP issuance time.');
      const repository = new OtpRepository(transaction);
      const [latest] = await repository.findLatestForEmail(email, purpose);
      const retryAfterMs = latest
        ? Math.max(0, latest.lastSentAt.getTime() + cooldownMs - clock.now_ms)
        : 0;
      if (retryAfterMs > 0) return { token: null, retryAfterMs };

      await repository.invalidateAllForEmail(email, purpose);
      const [token] = await transaction
        .insert(otpTokens)
        .values({
          email,
          otpHash,
          purpose,
          expiresAt: new Date(clock.now_ms + ttlMs),
          lastSentAt: new Date(clock.now_ms),
          createdAt: sql`clock_timestamp()`,
        })
        .returning();
      return { token: token ?? null, retryAfterMs: 0 };
    });
  }

  markDeliveryRejected(id: string) {
    // A definitive rejection releases the cooldown for this unused token only.
    return this.db
      .update(otpTokens)
      .set({ usedAt: sql`clock_timestamp()`, lastSentAt: new Date(0) })
      .where(and(eq(otpTokens.id, id), isNull(otpTokens.usedAt)));
  }

  incrementAttempts(id: string) {
    return this.db
      .update(otpTokens)
      .set({ attempts: sql`${otpTokens.attempts} + 1` })
      .where(eq(otpTokens.id, id))
      .returning();
  }

  setAttempts(id: string, attempts: number) {
    return this.db.update(otpTokens).set({ attempts }).where(eq(otpTokens.id, id)).returning();
  }

  markVerified(id: string) {
    return this.db
      .update(otpTokens)
      .set({ verifiedAt: new Date(), usedAt: new Date() })
      .where(eq(otpTokens.id, id))
      .returning();
  }

  markVerifiedOnly(id: string) {
    return this.db
      .update(otpTokens)
      .set({ verifiedAt: new Date() })
      .where(eq(otpTokens.id, id))
      .returning();
  }

  markUsed(id: string) {
    return this.db
      .update(otpTokens)
      .set({ usedAt: new Date() })
      .where(eq(otpTokens.id, id))
      .returning();
  }

  consumePasswordReset(id: string, otpHash: string) {
    return this.db
      .update(otpTokens)
      .set({ usedAt: new Date() })
      .where(
        sql`${otpTokens.id} = ${id} AND ${otpTokens.purpose} = 'PASSWORD_RESET'
        AND ${otpTokens.otpHash} = ${otpHash} AND ${otpTokens.usedAt} IS NULL
        AND ${otpTokens.expiresAt} > now() AND ${otpTokens.attempts} < 5`,
      )
      .returning({ id: otpTokens.id });
  }

  invalidateAllForEmail(email: string, purpose: OtpPurpose) {
    return this.db
      .update(otpTokens)
      .set({ usedAt: new Date() })
      .where(
        and(eq(otpTokens.email, email), eq(otpTokens.purpose, purpose), isNull(otpTokens.usedAt)),
      );
  }
}
