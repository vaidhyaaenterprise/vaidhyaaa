import { and, asc, desc, eq, getTableColumns, gt, gte, inArray, isNotNull, lt, lte, ne, sql } from 'drizzle-orm';
import { CALL_HISTORY_RETENTION_DAYS } from '@vaidya/shared';

import type { Database } from '../client';
import { clinicNotDeleted } from './clinic-deletion';
import {
  appointmentActionRequests,
  appointmentRequests,
  auditLogs,
  callbackRequests,
  calls,
  callTranscripts,
  clinicSettings,
  clinics,
  conversationMessages,
  conversationSessions,
  emergencyIncidents,
  messageIdempotencyKeys,
  nluReviewItems,
  patients,
} from '../schema';

type InboxDateRange = {
  from?: Date;
  to?: Date;
};

const MAX_SOURCE_ROWS = 500;

// Supplied IST clock values stored without their offset can exceed receipt
// time. Keep those summaries visible and their retention cutoff stable;
// the API preserves the original clock separately for presentation.
const callOccurredAt = sql`case when ${calls.startedAt} <= ${calls.createdAt} then ${calls.startedAt} else ${calls.createdAt} end`;
const transcriptCall = and(
  eq(callTranscripts.clinicId, calls.clinicId),
  eq(callTranscripts.callId, calls.id),
);
const visibleTranscriptTurn = and(
  isNotNull(callTranscripts.turnIndex),
  ne(callTranscripts.transcriptText, '[redacted]'),
);

function voiceSessionTranscriptExpiry(fallbackDays: number) {
  const retention = sql`make_interval(days => coalesce(${clinicSettings.transcriptRetentionDays}, ${fallbackDays}))`;
  return sql`least(
    ${conversationSessions.createdAt} + make_interval(days => ${CALL_HISTORY_RETENTION_DAYS}),
    coalesce(
      (select min(least(
         ${callOccurredAt} + make_interval(days => ${CALL_HISTORY_RETENTION_DAYS}),
         coalesce(${calls.transcriptExpiresAt}, ${callOccurredAt} + ${retention})
       ))
       from ${calls}
       where ${calls.clinicId} = ${conversationSessions.clinicId}
         and ${calls.sessionId} = ${conversationSessions.id}),
      ${conversationSessions.createdAt} + ${retention}
    )
  )`;
}

const GENERAL_INQUIRY_INTENTS = [
  'ask_clinic_identity',
  'ask_doctor_availability',
  'ask_fee',
  'ask_insurance',
  'ask_location',
  'ask_previsit_instruction',
  'ask_timing',
] as const;

/**
 * Reads the normalized source tables that feed the call inbox. The product's
 * six outcome labels are a projection over these canonical tables; keeping
 * that projection here avoids six duplicate write tables drifting apart.
 *
 * appointment_booked      -> appointment_requests
 * appointment_* action    -> appointment_action_requests
 * general_inquiry         -> conversation_messages (explicit enquiry intents)
 * callback_requested      -> callback_requests
 * emergency               -> emergency_incidents
 */
export class CallInboxRepository {
  constructor(private readonly db: Database) {}

