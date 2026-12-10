import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyRequest } from 'fastify';
import type { DatabaseConnection, Repositories } from '@vaidya/db';
import { SarvamToolsController } from '../src/modules/sarvam-tools/sarvam-tools.controller';
import { CallInboxService } from '../src/modules/call-inbox/call-inbox.service';

const CLINIC_ID = '00000000-0000-0000-0000-000000000001';
const CALL_ID = '00000000-0000-0000-0000-000000000002';
const NOW = new Date('2026-12-03T10:00:00Z');
afterEach(() => vi.useRealTimers());

describe('Sarvam record-call to inbox', () => {
  it.each([
    ['Appointment Booked', 'appointment_booked'],
    ['appointment_rescheduled', 'appointment_rescheduled'],
    ['appointment_cancelled', 'appointment_cancelled'],
    ['General Enquiry', 'general_inquiry'],
    ['completed', 'other'],
    ['reschedule_requested', 'other'],
    [undefined, 'other'],
  ])('shows the saved summary when record-call receives outcome %s', async (outcome, expected) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    const saved: Record<string, unknown>[] = [];
    const createCall = vi.fn(async (input: Record<string, unknown>) => {
      const row = {
        id: CALL_ID,
        clinicId: CLINIC_ID,
        sessionId: null,
        patientId: null,
        patientName: null,
        provider: null,
        providerCallId: null,
        startedAt: null,
        endedAt: null,
        durationSeconds: null,
        recordingUrl: null,
        recordingStorageKey: null,
        recordingExpiresAt: null,
        recordingDeletedAt: null,
        transcriptExpiresAt: null,
        createdAppointmentRequestId: null,
        createdCallbackRequestId: null,
        linkedAppointmentStart: null,
        createdAt: NOW,
        updatedAt: NOW,
        ...input,
      };
      saved.push(row);
      return [row];
    });
    const controller = Object.create(SarvamToolsController.prototype) as SarvamToolsController;
    Object.defineProperty(controller, 'repos', { value: { voice: { createCall } } });
    const summary = 'The caller discussed a visit and asked about appointment availability.';
    await expect(
      controller.recordCall(
        {
          clinic_id: CLINIC_ID,
          patient_phone: '9876543210',
          summary,
          ...(outcome ? { outcome } : {}),
        },
        { headers: {} } as FastifyRequest,
      ),
    ).resolves.toMatchObject({ success: true, callId: CALL_ID });

    const service = new CallInboxService({ db: {} } as DatabaseConnection);
    Object.defineProperty(service, 'repos', {
      value: {
        callInbox: { listCalls: vi.fn().mockResolvedValue(saved) },
      } as unknown as Repositories,
    });
    const { items } = await service.list({ clinicId: CLINIC_ID, limit: 200 });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: CALL_ID,
      source_type: 'call',
      summary,
      outcome: expected,
      occurred_at: NOW.toISOString(),
    });
  });
});
