import { describe, expect, it, vi } from 'vitest';
import { NotificationOutboxService } from '../src/modules/notification/notification-outbox.service';

function event(overrides: Record<string, unknown> = {}) {
  return {
    id: '00000000-0000-4000-8000-000000000501',
    clinicId: '00000000-0000-4000-8000-000000000001',
    recipientType: 'clinic_admin',
    recipientPhone: '9876543210',
    recipientEmail: 'admin@example.test',
    channel: 'email',
    templateKey: 'portal.major_update',
    payloadJson: { summary: 'Schedule updated.' },
    status: 'pending',
    attemptCount: 0,
    updatedAt: new Date('2026-11-26T04:00:00Z'),
    ...overrides,
  };
}

function setup(rows: ReturnType<typeof event>[]) {
  const service = Object.create(NotificationOutboxService.prototype) as NotificationOutboxService;
  const releaseStaleProcessing = vi.fn().mockResolvedValue([]);
  const listPendingDue = vi.fn().mockResolvedValue(rows);
  const enqueue = vi.fn().mockResolvedValue('queue-job-id');
  Reflect.set(service, 'repos', { notification: { releaseStaleProcessing, listPendingDue } });
  Reflect.set(service, 'queueService', { enqueue });
  return { service, releaseStaleProcessing, listPendingDue, enqueue };
}

describe('persisted notification recovery', () => {
  it('recovers due events using email addresses and a stable BullMQ-compatible identity', async () => {
    const { service, enqueue, releaseStaleProcessing } = setup([event()]);
    await expect(service.recoverPending()).resolves.toEqual({ queued: 1, failed: 0 });
    expect(releaseStaleProcessing).toHaveBeenCalledWith(expect.any(Date));
    const queued = enqueue.mock.calls[0]![0];
    expect(queued.jobId).not.toContain(':');
    expect(queued.payload).toMatchObject({
      recipient: 'admin@example.test',
      clinic_id: event().clinicId,
    });
    await service.recoverPending();
    expect(enqueue.mock.calls[1]![0].jobId).toBe(queued.jobId);
  });

  it('changes queue identity for a new retry and isolates queue failures', async () => {
    const { service, enqueue } = setup([
      event(),
      event({ updatedAt: new Date('2026-11-26T04:01:00Z') }),
    ]);
    enqueue.mockRejectedValueOnce(new Error('queue unavailable'));
    await expect(service.recoverPending()).resolves.toEqual({ queued: 1, failed: 1 });
    expect(enqueue.mock.calls[0]![0].jobId).not.toBe(enqueue.mock.calls[1]![0].jobId);
    await expect(service.recoverPending()).resolves.toEqual({ queued: 2, failed: 0 });
  });

  it('prevents overlapping scans and releases the guard after a database error', async () => {
    const { service, listPendingDue } = setup([]);
    let finish!: (rows: never[]) => void;
    listPendingDue.mockReturnValueOnce(
      new Promise<never[]>((resolve) => {
        finish = resolve;
      }),
    );
    const pending = service.recoverPending();
    await Promise.resolve();
    await expect(service.recoverPending()).resolves.toEqual({ queued: 0, failed: 0 });
    finish([]);
    await pending;
    listPendingDue.mockRejectedValueOnce(new Error('database unavailable'));
    await expect(service.recoverPending()).rejects.toThrow('database unavailable');
    await expect(service.recoverPending()).resolves.toEqual({ queued: 0, failed: 0 });
  });
});