  listCalls(clinicId: string, range: InboxDateRange = {}) {
    const filters = [eq(calls.clinicId, clinicId)];
    // Computed SQL has no column encoder. Bind dates with the timestamp encoder
    // so Postgres.js receives ISO strings instead of raw Date objects.
    if (range.from) filters.push(gte(callOccurredAt, sql.param(range.from, calls.createdAt)));
    if (range.to) filters.push(lte(callOccurredAt, sql.param(range.to, calls.createdAt)));

    const transcript = this.db
      .select({ id: callTranscripts.id })
      .from(callTranscripts)
      .where(and(transcriptCall, visibleTranscriptTurn));

    return this.db
      .select({
        id: calls.id,
        clinicId: calls.clinicId,
        clinicTimezone: clinics.timezone,
        sessionId: calls.sessionId,
        callerPhone: calls.callerPhone,
        patientId: calls.patientId,
        patientName: sql<string | null>`coalesce(${calls.patientName}, ${patients.name})`,
        provider: calls.provider,
        providerCallId: calls.providerCallId,
        startedAt: calls.startedAt,
        startedAtLocal: calls.startedAtLocal,
        endedAt: calls.endedAt,
        durationSeconds: calls.durationSeconds,
        outcome: calls.outcome,
        summary: calls.summary,
        recordingUrl: calls.recordingUrl,
        recordingStorageKey: calls.recordingStorageKey,
        recordingExpiresAt: calls.recordingExpiresAt,
        recordingDeletedAt: calls.recordingDeletedAt,
        transcriptExpiresAt: calls.transcriptExpiresAt,
        hasTranscript: sql<boolean>`exists (${transcript})`,
        createdAppointmentRequestId: calls.createdAppointmentRequestId,
        createdCallbackRequestId: calls.createdCallbackRequestId,
        linkedAppointmentStart: appointmentRequests.appointmentStart,
        createdAt: calls.createdAt,
        updatedAt: calls.updatedAt,
      })
      .from(calls)
      .innerJoin(clinics, eq(clinics.id, calls.clinicId))
      .leftJoin(
        patients,
        and(eq(patients.clinicId, calls.clinicId), eq(patients.id, calls.patientId)),
      )
      .leftJoin(
        appointmentRequests,
        and(
          eq(appointmentRequests.clinicId, calls.clinicId),
          eq(appointmentRequests.id, calls.createdAppointmentRequestId),
        ),
      )
      .where(and(...filters))
      .orderBy(desc(callOccurredAt))
      .limit(MAX_SOURCE_ROWS);
  }

  listCallTranscript(clinicId: string, callId: string, from: Date, now: Date) {
    return this.db
      .select({
        id: callTranscripts.id,
        speaker: callTranscripts.speaker,
        transcript_text: callTranscripts.transcriptText,
      })
      .from(callTranscripts)
      .innerJoin(calls, transcriptCall)
      .where(
        and(
          eq(calls.clinicId, clinicId),
          eq(calls.id, callId),
          clinicNotDeleted(clinicId),
          gt(calls.transcriptExpiresAt, now),
          gte(callOccurredAt, sql.param(from, calls.createdAt)),
          lte(callOccurredAt, sql.param(now, calls.createdAt)),
          sql`nullif(btrim(${calls.summary}), '') is not null`,
          visibleTranscriptTurn,
        ),
      )
      .orderBy(asc(callTranscripts.turnIndex));
  }

  listExpiredCalls(cutoff: Date, limit: number, clinicId?: string) {
    return this.db
      .select()
      .from(calls)
      .where(
        and(
          lt(callOccurredAt, sql.param(cutoff, calls.createdAt)),
          clinicNotDeleted(calls.clinicId),
          ...(clinicId ? [eq(calls.clinicId, clinicId)] : []),
        ),
      )
      .orderBy(asc(callOccurredAt), asc(calls.id))
      .limit(limit);
  }

  async isVoiceSessionTranscriptExpired(
    clinicId: string,
    sessionId: string,
    now: Date,
    fallbackDays: number,
  ) {
    const [row] = await this.db
      .select({
        expired: sql<boolean>`${voiceSessionTranscriptExpiry(fallbackDays)} <= ${now.toISOString()}::timestamptz`,
      })
      .from(conversationSessions)
      .leftJoin(clinicSettings, eq(clinicSettings.clinicId, conversationSessions.clinicId))
      .where(and(eq(conversationSessions.clinicId, clinicId), eq(conversationSessions.id, sessionId)));
    return row?.expired === true;
  }

