import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DatabaseConnection, Repositories } from '@vaidya/db';
import type { ApiEnv } from '@vaidya/config';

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
    callerPhone: '9876543210',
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
  const service = new CallInboxService(
    { db: {} } as DatabaseConnection,
    { DEFAULT_RECORDING_RETENTION_DAYS: 10 } as ApiEnv,
  );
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
    clinics: { findClinicSettings: vi.fn().mockResolvedValue([{ recordingRetentionDays: 1 }]) },
  } as unknown as Repositories;
  return { service, callInbox };
}

describe('CallInboxService', () => {
  it('hides expired recording links and keys before scheduled cleanup while keeping summaries', async () => {
    const recordingUrl = 'https://media.example.test/recording';
    const activeKey = `recordings/${CLINIC_ID}/active/audio.mp3`;
    const { service } = makeService([
      { ...call('active', 'general_inquiry', 16), recordingUrl, recordingStorageKey: activeKey, recordingExpiresAt: new Date('2026-09-23T12:00:01Z') },
      { ...call('expired', 'general_inquiry', 15), recordingUrl, recordingStorageKey: `recordings/${CLINIC_ID}/expired/audio.mp3`, recordingExpiresAt: new Date() },
      { ...call('unscoped', 'general_inquiry', 14), recordingUrl, recordingStorageKey: 'recordings/unscoped-audio.mp3' },
      { ...call('external', 'general_inquiry', 13), recordingUrl },
      { ...call('legacy', 'general_inquiry', 11), recordingUrl, recordingStorageKey: `recordings/${CLINIC_ID}/legacy/audio.mp3` },
    ]);
    const result = await service.list({ clinicId: CLINIC_ID, limit: 100 });
    expect(result.items).toMatchObject([
      { id: 'active', recording_url: recordingUrl, recording_storage_key: activeKey },
      { id: 'expired', summary: 'general_inquiry summary', recording_url: null, recording_storage_key: null },
      { id: 'unscoped', recording_url: null, recording_storage_key: null },
      { id: 'external', recording_url: recordingUrl, recording_storage_key: null },
      { id: 'legacy', recording_url: null, recording_storage_key: null },
    ]);
  });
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
    const future = {
      ...old,
      id: 'future',
      startedAt: new Date('2026-09-24T00:00:00Z'),
      createdAt: new Date('2026-09-24T00:00:00Z'),
    };
    const { service } = makeService([old, boundary, fallback, future]);

    const result = await service.list({ clinicId: CLINIC_ID, limit: 200 });

    expect(result.items.map((item) => item.id)).toEqual(['fallback', 'boundary']);
  });

  it('preserves a supplied IST start for display while keeping the feed timestamp stable', async () => {
    vi.setSystemTime(new Date('2026-12-03T16:57:00Z'));
    const createdAt = new Date('2026-12-03T16:28:00Z');
    const startedAt = new Date('2026-12-03T21:54:00Z');
    const { service } = makeService([
      {
        ...call('rescheduled-call', 'appointment_rescheduled', 1, 'Caller requested a new slot.'),
        startedAt,
        endedAt: new Date('2026-12-03T21:58:00Z'),
        createdAt,
        updatedAt: createdAt,
      },
    ]);

    const result = await service.list({ clinicId: CLINIC_ID, limit: 200 });
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      id: 'rescheduled-call',
      outcome: 'appointment_rescheduled',
      occurred_at: createdAt.toISOString(),
      occurred_at_local: '2026-12-03T21:54:00',
      started_at: startedAt.toISOString(),
    });

    // It must not jump to the bad provider time once that time has passed.
    vi.setSystemTime(new Date('2026-12-04T10:00:00Z'));
    const later = await service.list({ clinicId: CLINIC_ID, limit: 200 });
    expect(later.items[0]?.occurred_at).toBe(createdAt.toISOString());
    expect(later.items[0]?.occurred_at_local).toBe('2026-12-03T21:54:00');
  });

  it('uses the saved clinic wall clock even when the feed falls back to receipt time', async () => {
    const startedAt = new Date('2026-09-22T18:40:00Z');
    const createdAt = new Date('2026-09-22T18:39:00Z');
    const { service } = makeService([
      {
        ...call('drift', 'general_inquiry', 18),
        clinicTimezone: 'Asia/Kolkata',
        startedAt,
        startedAtLocal: '2026-09-23 00:10:00',
        createdAt,
      },
    ]);

    const { items } = await service.list({ clinicId: CLINIC_ID, limit: 200 });
    expect(items).toMatchObject([
      {
        occurred_at: createdAt.toISOString(),
        occurred_at_local: '2026-09-23T00:10:00',
        started_at: startedAt.toISOString(),
      },
    ]);
  });

  it('uses the clinic timezone for older calls with an unambiguous instant', async () => {
    const { service } = makeService([
      { ...call('tokyo', 'general_inquiry', 16), clinicTimezone: 'Asia/Tokyo' },
    ]);
    const { items } = await service.list({ clinicId: CLINIC_ID, limit: 200 });
    expect(items[0]?.occurred_at_local).toBe('2026-09-23T01:00:00');
  });

  it.each([
    ['2026-12-03T16:24:00Z', '2026-12-03T21:54:00'],
    ['2026-12-03T21:54:00+05:30', '2026-12-03T21:54:00'],
    ['2026-12-02T18:40:00Z', '2026-12-03T00:10:00'],
    [null, '2026-12-03T21:58:00'],
  ])('formats an absolute or missing start %s once for IST presentation', async (start, local) => {
    vi.setSystemTime(new Date('2026-12-03T16:57:00Z'));
    const createdAt = new Date('2026-12-03T16:28:00Z');
    const { service } = makeService([
      {
        ...call('call', 'general_inquiry', 1),
        startedAt: start ? new Date(start) : null,
        createdAt,
        updatedAt: createdAt,
      },
    ]);
    const { items } = await service.list({ clinicId: CLINIC_ID, limit: 200 });
    expect(items).toHaveLength(1);
    expect(items[0]?.occurred_at_local).toBe(local);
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

  it('keeps every nonblank post-call summary, using Other for unclassified outcomes', async () => {
    const exactSummary = '  Patient asked about clinic timings.  ';
    const { service } = makeService([
      call('post-call-summary', 'general_inquiry', 5, exactSummary),
      call('missing-summary', 'appointment_booked', 4, null),
      call('blank-summary', 'callback_requested', 3, '   '),
      call('transport-state', 'completed', 2, 'Transport event summary'),
      call('missing-outcome', null, 1, 'Summary without a business outcome'),
    ]);

    const result = await service.list({ clinicId: CLINIC_ID, limit: 200 });

    expect(result.items).toHaveLength(3);
    expect(result.items[0]).toMatchObject({
      id: 'post-call-summary',
      source_type: 'call',
      source_id: 'post-call-summary',
      outcome: 'general_inquiry',
      action_needed: 'none',
      summary: exactSummary,
    });
    expect(result.items.slice(1).map((item) => [item.id, item.outcome])).toEqual([
      ['transport-state', 'other'],
      ['missing-outcome', 'other'],
    ]);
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

  it('filters unclassified calls without mislabelling them as general inquiries', async () => {
    const { service } = makeService([
      call('completed-call', 'completed', 4),
      call('new-label', 'unsupported_provider_result', 3),
      call('inquiry', 'General Enquiry', 2),
    ]);
    const others = await service.list({ clinicId: CLINIC_ID, outcomes: ['other'], limit: 200 });
    expect(others.items.map((item) => item.id)).toEqual(['completed-call', 'new-label']);
    const inquiries = await service.list({
      clinicId: CLINIC_ID,
      outcomes: ['general_inquiry'],
      limit: 200,
    });
    expect(inquiries.items.map((item) => item.id)).toEqual(['inquiry']);
  });
});
