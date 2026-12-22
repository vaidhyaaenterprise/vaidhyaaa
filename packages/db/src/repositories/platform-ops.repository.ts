import { and, asc, eq, isNotNull, isNull, lte, ne, or, sql } from 'drizzle-orm';

import type { Database } from '../client';
import { callTranscripts, calls, clinicKnowledgeBase, clinicSettings, knowledgeFiles } from '../schema';
import { clinicNotDeleted } from './clinic-deletion';

export class PlatformOpsRepository {
  constructor(private readonly db: Database) {}

  listExpiredRecordings(clinicId?: string, limit = 100, now = new Date(), fallbackDays = 10) {
    const expiry = sql`coalesce(${calls.recordingExpiresAt}, least(${calls.startedAt}, ${calls.createdAt})
      + make_interval(days => coalesce(${clinicSettings.recordingRetentionDays}, ${fallbackDays})))`;
    const conditions = [
      clinicNotDeleted(calls.clinicId),
      or(isNotNull(calls.recordingStorageKey), isNotNull(calls.recordingUrl)),
      or(isNotNull(calls.recordingDeletedAt), sql`${expiry} <= ${now.toISOString()}::timestamptz`),
    ];
    if (clinicId) {
      conditions.push(eq(calls.clinicId, clinicId));
    }

    return this.db
      .select({
        id: calls.id,
        clinicId: calls.clinicId,
        recordingStorageKey: calls.recordingStorageKey,
        recordingUrl: calls.recordingUrl,
        recordingDeletedAt: calls.recordingDeletedAt,
      })
      .from(calls)
      .leftJoin(clinicSettings, eq(clinicSettings.clinicId, calls.clinicId))
      .where(and(...conditions))
      .orderBy(asc(expiry), asc(calls.id))
      .limit(limit);
  }

  markRecordingDeleted(call: Pick<typeof calls.$inferSelect, 'clinicId' | 'id' | 'recordingStorageKey' | 'recordingUrl'>) {
    return this.db
      .update(calls)
      .set({
        recordingDeletedAt: sql`coalesce(${calls.recordingDeletedAt}, now())`,
        recordingUrl: null,
        recordingStorageKey: null,
        updatedAt: new Date(),
      })
      .where(and(
        eq(calls.clinicId, call.clinicId),
        eq(calls.id, call.id),
        clinicNotDeleted(calls.clinicId),
        sql`${calls.recordingStorageKey} is not distinct from ${call.recordingStorageKey}`,
        sql`${calls.recordingUrl} is not distinct from ${call.recordingUrl}`,
      ))
      .returning({ id: calls.id });
  }

  listExpiredTranscripts(clinicId?: string, retentionDays = 30, limit = 100, now = new Date()) {
    const expiry = sql`coalesce(${calls.transcriptExpiresAt}, ${callTranscripts.createdAt}
      + make_interval(days => coalesce(${clinicSettings.transcriptRetentionDays}, ${retentionDays})))`;
    const conditions = [
      clinicNotDeleted(callTranscripts.clinicId),
      ne(callTranscripts.transcriptText, '[redacted]'),
      lte(expiry, sql`${now.toISOString()}::timestamptz`),
    ];
    if (clinicId) {
      conditions.push(eq(callTranscripts.clinicId, clinicId));
    }

    return this.db
      .select({ id: callTranscripts.id, clinicId: callTranscripts.clinicId })
      .from(callTranscripts)
      .innerJoin(calls, and(eq(calls.clinicId, callTranscripts.clinicId), eq(calls.id, callTranscripts.callId)))
      .leftJoin(clinicSettings, eq(clinicSettings.clinicId, callTranscripts.clinicId))
      .where(and(...conditions))
      .orderBy(asc(expiry), asc(callTranscripts.id))
      .limit(limit);
  }

  redactTranscript(clinicId: string, transcriptId: string) {
    return this.db
      .update(callTranscripts)
      .set({
        transcriptText: '[redacted]',
      })
      .where(and(
        eq(callTranscripts.clinicId, clinicId),
        eq(callTranscripts.id, transcriptId),
        clinicNotDeleted(callTranscripts.clinicId),
      ))
      .returning();
  }

  findKnowledgeFile(clinicId: string, knowledgeFileId: string) {
    return this.db
      .select()
      .from(knowledgeFiles)
      .where(and(eq(knowledgeFiles.clinicId, clinicId), eq(knowledgeFiles.id, knowledgeFileId)))
      .limit(1);
  }

  updateKnowledgeFileStatus(clinicId: string, knowledgeFileId: string, status: string) {
    return this.db
      .update(knowledgeFiles)
      .set({ status, updatedAt: new Date() })
      .where(and(eq(knowledgeFiles.clinicId, clinicId), eq(knowledgeFiles.id, knowledgeFileId)))
      .returning();
  }

  insertKnowledgeEntries(values: Array<typeof clinicKnowledgeBase.$inferInsert>) {
    if (values.length === 0) {
      return Promise.resolve([]);
    }
    return this.db.insert(clinicKnowledgeBase).values(values).returning();
  }

  insertKnowledgeFile(values: typeof knowledgeFiles.$inferInsert) {
    return this.db.insert(knowledgeFiles).values(values).returning();
  }

  listKnowledgeEntriesByClinic(clinicId: string, status?: string) {
    const conditions = [
      eq(clinicKnowledgeBase.clinicId, clinicId),
      isNull(clinicKnowledgeBase.removedAt),
    ];
    if (status) {
      conditions.push(eq(clinicKnowledgeBase.status, status));
    }
    return this.db
      .select()
      .from(clinicKnowledgeBase)
      .where(and(...conditions));
  }
}
