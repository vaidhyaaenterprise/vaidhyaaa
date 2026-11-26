import { Inject, Injectable } from '@nestjs/common';

import { createRepositories, type DatabaseConnection, type Repositories } from '@vaidya/db';
import {
  CALL_INBOX_VISIBLE_DAYS,
  type CallInboxOutcome,
  type CallInboxSource,
} from '@vaidya/shared';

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
  created_appointment_request_id: string | null;
  created_callback_request_id: string | null;
  created_emergency_incident_id: string | null;
  appointment_action_request_id: string | null;
  appointment_start: string | null;
  source_status: string | null;
  created_at: string;
  updated_at: string;
};

const RAW_OUTCOME_ALIASES: Readonly<Record<string, CallInboxOutcome>> = {
  appointment_booked: 'appointment_booked',
  appointment_created: 'appointment_booked',
  booked: 'appointment_booked',
  appointment_cancelled: 'appointment_cancelled',
  appointment_canceled: 'appointment_cancelled',
  cancelled: 'appointment_cancelled',
  canceled: 'appointment_cancelled',
  appointment_rescheduled: 'appointment_rescheduled',
  rescheduled: 'appointment_rescheduled',
  general_inquiry: 'general_inquiry',
  clinic_enquiry: 'general_inquiry',
  clinic_inquiry: 'general_inquiry',
  inquiry: 'general_inquiry',
  callback_requested: 'callback_requested',
  callback_needed: 'callback_requested',
  emergency: 'emergency',
  emergency_case: 'emergency',
};

function iso(value: Date | null | undefined): string | null {
  return value?.toISOString() ?? null;
}

function normalizeRawOutcome(value: string | null): CallInboxOutcome | null {
  if (!value) return null;
  return RAW_OUTCOME_ALIASES[value.trim().toLowerCase()] ?? null;
}

function callFields(call: RepositoryCall | undefined) {
  return {
    call_id: call?.id ?? null,
    session_id: call?.sessionId ?? null,
    provider: call?.provider ?? null,
    provider_call_id: call?.providerCallId ?? null,
    started_at: iso(call?.startedAt),
    ended_at: iso(call?.endedAt),
    duration_seconds: call?.durationSeconds ?? null,
    recording_url: call?.recordingUrl ?? null,
    recording_storage_key: call?.recordingStorageKey ?? null,
    recording_expires_at: iso(call?.recordingExpiresAt),
    recording_deleted_at: iso(call?.recordingDeletedAt),
    transcript_expires_at: iso(call?.transcriptExpiresAt),
  };
}

@Injectable()
export class CallInboxService {
  private readonly repos: Repositories;

  constructor(@Inject(DATABASE_CONNECTION) connection: DatabaseConnection) {
    this.repos = createRepositories(connection.db);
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

    // The call list is a post-call summary feed. Operational records created
    // during a call (appointments, callbacks, emergencies, and messages) have
    // their own workflows and must never create additional call-list entries.
    for (const call of calls) {
      const outcome = normalizeRawOutcome(call.outcome);
      if (!outcome || !call.summary?.trim()) continue;
      const occurredAt = call.startedAt ?? call.createdAt;
      items.push({
        id: call.id,
        clinic_id: call.clinicId,
        source_type: 'call',
        source_id: call.id,
        ...callFields(call),
        patient_phone: call.patientPhone,
        patient_name: call.patientName,
        patient_id: call.patientId,
        occurred_at: occurredAt.toISOString(),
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
    // A linked call's timestamp can differ from the canonical source's creation
    // time. Enforce the window again on the actual displayed call timestamp.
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
