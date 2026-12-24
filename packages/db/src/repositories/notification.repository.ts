import { randomUUID } from 'node:crypto';
import { CLINIC_ACCOUNT_DELETED_EVENT, PLATFORM_OPERATIONS_EMAIL } from '@vaidya/shared';
import { and, eq, inArray, lte, ne, not, or, sql } from 'drizzle-orm';

import type { Database } from '../client';
import { notificationEvents, whatsappProviderReceipts } from '../schema';
import { clinicNotDeleted } from './clinic-deletion';

export type NotificationEventRow = typeof notificationEvents.$inferSelect;
type ProviderReceiptStatus = typeof whatsappProviderReceipts.$inferSelect.status;
type ProviderReceiptInput = { providerMessageId: string; status: ProviderReceiptStatus };

function notificationAllowedForClinic() {
  // The owner notice is the only event that can still be sent for a deleted clinic.
  return or(
    clinicNotDeleted(notificationEvents.clinicId),
    and(
      eq(notificationEvents.eventType, CLINIC_ACCOUNT_DELETED_EVENT),
      eq(notificationEvents.templateKey, CLINIC_ACCOUNT_DELETED_EVENT),
      eq(notificationEvents.channel, 'email'),
      eq(notificationEvents.recipientType, 'platform_admin'),
      eq(notificationEvents.recipientEmail, PLATFORM_OPERATIONS_EMAIL),
    ),
  );
}

export class NotificationRepository {
  constructor(private readonly db: Database) {}

  findById(clinicId: string, notificationEventId: string) {
    return this.db
      .select()
      .from(notificationEvents)
      .where(
        and(
          eq(notificationEvents.clinicId, clinicId),
          eq(notificationEvents.id, notificationEventId),
        ),
      )
      .limit(1);
  }

  findByDeduplicationKey(clinicId: string, deduplicationKey: string, db: Database = this.db) {
    return db
      .select()
      .from(notificationEvents)
      .where(
        and(
          eq(notificationEvents.clinicId, clinicId),
          eq(notificationEvents.deduplicationKey, deduplicationKey),
        ),
      )
      .limit(1);
  }

  findSentByDeduplicationKey(clinicId: string, deduplicationKey: string) {
    return this.db
      .select()
      .from(notificationEvents)
      .where(
        and(
          eq(notificationEvents.clinicId, clinicId),
          eq(notificationEvents.deduplicationKey, deduplicationKey),
          eq(notificationEvents.status, 'sent'),
        ),
      )
      .limit(1);
  }

  async insertWithDedup(values: typeof notificationEvents.$inferInsert, db: Database = this.db) {
    const isDeletionNotice = values.eventType === CLINIC_ACCOUNT_DELETED_EVENT;
    if (
      isDeletionNotice &&
      (values.templateKey !== CLINIC_ACCOUNT_DELETED_EVENT ||
        values.channel !== 'email' ||
        values.recipientType !== 'platform_admin' ||
        values.recipientEmail !== PLATFORM_OPERATIONS_EMAIL)
    ) {
      return [];
    }

    const clinicIsNotDeleted = clinicNotDeleted(values.clinicId);
    const [clinic] = await db.execute<{ allowed: boolean }>(sql`
      SELECT ${isDeletionNotice ? not(clinicIsNotDeleted) : clinicIsNotDeleted} AS allowed
    `);
    if (!clinic?.allowed) return [];
    if (!values.deduplicationKey) return db.insert(notificationEvents).values(values).returning();
    // The baseline partial unique index arbitrates concurrent publishers. A
    // separate preflight SELECT alone cannot prevent duplicate inserts.
    const inserted = await db
      .insert(notificationEvents)
      .values(values)
      .onConflictDoNothing({
        target: [notificationEvents.clinicId, notificationEvents.deduplicationKey],
        where: sql`${notificationEvents.deduplicationKey} IS NOT NULL`,
      })
      .returning();
    return inserted.length > 0
      ? inserted
      : this.findByDeduplicationKey(values.clinicId, values.deduplicationKey, db);
  }

