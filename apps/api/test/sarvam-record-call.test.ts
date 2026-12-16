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
  it('accepts only keys scoped to the existing call', async () => {
    const key = `recordings/${CLINIC_ID}/${CALL_ID}/audio.mp3`;
    const anotherCallId = '00000000-0000-0000-0000-000000000003';
    const voice = {
      findCallById: vi.fn().mockResolvedValue([{ id: CALL_ID }]),
      updateCall: vi.fn().mockResolvedValue([{ id: CALL_ID }]),
      createCall: vi.fn(),
    };
    const controller = Object.create(SarvamToolsController.prototype) as SarvamToolsController;
    Object.defineProperty(controller, 'repos', { value: { voice } });
    const request = { headers: {} } as FastifyRequest;
    const body = { clinic_id: CLINIC_ID, call_id: CALL_ID, summary: 'Call summary' };

    await expect(controller.recordCall({ ...body, recording_storage_key: key }, request))
      .resolves.toMatchObject({ success: true, action: 'updated' });
    expect(voice.updateCall).toHaveBeenCalledWith(CLINIC_ID, CALL_ID, expect.objectContaining({ recordingStorageKey: key }));
    await expect(controller.recordCall({ ...body, recording_storage_key: `recordings/${CLINIC_ID}/${anotherCallId}/audio.mp3` }, request))
      .resolves.toEqual({ error: 'invalid_recording_storage_key' });
    expect(voice.updateCall).toHaveBeenCalledOnce();
    expect(voice.createCall).not.toHaveBeenCalled();
  });

  it('updates the recorded name without writing a patient ID or clearing an omitted name', async () => {
    const voice = {
      findCallById: vi.fn().mockResolvedValue([{ id: CALL_ID }]),
      updateCall: vi.fn().mockResolvedValue([{ id: CALL_ID }]),
    };
    const controller = Object.create(SarvamToolsController.prototype) as SarvamToolsController;
    Object.defineProperty(controller, 'repos', { value: { voice } });
    const request = { headers: {} } as FastifyRequest;
    const body = { clinic_id: CLINIC_ID, call_id: CALL_ID, summary: 'Updated call summary' };

    await controller.recordCall(
      { ...body, patient_name: '  Updated Name  ', patient_id: CALL_ID },
      request,
    );
    expect(voice.updateCall).toHaveBeenLastCalledWith(CLINIC_ID, CALL_ID, {
      clinicId: CLINIC_ID,
      patientName: 'Updated Name',
      summary: body.summary,
    });

    await controller.recordCall(body, request);
    expect(voice.updateCall).toHaveBeenLastCalledWith(CLINIC_ID, CALL_ID, {
      clinicId: CLINIC_ID,
      summary: body.summary,
    });
  });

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
          caller_phone: '9876543210',
          patient_phone: '9888888888',
          summary,
          ...(outcome ? { outcome } : {}),
        },
        { headers: {} } as FastifyRequest,
      ),
    ).resolves.toMatchObject({ success: true, callId: CALL_ID });

    const service = new CallInboxService(
      { db: {} } as DatabaseConnection,
      { DEFAULT_RECORDING_RETENTION_DAYS: 10 } as ConstructorParameters<typeof CallInboxService>[1],
    );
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
      patient_phone: '9876543210',
      summary,
      outcome: expected,
      occurred_at: NOW.toISOString(),
    });
  });
});