  async redactExpiredVoiceSessions(
    now: Date,
    fallbackDays: number,
    limit: number,
    clinicId?: string,
  ) {
    const sensitiveAudit = sql`${auditLogs.actorType} = 'agent'
      and ${auditLogs.source} in ('conversation_orchestrator', 'receptionist_agent')
      and ${auditLogs.eventDataJson} ?| array['message_preview', 'reply_preview', 'args', 'result']`;
    const sensitiveReview = sql`(${nluReviewItems.messageTextRedacted} <> '[redacted]'
      or ${nluReviewItems.predictedEntitiesJson} <> '{}'::jsonb
      or ${nluReviewItems.correctEntitiesJson} is not null)`;
    const sessions = await this.db.execute<{ id: string }>(sql`
      with expired as (
        select ${conversationSessions.clinicId} as clinic_id, ${conversationSessions.id} as id
        from ${conversationSessions}
        left join ${clinicSettings} on ${clinicSettings.clinicId} = ${conversationSessions.clinicId}
        where ${conversationSessions.channel} = 'voice_call'
          and ${clinicNotDeleted(conversationSessions.clinicId)}
          ${clinicId ? sql`and ${conversationSessions.clinicId} = ${clinicId}` : sql``}
          and ${voiceSessionTranscriptExpiry(fallbackDays)} <= ${now.toISOString()}::timestamptz
          and (
            ${conversationSessions.status} <> 'expired'
            or ${conversationSessions.collectedJson} <> '{}'::jsonb
            or ${conversationSessions.patientPhone} is not null
            or ${conversationSessions.verifiedCallerPhone} is not null
            or ${conversationSessions.sarvamInteractionId} is not null
            or exists (
              select 1 from ${conversationMessages}
              where ${conversationMessages.clinicId} = ${conversationSessions.clinicId}
                and ${conversationMessages.sessionId} = ${conversationSessions.id}
            )
            or exists (
              select 1 from ${messageIdempotencyKeys}
              where ${messageIdempotencyKeys.clinicId} = ${conversationSessions.clinicId}
                and ${messageIdempotencyKeys.sessionId} = ${conversationSessions.id}
            )
            or exists (
              select 1 from ${nluReviewItems}
              where ${nluReviewItems.clinicId} = ${conversationSessions.clinicId}
                and ${nluReviewItems.sessionId} = ${conversationSessions.id}
                and ${sensitiveReview}
            )
            or exists (
              select 1 from ${auditLogs}
              where ${auditLogs.clinicId} = ${conversationSessions.clinicId}
                and ${auditLogs.eventDataJson}->>'session_id' = ${conversationSessions.id}::text
                and ${sensitiveAudit}
            )
          )
        order by ${conversationSessions.createdAt}, ${conversationSessions.id}
        limit ${limit}
        for update of ${conversationSessions} skip locked
      ), removed_messages as (
        delete from ${conversationMessages} using expired
        where ${conversationMessages.clinicId} = expired.clinic_id
          and ${conversationMessages.sessionId} = expired.id
      ), removed_replays as (
        delete from ${messageIdempotencyKeys} using expired
        where ${messageIdempotencyKeys.clinicId} = expired.clinic_id
          and ${messageIdempotencyKeys.sessionId} = expired.id
      ), redacted_reviews as (
        update ${nluReviewItems}
        set message_text_redacted = '[redacted]',
            predicted_entities_json = '{}'::jsonb, correct_entities_json = null,
            review_status = case when review_status = 'pending' then 'dismissed' else review_status end
        from expired where ${nluReviewItems.clinicId} = expired.clinic_id
          and ${nluReviewItems.sessionId} = expired.id and ${sensitiveReview}
      ), redacted_audits as (
        update ${auditLogs}
        set event_data_json = ${auditLogs.eventDataJson} - array['message_preview', 'reply_preview', 'args', 'result']
        from expired where ${auditLogs.clinicId} = expired.clinic_id
          and ${auditLogs.eventDataJson}->>'session_id' = expired.id::text and ${sensitiveAudit}
      )
      update ${conversationSessions}
      set status = 'expired', collected_json = '{}'::jsonb, patient_phone = null,
          verified_caller_phone = null, sarvam_interaction_id = null,
          current_flow = 'none', current_state = 'IDLE',
          updated_at = ${now.toISOString()}::timestamptz
      from expired where ${conversationSessions.clinicId} = expired.clinic_id
        and ${conversationSessions.id} = expired.id
      returning ${conversationSessions.id}
    `);
    return sessions.length;
  }