  async claimForProcessing(clinicId: string, notificationEventId: string) {
    const [row] = await this.db
      .update(notificationEvents)
      .set({
        status: 'processing',
        deliveryLeaseToken: randomUUID(),
        deliveryLeaseExpiresAt: new Date(Date.now() + 120_000),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(notificationEvents.clinicId, clinicId),
          eq(notificationEvents.id, notificationEventId),
          inArray(notificationEvents.status, ['pending', 'failed']),
          notificationAllowedForClinic(),
          lte(notificationEvents.scheduledAt, new Date()),
          sql`${notificationEvents.attemptCount} < ${notificationEvents.maxAttempts}`,
        ),
      )
      .returning();

    return row ?? null;
  }

  async ownsDeliveryLease(event: NotificationEventRow): Promise<boolean> {
    if (!event.deliveryLeaseToken) return false;
    const [row] = await this.db
      .select({ id: notificationEvents.id })
      .from(notificationEvents)
      .where(
        and(
          eq(notificationEvents.clinicId, event.clinicId),
          eq(notificationEvents.id, event.id),
          eq(notificationEvents.status, 'processing'),
          eq(notificationEvents.deliveryLeaseToken, event.deliveryLeaseToken),
          notificationAllowedForClinic(),
        ),
      )
      .limit(1);
    return Boolean(row);
  }

  async markSent(
    clinicId: string,
    notificationEventId: string,
    providerResponse: Record<string, unknown>,
    leaseToken?: string,
  ) {
    const providerMessageId = providerResponse.providerMessageId;
    if (typeof providerMessageId === 'string' && leaseToken) {
      return this.db.transaction(async (transaction) => {
        // Both acceptance and webhook updates first upsert this same row. The
        // conflict-row lock serializes the two transactions in either order.
        const receipt = await this.retainProviderReceipt(transaction, {
          providerMessageId,
          status: 'accepted',
        });
        const row = await this.markSentIn(
          transaction,
          clinicId,
          notificationEventId,
          providerResponse,
          leaseToken,
        );
        if (!row) return null;
        return (
          (await this.applyProviderReceipt(transaction, {
            providerMessageId,
            status: receipt.status,
          })) ?? row
        );
      });
    }
    return this.markSentIn(this.db, clinicId, notificationEventId, providerResponse, leaseToken);
  }

  private async markSentIn(
    db: Database,
    clinicId: string,
    notificationEventId: string,
    providerResponse: Record<string, unknown>,
    leaseToken?: string,
  ) {
    const [row] = await db
      .update(notificationEvents)
      .set({
        status: 'sent',
        sentAt: new Date(),
        providerResponseJson: providerResponse,
        providerMessageId:
          typeof providerResponse.providerMessageId === 'string'
            ? providerResponse.providerMessageId
            : null,
        providerStatus: 'accepted',
        providerUpdatedAt: new Date(),
        deliveryLeaseExpiresAt: null,
        lastError: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(notificationEvents.clinicId, clinicId),
          eq(notificationEvents.id, notificationEventId),
          or(
            and(
              ne(notificationEvents.channel, 'whatsapp'),
              eq(notificationEvents.status, 'processing'),
            ),
            and(
              inArray(notificationEvents.status, ['processing', 'uncertain']),
              eq(
                notificationEvents.deliveryLeaseToken,
                leaseToken ?? '00000000-0000-0000-0000-000000000000',
              ),
            ),
          ),
        ),
      )
      .returning();

    return row ?? null;
  }

