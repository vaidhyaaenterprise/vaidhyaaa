import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DatabaseConnection, Repositories } from '@vaidya/db';

import { CallInboxService } from '../src/modules/call-inbox/call-inbox.service';

const CLINIC_ID = '00000000-0000-0000-0000-000000000001';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-09-23T12:00:00Z'));
});

afterEach(() => vi.useRealTimers());

function date(hour: number) {
  return new Date(`2026-09-22T${String(hour).padStart(2, '0')}:00:00.000Z`);
}

function call(
  id: string,
  outcome: string | null,
  hour: number,
  summary: string | null = `${outcome} summary`,
) {
  return {
    id,
    clinicId: CLINIC_ID,
    sessionId: `session-${id}`,
    patientPhone: '9876543210',
    patientId: null,
    patientName: 'Patient',
    provider: 'sarvam',
    providerCallId: `provider-${id}`,
    startedAt: date(hour),
    endedAt: date(hour + 1),
    durationSeconds: 60,
    outcome,
    summary,
    recordingUrl: null,
    recordingStorageKey: null,
    recordingExpiresAt: null,
    recordingDeletedAt: null,
    transcriptExpiresAt: null,
    createdAppointmentRequestId: null,
    createdCallbackRequestId: null,
    linkedAppointmentStart: null,
    createdAt: date(hour),
    updatedAt: date(hour),
  };
}

function makeService(calls: unknown[] = []) {
  const service = new CallInboxService({ db: {} } as DatabaseConnection);
  const callInbox = {
    listCalls: vi.fn().mockResolvedValue(calls),
    listVoiceAppointmentBookings: vi.fn(),
    listAppointmentCallActions: vi.fn(),
    listCallbackRequests: vi.fn(),
    listEmergencyIncidents: vi.fn(),
    listVoiceInquiryMessages: vi.fn(),
  } as unknown as Repositories['callInbox'];
  (service as unknown as { repos: Repositories }).repos = {
    callInbox,
  } as Repositories;
  return { service, callInbox };
}

describe('CallInboxService', () => {
  it('reads only post-call records within the fixed 30-day window', async () => {
    const { service, callInbox } = makeService();

    await service.list({
      clinicId: CLINIC_ID,
      limit: 200,
      from: new Date('2020-01-01'),
      to: new Date('2030-01-01'),
    });

    expect(callInbox.listCalls).toHaveBeenCalledWith(CLINIC_ID, {
      from: new Date('2026-08-24T12:00:00Z'),
      to: new Date('2026-09-23T12:00:00Z'),
    });
    expect(callInbox.listVoiceAppointmentBookings).not.toHaveBeenCalled();
    expect(callInbox.listAppointmentCallActions).not.toHaveBeenCalled();
    expect(callInbox.listCallbackRequests).not.toHaveBeenCalled();
    expect(callInbox.listEmergencyIncidents).not.toHaveBeenCalled();
    expect(callInbox.listVoiceInquiryMessages).not.toHaveBeenCalled();
  });

  it('keeps the exact cutoff and null-start fallback but excludes older or future calls', async () => {
    const old = {
      ...call('old', 'general_inquiry', 1),
      startedAt: new Date('2026-08-24T11:59:59.999Z'),
    };
    const boundary = { ...old, id: 'boundary', startedAt: new Date('2026-08-24T12:00:00Z') };
    const fallback = {
      ...old,
      id: 'fallback',
      startedAt: null,
      createdAt: new Date('2026-08-24T12:00:00Z'),
    };
    const future = { ...old, id: 'future', startedAt: new Date('2026-09-24T00:00:00Z') };
    const { service } = makeService([old, boundary, fallback, future]);

    const result = await service.list({ clinicId: CLINIC_ID, limit: 200 });

    expect(result.items.map((item) => item.id)).toEqual(['fallback', 'boundary']);
  });

  it('allows narrower ranges and avoids querying a wholly expired range', async () => {
    const { service, callInbox } = makeService();

    await service.list({ clinicId: CLINIC_ID, limit: 200, from: date(1), to: date(5) });
    expect(callInbox.listCalls).toHaveBeenCalledWith(CLINIC_ID, { from: date(1), to: date(5) });

    vi.mocked(callInbox.listCalls).mockClear();
    await expect(
      service.list({ clinicId: CLINIC_ID, limit: 200, to: new Date('2026-01-01') }),
    ).resolves.toEqual({ items: [], next_cursor: null });
    expect(callInbox.listCalls).not.toHaveBeenCalled();
  });

  it('emits only recognized call rows with a nonblank post-call summary', async () => {
    const exactSummary = '  Patient asked about clinic timings.  ';
    const { service } = makeService([
      call('post-call-summary', 'general_inquiry', 5, exactSummary),
      call('missing-summary', 'appointment_booked', 4, null),
      call('blank-summary', 'callback_requested', 3, '   '),
      call('transport-state', 'completed', 2, 'Transport event summary'),
      call('missing-outcome', null, 1, 'Summary without a business outcome'),
    ]);

    const result = await service.list({ clinicId: CLINIC_ID, limit: 200 });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      id: 'post-call-summary',
      source_type: 'call',
      source_id: 'post-call-summary',
      outcome: 'general_inquiry',
      action_needed: 'none',
      summary: exactSummary,
    });
  });

  it('preserves call links without replacing the post-call row with an operational record', async () => {
    const linked = {
      ...call('linked-call', 'appointment_booked', 3, 'Booking completed during the call.'),
      createdAppointmentRequestId: 'appointment-request-1',
      createdCallbackRequestId: 'callback-request-1',
      linkedAppointmentStart: '2026-09-25 09:30:00',
    };
    const { service } = makeService([linked]);

    const [item] = (await service.list({ clinicId: CLINIC_ID, limit: 200 })).items;

    expect(item).toMatchObject({
      id: 'linked-call',
      call_id: 'linked-call',
      source_type: 'call',
      created_appointment_request_id: 'appointment-request-1',
      created_callback_request_id: 'callback-request-1',
      appointment_start: '2026-09-25 09:30:00',
      summary: 'Booking completed during the call.',
    });
  });

  it('normalizes aliases, applies outcome filters with OR semantics, then sorts and limits', async () => {
    const { service } = makeService([
      call('older-booked', 'booked', 2),
      call('newer-cancelled', 'canceled', 4),
      call('filtered-emergency', 'emergency_case', 5),
      call('middle-booked', 'appointment_created', 3),
    ]);

    const result = await service.list({
      clinicId: CLINIC_ID,
      outcomes: ['appointment_booked', 'appointment_cancelled'],
      limit: 2,
    });

    expect(result.items.map((item) => [item.id, item.outcome])).toEqual([
      ['newer-cancelled', 'appointment_cancelled'],
      ['middle-booked', 'appointment_booked'],
    ]);
  });
});