  /** Delete call history while preserving the operational records created during a call. */
  deleteExpiredCall(clinicId: string, callId: string, cutoff: Date) {
    return this.db.transaction(async (tx) => {
      const callFilter = and(
        eq(calls.clinicId, clinicId),
        eq(calls.id, callId),
        lt(callOccurredAt, sql.param(cutoff, calls.createdAt)),
        clinicNotDeleted(calls.clinicId),
      );
      const [expired] = await tx
        .select({ id: calls.id })
        .from(calls)
        .where(callFilter)
        .for('update');
      if (!expired) return false;

      // Composite SET NULL foreign keys also include non-null clinic_id.
      // Detach only source_call_id explicitly before deleting the parent.
      for (const table of [appointmentActionRequests, callbackRequests, emergencyIncidents]) {
        await tx
          .update(table)
          .set({ sourceCallId: null })
          .where(and(eq(table.clinicId, clinicId), eq(table.sourceCallId, callId)));
      }
      await tx
        .delete(callTranscripts)
        .where(and(eq(callTranscripts.clinicId, clinicId), eq(callTranscripts.callId, callId)));
      await tx.delete(calls).where(callFilter);
      return true;
    });
  }

  listVoiceAppointmentBookings(clinicId: string, range: InboxDateRange = {}) {
    const filters = [eq(appointmentRequests.clinicId, clinicId)];
    if (range.from) filters.push(gte(appointmentRequests.createdAt, range.from));
    if (range.to) filters.push(lte(appointmentRequests.createdAt, range.to));

    return this.db
      .select({ ...getTableColumns(appointmentRequests) })
      .from(appointmentRequests)
      .innerJoin(
        conversationSessions,
        and(
          eq(conversationSessions.clinicId, appointmentRequests.clinicId),
          eq(conversationSessions.id, appointmentRequests.sourceSessionId),
          eq(conversationSessions.channel, 'voice_call'),
        ),
      )
      .where(and(...filters))
      .orderBy(desc(appointmentRequests.createdAt))
      .limit(MAX_SOURCE_ROWS);
  }

  listAppointmentCallActions(clinicId: string, range: InboxDateRange = {}) {
    const filters = [
      eq(appointmentActionRequests.clinicId, clinicId),
      inArray(appointmentActionRequests.requestType, ['cancel', 'reschedule']),
      inArray(appointmentActionRequests.status, ['pending', 'approved', 'completed']),
    ];
    if (range.from) filters.push(gte(appointmentActionRequests.createdAt, range.from));
    if (range.to) filters.push(lte(appointmentActionRequests.createdAt, range.to));

    return this.db
      .select({
        id: appointmentActionRequests.id,
        clinicId: appointmentActionRequests.clinicId,
        appointmentId: appointmentActionRequests.appointmentId,
        requestType: appointmentActionRequests.requestType,
        status: appointmentActionRequests.status,
        reason: appointmentActionRequests.reason,
        sourceCallId: appointmentActionRequests.sourceCallId,
        sourceSessionId: appointmentActionRequests.sourceSessionId,
        createdAt: appointmentActionRequests.createdAt,
        updatedAt: appointmentActionRequests.updatedAt,
        patientName: appointmentRequests.patientName,
        patientPhone: appointmentRequests.patientPhone,
        patientId: appointmentRequests.patientId,
        reasonForVisit: appointmentRequests.reasonForVisit,
        appointmentStart: appointmentRequests.appointmentStart,
      })
      .from(appointmentActionRequests)
      .innerJoin(
        appointmentRequests,
        and(
          eq(appointmentRequests.clinicId, appointmentActionRequests.clinicId),
          eq(appointmentRequests.id, appointmentActionRequests.appointmentId),
        ),
      )
      .innerJoin(
        conversationSessions,
        and(
          eq(conversationSessions.clinicId, appointmentActionRequests.clinicId),
          eq(conversationSessions.id, appointmentActionRequests.sourceSessionId),
          eq(conversationSessions.channel, 'voice_call'),
        ),
      )
      .where(and(...filters))
      .orderBy(desc(appointmentActionRequests.createdAt))
      .limit(MAX_SOURCE_ROWS);
  }