  async markFailed(input: {
    clinicId: string;
    notificationEventId: string;
    error: string;
    retryDelayMs?: number;
    leaseToken?: string;
  }) {
    const [current] = await this.findById(input.clinicId, input.notificationEventId);
    if (!current) {
      return null;
    }

    const nextAttemptCount = current.attemptCount + 1;
    const isTerminal = nextAttemptCount >= current.maxAttempts;
    const retryDelayMs = input.retryDelayMs ?? 250 * 2 ** Math.max(current.attemptCount, 0);

    const [row] = await this.db
      .update(notificationEvents)
      .set({
        status: isTerminal ? 'failed' : 'pending',
        attemptCount: nextAttemptCount,
        lastError: input.error,
        scheduledAt: isTerminal ? current.scheduledAt : new Date(Date.now() + retryDelayMs),
        updatedAt: new Date(),
        deliveryLeaseExpiresAt: null,
      })
      .where(
        and(
          eq(notificationEvents.clinicId, input.clinicId),
          eq(notificationEvents.id, input.notificationEventId),
          notificationAllowedForClinic(),
          or(
            ne(notificationEvents.channel, 'whatsapp'),
            and(
              eq(notificationEvents.status, 'processing'),
              eq(
                notificationEvents.deliveryLeaseToken,
                input.leaseToken ?? '00000000-0000-0000-0000-000000000000',
              ),
            ),
          ),
        ),
      )
      .returning();

    return row ?? null;
  }

  async markCancelled(clinicId: string, notificationEventId: string, reason: string) {
    const [row] = await this.db
      .update(notificationEvents)
      .set({
        status: 'cancelled',
        lastError: reason,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(notificationEvents.clinicId, clinicId),
          eq(notificationEvents.id, notificationEventId),
        ),
      )
      .returning();

    return row ?? null;
  }

  async retryNotification(clinicId: string, notificationEventId: string) {
    const [row] = await this.db
      .update(notificationEvents)
      .set({
        status: 'pending',
        attemptCount: 0,
        deliveryLeaseToken: null,
        deliveryLeaseExpiresAt: null,
        scheduledAt: new Date(),
        lastError: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(notificationEvents.clinicId, clinicId),
          eq(notificationEvents.id, notificationEventId),
          inArray(notificationEvents.status, ['failed', 'pending']),
          notificationAllowedForClinic(),
        ),
      )
      .returning();

    return row ?? null;
  }

  findByIdGlobal(notificationEventId: string) {
    return this.db
      .select()
      .from(notificationEvents)
      .where(and(eq(notificationEvents.id, notificationEventId), notificationAllowedForClinic()))
      .limit(1);
  }

  listPendingDue(limit = 50) {
    return this.db
      .select()
      .from(notificationEvents)
      .where(
        and(
          inArray(notificationEvents.status, ['pending', 'failed']),
          notificationAllowedForClinic(),
          lte(notificationEvents.scheduledAt, new Date()),
          sql`${notificationEvents.attemptCount} < ${notificationEvents.maxAttempts}`,
        ),
      )
      .orderBy(notificationEvents.scheduledAt)
      .limit(limit);
  }

  releaseStaleProcessing(olderThan: Date) {
    return this.db
      .update(notificationEvents)
      .set({ status: 'pending', updatedAt: new Date() })
      .where(
        and(
          eq(notificationEvents.status, 'processing'),
          ne(notificationEvents.channel, 'whatsapp'),
          notificationAllowedForClinic(),
          lte(notificationEvents.updatedAt, olderThan),
          sql`${notificationEvents.attemptCount} < ${notificationEvents.maxAttempts}`,
        ),
      )
      .returning({ id: notificationEvents.id });
  }

  async markUncertain(
    clinicId: string,
    notificationEventId: string,
    reason: string,
    leaseToken: string,
  ) {
    const [row] = await this.db
      .update(notificationEvents)
      .set({
        status: 'uncertain',
        lastError: reason,
        deliveryLeaseExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(notificationEvents.clinicId, clinicId),
          eq(notificationEvents.id, notificationEventId),
          eq(notificationEvents.channel, 'whatsapp'),
          eq(notificationEvents.status, 'processing'),
          eq(notificationEvents.deliveryLeaseToken, leaseToken),
        ),
      )
      .returning();
    return row ?? null;
  }

