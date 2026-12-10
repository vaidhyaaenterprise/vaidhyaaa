import { createHash, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { type ApiEnv } from '@vaidya/config';
import { createRepositories, type DatabaseConnection, type Repositories } from '@vaidya/db';
import { AppError } from '@vaidya/shared';
import { API_ENV } from '../../config/api-config.module';
import { DATABASE_CONNECTION } from '../database/database.module';

export const EVOLUTION_WEBHOOK_SECRET_HEADER = 'x-evolution-webhook-secret';

const RECEIPT_STATUSES = {
  ERROR: 'failed',
  PENDING: 'accepted',
  SERVER_ACK: 'sent',
  DELIVERY_ACK: 'delivered',
  READ: 'read',
  PLAYED: 'read',
} as const;

function object(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function invalid(): never {
  throw new AppError('VALIDATION_ERROR', 'Invalid WhatsApp delivery status callback.');
}

/** Accepts only status metadata; message bodies and provider credentials are discarded. */
@Injectable()
export class EvolutionWebhookService {
  private readonly repos: Repositories;

  constructor(
    @Inject(API_ENV) private readonly env: ApiEnv,
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
  ) {
    this.repos = createRepositories(connection.db);
  }

  private authorize(secret: unknown): void {
    const expected = this.env.EVOLUTION_WEBHOOK_SECRET ?? this.env.EVOLUTION_API_KEY;
    if (
      !this.env.EVOLUTION_ENABLED ||
      !expected ||
      typeof secret !== 'string' ||
      !secret ||
      secret.length > 4096 ||
      !timingSafeEqual(
        createHash('sha256').update(secret).digest(),
        createHash('sha256').update(expected).digest(),
      )
    )
      throw new AppError('UNAUTHORIZED', 'A valid WhatsApp callback secret is required.');
  }

  async handle(body: unknown, secret: unknown) {
    this.authorize(secret);
    const envelope = object(body);
    if (!envelope) invalid();
    if (!this.env.EVOLUTION_INSTANCE || envelope.instance !== this.env.EVOLUTION_INSTANCE.trim())
      throw new AppError('FORBIDDEN', 'This WhatsApp callback instance is not permitted.');
    if (envelope.event !== 'messages.update') return { received: true, updated: 0, ignored: 1 };
    const updates = Array.isArray(envelope.data) ? envelope.data : [envelope.data];
    if (updates.length > 100) invalid();
    const receipts: {
      providerMessageId: string;
      status: (typeof RECEIPT_STATUSES)[keyof typeof RECEIPT_STATUSES];
    }[] = [];
    let ignored = 0;
    const seen = new Set<string>();
    for (const update of updates) {
      const data = object(update);
      if (!data) invalid();
      // Evolution emits incoming and outgoing message updates. Only our sends have receipts.
      if (data.fromMe !== true) {
        ignored += 1;
        continue;
      }
      if (typeof data.status !== 'string') invalid();
      const status = Object.hasOwn(RECEIPT_STATUSES, data.status)
        ? RECEIPT_STATUSES[data.status as keyof typeof RECEIPT_STATUSES]
        : undefined;
      if (!status) {
        ignored += 1;
        continue;
      }
      const id = data.keyId;
      if (typeof id !== 'string' || !id || id.length > 500 || /[\p{Cc}\s]/u.test(id)) invalid();
      const key = `${id}:${status}`;
      if (seen.has(key)) {
        ignored += 1;
        continue;
      }
      seen.add(key);
      receipts.push({ providerMessageId: id, status });
    }
    let updated = 0;
    try {
      for (const receipt of receipts) {
        const event = await this.repos.notification.recordProviderReceipt(receipt);
        if (event) updated += 1;
        else ignored += 1;
      }
    } catch {
      // Provider payloads and database parameters must never reach exception logs.
      throw new AppError('INTERNAL_ERROR', 'WhatsApp delivery status could not be saved.');
    }
    return { received: true, updated, ignored };
  }
}