  listCallbackRequests(clinicId: string, range: InboxDateRange = {}) {
    const filters = [eq(callbackRequests.clinicId, clinicId)];
    if (range.from) filters.push(gte(callbackRequests.createdAt, range.from));
    if (range.to) filters.push(lte(callbackRequests.createdAt, range.to));

    return this.db
      .select({ ...getTableColumns(callbackRequests) })
      .from(callbackRequests)
      .innerJoin(
        conversationSessions,
        and(
          eq(conversationSessions.clinicId, callbackRequests.clinicId),
          eq(conversationSessions.id, callbackRequests.sourceSessionId),
          eq(conversationSessions.channel, 'voice_call'),
        ),
      )
      .where(and(...filters))
      .orderBy(desc(callbackRequests.createdAt))
      .limit(MAX_SOURCE_ROWS);
  }

  listEmergencyIncidents(clinicId: string, range: InboxDateRange = {}) {
    const filters = [eq(emergencyIncidents.clinicId, clinicId)];
    if (range.from) filters.push(gte(emergencyIncidents.createdAt, range.from));
    if (range.to) filters.push(lte(emergencyIncidents.createdAt, range.to));

    return this.db
      .select({ ...getTableColumns(emergencyIncidents) })
      .from(emergencyIncidents)
      .innerJoin(
        conversationSessions,
        and(
          eq(conversationSessions.clinicId, emergencyIncidents.clinicId),
          eq(conversationSessions.id, emergencyIncidents.sourceSessionId),
          eq(conversationSessions.channel, 'voice_call'),
        ),
      )
      .where(and(...filters))
      .orderBy(desc(emergencyIncidents.createdAt))
      .limit(MAX_SOURCE_ROWS);
  }

  listVoiceInquiryMessages(clinicId: string, range: InboxDateRange = {}) {
    const filters = [
      eq(conversationMessages.clinicId, clinicId),
      eq(conversationMessages.sender, 'assistant'),
      inArray(conversationMessages.intent, [...GENERAL_INQUIRY_INTENTS]),
    ];
    if (range.from) filters.push(gte(conversationMessages.createdAt, range.from));
    if (range.to) filters.push(lte(conversationMessages.createdAt, range.to));

    return this.db
      .select({
        id: conversationMessages.id,
        clinicId: conversationMessages.clinicId,
        sessionId: conversationMessages.sessionId,
        intent: conversationMessages.intent,
        messageText: conversationMessages.messageText,
        createdAt: conversationMessages.createdAt,
        patientPhone: conversationSessions.patientPhone,
        patientId: conversationSessions.patientId,
        patientName: patients.name,
      })
      .from(conversationMessages)
      .innerJoin(
        conversationSessions,
        and(
          eq(conversationSessions.clinicId, conversationMessages.clinicId),
          eq(conversationSessions.id, conversationMessages.sessionId),
          eq(conversationSessions.channel, 'voice_call'),
        ),
      )
      .leftJoin(
        patients,
        and(
          eq(patients.clinicId, conversationSessions.clinicId),
          eq(patients.id, conversationSessions.patientId),
        ),
      )
      .where(and(...filters))
      .orderBy(desc(conversationMessages.createdAt))
      .limit(MAX_SOURCE_ROWS);
  }
}
