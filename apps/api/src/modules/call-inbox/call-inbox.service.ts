import { Inject, Injectable } from '@nestjs/common';

import type { ApiEnv } from '@vaidya/config';
import {
  createRepositories,
  formatClinicLocalTimestamp,
  type DatabaseConnection,
  type Repositories,
} from '@vaidya/db';
import {
  CALL_INBOX_VISIBLE_DAYS,
  DEFAULT_CLINIC_TIMEZONE,
  normalizeCallInboxOutcome,
  type CallInboxOutcome,
  type CallInboxSource,
  type CallInboxTranscriptResponse,
} from '@vaidya/shared';

import { canExposeCallRecording } from '../../common/call-recording-retention';
import { API_ENV } from '../../config/api-config.module';
import { DATABASE_CONNECTION } from '../database/database.module';

type RepositoryCall = Awaited<ReturnType<Repositories['callInbox']['listCalls']>>[number];

type CallInboxItem = {
  id: string;
  clinic_id: string;
  source_type: CallInboxSource;
  source_id: string;
  call_id: string | null;
  session_id: string | null;
  patient_phone: string | null;
  patient_name: string | null;
  patient_id: string | null;
  provider: string | null;
  provider_call_id: string | null;
  occurred_at: string;
  occurred_at_local: string;
  started_at: string | null;
  ended_at: string | null;
  duration_seconds: number | null;
  outcome: CallInboxOutcome;
  action_needed:
    | 'confirmation_needed'
    | 'appointment_action_needed'
    | 'callback_needed'
    | 'emergency_response'
    | 'none';
  summary: string | null;
  recording_url: string | null;
  recording_storage_key: string | null;
  recording_expires_at: string | null;
  recording_deleted_at: string | null;
  transcript_expires_at: string | null;
  transcript_available: boolean;
  created_appointment_request_id: string | null;
  created_callback_request_id: string | null;
  created_emergency_incident_id: string | null;
  appointment_action_request_id: string | null;
  appointment_start: string | null;
  source_status: string | null;
  created_at: string;
  updated_at: string;
};

function iso(value: Date | null | undefined): string | null {
  return value?.toISOString() ?? null;
}

function callFields(call: RepositoryCall, now: Date, recordingRetentionDays: number) {
  const recordingAvailable = canExposeCallRecording(call, now, recordingRetentionDays);
  return {
    call_id: call.id,
    session_id: call.sessionId,
    provider: call.provider,
    provider_call_id: call.providerCallId,
    started_at: iso(call.startedAt),
    ended_at: iso(call.endedAt),
    duration_seconds: call.durationSeconds,
    recording_url: recordingAvailable ? call.recordingUrl : null,
    recording_storage_key: recordingAvailable ? call.recordingStorageKey : null,
    recording_expires_at: iso(call.recordingExpiresAt),
    recording_deleted_at: iso(call.recordingDeletedAt),
    transcript_expires_at: iso(call.transcriptExpiresAt),
    transcript_available: Boolean(
      call.hasTranscript && call.transcriptExpiresAt && call.transcriptExpiresAt > now,
    ),
  };
}

@Injectable()
export class CallInboxService {
  private readonly repos: Repositories;

  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {
    this.repos = createRepositories(connection.db);
  }

  async transcript(clinicId: string, callId: string): Promise<CallInboxTranscriptResponse> {
    const now = new Date();
    const earliest = new Date(now.getTime() - CALL_INBOX_VISIBLE_DAYS * 86_400_000);
    return { turns: await this.repos.callInbox.listCallTranscript(clinicId, callId, earliest, now) };
  }

  async list(input: {
    clinicId: string;
    outcomes?: CallInboxOutcome[];
    from?: Date;
    to?: Date;
    limit: number;
  }): Promise<{ items: CallInboxItem[]; next_cursor: null }> {
    const now = new Date();
    const earliest = new Date(now.getTime() - CALL_INBOX_VISIBLE_DAYS * 86_400_000);
    const range = {
      from: input.from && input.from > earliest ? input.from : earliest,
      to: input.to && input.to < now ? input.to : now,
    };
    if (range.to < range.from) return { items: [], next_cursor: null };
    const items: CallInboxItem[] = [];
    const calls = await this.repos.callInbox.listCalls(input.clinicId, range);
    let recordingRetentionDays = this.env.DEFAULT_RECORDING_RETENTION_DAYS;
    if (calls.some((call) => !call.recordingExpiresAt && (call.recordingUrl || call.recordingStorageKey))) {
      const [settings] = await this.repos.clinics.findClinicSettings(input.clinicId);
      recordingRetentionDays = settings?.recordingRetentionDays ?? recordingRetentionDays;
    }

    // The call list is a post-call summary feed. Operational records created
    // during a call (appointments, callbacks, emergencies, and messages) have
    // their own workflows and must never create additional call-list entries.
    for (const call of calls) {
      if (!call.summary?.trim()) continue;
      const outcome = normalizeCallInboxOutcome(call.outcome);
      const occurredAt =
        call.startedAt && call.startedAt <= call.createdAt ? call.startedAt : call.createdAt;
      // Older summaries could store the supplied local clock as UTC. Keep the
      // legacy display fallback when such a start is later than receipt.
      const legacyLocalStart =
        call.startedAt && call.startedAt > call.createdAt
          ? call.startedAt.toISOString().slice(0, 19)
          : null;
      const occurredAtLocal = (
        call.startedAtLocal ??
        legacyLocalStart ??
        formatClinicLocalTimestamp(occurredAt, call.clinicTimezone ?? DEFAULT_CLINIC_TIMEZONE)
      ).replace(' ', 'T');
      items.push({
        id: call.id,
        clinic_id: call.clinicId,
        source_type: 'call',
        source_id: call.id,
        ...callFields(call, now, recordingRetentionDays),
        // Keep the existing inbox response key for the recorded caller ID.
        patient_phone: call.callerPhone,
        patient_name: call.patientName,
        patient_id: call.patientId,
        occurred_at: occurredAt.toISOString(),
        occurred_at_local: occurredAtLocal,
        outcome,
        action_needed: 'none',
        summary: call.summary,
        created_appointment_request_id: call.createdAppointmentRequestId,
        created_callback_request_id: call.createdCallbackRequestId,
        created_emergency_incident_id: null,
        appointment_action_request_id: null,
        appointment_start: call.linkedAppointmentStart ?? null,
        source_status: null,
        created_at: call.createdAt.toISOString(),
        updated_at: call.updatedAt.toISOString(),
      });
    }

    const selected = input.outcomes?.length ? new Set(input.outcomes) : null;
    // Enforce the window again on the same effective timestamp used by SQL.
    const filtered = items.filter((item) => {
      const occurredAt = Date.parse(item.occurred_at);
      return (
        occurredAt >= range.from.getTime() &&
        occurredAt <= range.to.getTime() &&
        (!selected || selected.has(item.outcome))
      );
    });
    filtered.sort(
      (left, right) =>
        Date.parse(right.occurred_at) - Date.parse(left.occurred_at) ||
        right.source_id.localeCompare(left.source_id),
    );

    return {
      items: filtered.slice(0, input.limit),
      next_cursor: null,
    };
  }
}
