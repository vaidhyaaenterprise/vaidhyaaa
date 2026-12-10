import { describe, expect, it, vi } from 'vitest';
import { NotificationOutboxService } from '../src/modules/notification/notification-outbox.service';
import * as background from '../src/common/jobs/background-work';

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
  Reflect.set(service, 'logger', { log: vi.fn(), warn: vi.fn() });
  const releaseStaleProcessing = vi.fn().mockResolvedValue([]);
  const releaseStaleWhatsAppProcessing = vi.fn().mockResolvedValue([]);
  const listPendingDue = vi.fn().mockResolvedValue(rows);
  const enqueue = vi.fn().mockResolvedValue('queue-job-id');
  const markCancelled = vi.fn().mockResolvedValue({ status: 'cancelled' });
  Reflect.set(service, 'repos', {
    notification: {
      releaseStaleProcessing,
      releaseStaleWhatsAppProcessing,
      listPendingDue,
      markCancelled,
    },
  });
  Reflect.set(service, 'queueService', { enqueue });
  return {
    service,
    releaseStaleProcessing,
    releaseStaleWhatsAppProcessing,
    listPendingDue,
    enqueue,
    markCancelled,
  };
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

  it('quarantines old WhatsApp types and excludes uncertain or in-flight events from redispatch', async () => {
    const h = setup([
      event({ channel: 'whatsapp', templateKey: 'patient.confirmed' }),
      event({ channel: 'whatsapp', templateKey: 'whatsapp.otp' }),
      event({ channel: 'whatsapp', templateKey: 'whatsapp.major_update' }),
      event({ channel: 'whatsapp', templateKey: 'whatsapp.booking.patient', status: 'uncertain' }),
      event({ channel: 'whatsapp', templateKey: 'whatsapp.booking.patient', status: 'processing' }),
    ]);
    await h.service.recoverPending();
    expect(h.releaseStaleWhatsAppProcessing).toHaveBeenCalledWith(expect.any(Date));
    expect(h.markCancelled).toHaveBeenCalledTimes(3);
    expect(h.enqueue).not.toHaveBeenCalled();
  });

  it('persists transactional work using the caller transaction without starting delivery', async () => {
    const h = setup([]);
    const insertWithDedup = vi.fn().mockResolvedValue([event()]);
    Reflect.set(h.service, 'repos', { notification: { insertWithDedup } });
    const transaction = {} as never;
    const input = {
      clinicId: event().clinicId,
      eventType: 'appointment.created',
      recipientType: 'patient' as const,
      recipientPhone: '9876543210',
      channel: 'whatsapp' as const,
      templateKey: 'whatsapp.booking.patient',
      payload: { appointment_id: 'appointment-1' },
    };
    const schedule = vi
      .spyOn(background, 'scheduleBackgroundWork')
      .mockImplementation(() => undefined);
    try {
      await expect(
        h.service.enqueue(input, { db: transaction, deferQueue: true }),
      ).resolves.toEqual(event());
      expect(insertWithDedup).toHaveBeenCalledWith(
        expect.objectContaining({ eventType: 'appointment.created' }),
        transaction,
      );
      expect(schedule).not.toHaveBeenCalled();
      expect(h.enqueue).not.toHaveBeenCalled();
      insertWithDedup.mockRejectedValueOnce(new Error('transaction write failed'));
      await expect(h.service.enqueue(input, { db: transaction, deferQueue: true })).rejects.toThrow(
        'transaction write failed',
      );
    } finally {
      schedule.mockRestore();
    }
  });

  it('does not persist OTP secrets or extra WhatsApp message types in the outbox', async () => {
    const h = setup([]);
    const insertWithDedup = vi.fn();
    Reflect.set(h.service, 'repos', { notification: { insertWithDedup } });
    for (const templateKey of [
      'whatsapp.otp',
      'whatsapp.major_update',
      'portal.settings_changed',
      'patient.confirmed',
    ]) {
      await expect(
        h.service.enqueue({
          clinicId: event().clinicId,
          eventType: 'appointment.created',
          recipientType: 'patient',
          channel: 'whatsapp',
          templateKey,
          payload: { otp: '123456' },
        }),
      ).resolves.toBeNull();
    }
    expect(insertWithDedup).not.toHaveBeenCalled();
  });
});
