import { PgDialect, getTableConfig } from 'drizzle-orm/pg-core';
import { type SQL } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { type Database } from '../src/client';
import { NotificationRepository } from '../src/repositories/notification.repository';
import { whatsappProviderReceipts } from '../src/schema';

type Status = 'accepted' | 'sent' | 'failed' | 'delivered' | 'read';
type Event = { status: string; providerMessageId: string | null; providerStatus: Status | null };
const rank: Record<Status, number> = { accepted: 1, sent: 2, failed: 3, delivered: 4, read: 5 };
const dialect = new PgDialect();
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** Simulates PostgreSQL conflict-row locks, held through transaction commit/rollback. */
function harness(pauseFirst = false) {
  const state: { receipt: Status | null; event: Event } = {
    receipt: null,
    event: { status: 'processing', providerMessageId: null, providerStatus: null },
  };
  let previousLock = Promise.resolve();
  const firstLocked = deferred();
  const releaseFirst = deferred();
  const trace: string[] = [];
  const conflictStatements: SQL[] = [];
  let first = true;
  let failUpdate = false;
  const db = {
    transaction: async (work: (tx: Database) => Promise<unknown>) => {
      let releaseLock: (() => void) | undefined;
      let receipt: Status | null = null;
      let event = { ...state.event };
      const tx = {
        insert: () => ({
          values: (input: { providerMessageId: string; status: Status }) => ({
            onConflictDoUpdate: (options: { set: { status: SQL } }) => ({
              returning: async () => {
                expect(input).toEqual({
                  providerMessageId: 'provider-message',
                  status: input.status,
                });
                const gate = deferred();
                const wait = previousLock;
                previousLock = gate.promise;
                await wait;
                releaseLock = gate.resolve;
                event = { ...state.event };
                receipt =
                  !state.receipt || rank[input.status] > rank[state.receipt]
                    ? input.status
                    : state.receipt;
                conflictStatements.push(options.set.status);
                trace.push(`receipt:${input.status}`);
                if (first) {
                  first = false;
                  firstLocked.resolve();
                  if (pauseFirst) await releaseFirst.promise;
                }
                return [{ providerMessageId: input.providerMessageId, status: receipt }];
              },
            }),
          }),
        }),
        update: () => ({
          set: (values: Partial<Event>) => ({
            where: () => ({
              returning: async () => {
                if (!releaseLock) throw new Error('Event update preceded receipt row lock');
                if (failUpdate) throw new Error('Database write failed');
                trace.push(`event:${values.providerStatus}`);
                if (values.providerMessageId) {
                  event = { ...event, ...values };
                  return [event];
                }
                if (!event.providerMessageId) return [];
                event = { ...event, ...values };
                return [event];
              },
            }),
          }),
        }),
      } as unknown as Database;
      try {
        const result = await work(tx);
        state.receipt = receipt;
        state.event = event;
        return result;
      } finally {
        releaseLock?.();
      }
    },
  } as unknown as Database;
  return {
    state,
    trace,
    conflictStatements,
    firstLocked,
    releaseFirst,
    repository: new NotificationRepository(db),
    failUpdates: () => {
      failUpdate = true;
    },
  };
}

describe('durable WhatsApp receipt ordering', () => {
  it('stores only the opaque provider ID, normalized status and timestamps with browser access disabled', () => {
    const table = getTableConfig(whatsappProviderReceipts);
    expect(table.columns.map((column) => column.name)).toEqual([
      'provider_message_id',
      'status',
      'created_at',
      'updated_at',
    ]);
    expect(table.enableRLS).toBe(true);
    expect(table.primaryKeys).toEqual([]); // The message-ID column itself is the primary key.
    expect(table.columns[0]?.primary).toBe(true);
  });

  it.each(['read', 'delivered', 'failed'] as const)(
    'replays an early %s receipt after send acceptance, without needing another callback',
    async (status) => {
      const h = harness();
      expect(
        await h.repository.recordProviderReceipt({ providerMessageId: 'provider-message', status }),
      ).toBeNull();
      expect(h.state.receipt).toBe(status);
      expect(h.state.event.providerMessageId).toBeNull();
      const event = await h.repository.markSent(
        'clinic',
        'event',
        { providerMessageId: 'provider-message' },
        'lease',
      );
      expect(event?.providerStatus).toBe(status);
      expect(h.state.event.providerStatus).toBe(status);
      expect(h.state.event.status).toBe(status === 'failed' ? 'failed' : 'sent');
    },
  );

  it.each(['webhook', 'acceptance'] as const)(
    'serializes concurrent callbacks and acceptance when %s gets the receipt row first',
    async (first) => {
      const h = harness(true);
      const callback = () =>
        h.repository.recordProviderReceipt({
          providerMessageId: 'provider-message',
          status: 'read',
        });
      const acceptance = () =>
        h.repository.markSent(
          'clinic',
          'event',
          { providerMessageId: 'provider-message' },
          'lease',
        );
      const initial = first === 'webhook' ? callback() : acceptance();
      await h.firstLocked.promise;
      const concurrent = first === 'webhook' ? acceptance() : callback();
      await Promise.resolve();
      expect(h.trace).toEqual([first === 'webhook' ? 'receipt:read' : 'receipt:accepted']);
      h.releaseFirst.resolve();
      await Promise.all([initial, concurrent]);
      expect(h.state.event.providerStatus).toBe('read');
      expect(h.state.receipt).toBe('read');
      expect(h.state.event.status).toBe('sent');
      const sql = dialect.sqlToQuery(h.conflictStatements[0]!).sql;
      expect(sql).toContain('excluded.status');
      expect(sql.indexOf("'read'")).toBeLessThan(sql.indexOf("'failed'"));
      expect(sql.indexOf("'delivered'")).toBeLessThan(sql.indexOf("'sent'"));
    },
  );

  it('preserves stronger delivery evidence across repeated and late statuses', async () => {
    const h = harness();
    await h.repository.markSent(
      'clinic',
      'event',
      { providerMessageId: 'provider-message' },
      'lease',
    );
    for (const status of ['read', 'sent', 'failed', 'accepted', 'delivered', 'read'] as const) {
      await h.repository.recordProviderReceipt({ providerMessageId: 'provider-message', status });
      expect(h.state.event.providerStatus).toBe('read');
      expect(h.state.receipt).toBe('read');
    }
  });

  it('rolls back the receipt together with the event update if persistence fails', async () => {
    const h = harness();
    h.failUpdates();
    await expect(
      h.repository.recordProviderReceipt({ providerMessageId: 'provider-message', status: 'read' }),
    ).rejects.toThrow('Database write failed');
    expect(h.state.receipt).toBeNull();
    expect(h.state.event.providerStatus).toBeNull();
  });
});