  releaseStaleWhatsAppProcessing(olderThan: Date) {
    // A worker may have sent before crashing. Evolution has no guaranteed
    // idempotency, so never turn an expired WhatsApp lease into another send.
    return this.db
      .update(notificationEvents)
      .set({
        status: 'uncertain',
        lastError: 'WhatsApp delivery confirmation was not received.',
        deliveryLeaseExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(notificationEvents.channel, 'whatsapp'),
          eq(notificationEvents.status, 'processing'),
          clinicNotDeleted(notificationEvents.clinicId),
          or(
            lte(notificationEvents.deliveryLeaseExpiresAt, new Date()),
            lte(notificationEvents.updatedAt, olderThan),
          ),
        ),
      )
      .returning({ id: notificationEvents.id });
  }

  findByProviderMessageId(providerMessageId: string) {
    return this.db
      .select()
      .from(notificationEvents)
      .where(
        and(
          eq(notificationEvents.channel, 'whatsapp'),
          eq(notificationEvents.providerMessageId, providerMessageId),
        ),
      )
      .limit(1);
  }

  private async retainProviderReceipt(db: Database, input: ProviderReceiptInput) {
    const [receipt] = await db
      .insert(whatsappProviderReceipts)
      .values(input)
      .onConflictDoUpdate({
        target: whatsappProviderReceipts.providerMessageId,
        set: {
          // Delivered/read are stronger evidence than a late failure or ACK.
          status: sql`CASE
            WHEN ${whatsappProviderReceipts.status} = 'read' OR excluded.status = 'read' THEN 'read'
            WHEN ${whatsappProviderReceipts.status} = 'delivered' OR excluded.status = 'delivered' THEN 'delivered'
            WHEN ${whatsappProviderReceipts.status} = 'failed' OR excluded.status = 'failed' THEN 'failed'
            WHEN ${whatsappProviderReceipts.status} = 'sent' OR excluded.status = 'sent' THEN 'sent'
            ELSE 'accepted' END`,
          updatedAt: new Date(),
        },
      })
      .returning();
    if (!receipt) throw new Error('WhatsApp delivery receipt could not be retained.');
    return receipt;
  }

  async recordProviderReceipt(input: ProviderReceiptInput) {
    return this.db.transaction(async (transaction) => {
      const receipt = await this.retainProviderReceipt(transaction, input);
      return this.applyProviderReceipt(transaction, {
        providerMessageId: input.providerMessageId,
        status: receipt.status,
      });
    });
  }

  private async applyProviderReceipt(db: Database, input: ProviderReceiptInput) {
    const successful = input.status !== 'failed';
    const [row] = await db
      .update(notificationEvents)
      .set({
        providerStatus: input.status,
        providerUpdatedAt: new Date(),
        updatedAt: new Date(),
        ...(successful
          ? {
              status: 'sent',
              sentAt: sql`coalesce(${notificationEvents.sentAt}, now())`,
              lastError: null,
            }
          : {
              status: 'failed',
              attemptCount: sql`${notificationEvents.maxAttempts}`,
              lastError: 'WhatsApp provider reported delivery failure.',
            }),
      })
      .where(
        and(
          eq(notificationEvents.channel, 'whatsapp'),
          eq(notificationEvents.providerMessageId, input.providerMessageId),
          clinicNotDeleted(notificationEvents.clinicId),
          // Ignore late acknowledgements which would move delivered/read backwards.
          sql`CASE ${notificationEvents.providerStatus} WHEN 'read' THEN 4 WHEN 'delivered' THEN 3 WHEN 'failed' THEN 3 WHEN 'sent' THEN 2 WHEN 'accepted' THEN 1 ELSE 0 END
        <= ${input.status === 'read' ? 4 : input.status === 'delivered' ? 3 : input.status === 'sent' || input.status === 'failed' ? 2 : 1}`,
        ),
      )
      .returning();
    return row ?? null;
  }

  listByClinicAndTypes(clinicId: string, eventTypes: string[]) {
    return this.db
      .select()
      .from(notificationEvents)
      .where(
        and(
          eq(notificationEvents.clinicId, clinicId),
          inArray(notificationEvents.eventType, eventTypes),
        ),
      )
      .orderBy(notificationEvents.createdAt);
  }
}
