import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { createRepositories, type DatabaseConnection, type Repositories } from '@vaidya/db';
import {
  ADAPTER_TOKENS,
  AppError,
  CALL_HISTORY_RETENTION_DAYS,
  JOB_TYPES,
  type JobRegistry,
  type ObjectStorageProvider,
} from '@vaidya/shared';
import { isManagedCallRecordingKey } from '../../common/call-recording-key';
import { DATABASE_CONNECTION } from '../database/database.module';
import { RecordingCleanupService } from '../notification/recording-cleanup.service';
import { TranscriptCleanupService } from '../notification/transcript-cleanup.service';

const BATCH_SIZE = 100;

@Injectable()
export class CallRetentionService implements OnModuleInit {
  private readonly repos: Repositories;

  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(ADAPTER_TOKENS.ObjectStorageProvider) private readonly storage: ObjectStorageProvider,
    @Inject(ADAPTER_TOKENS.JobRegistry) private readonly registry: JobRegistry,
    @Inject(RecordingCleanupService) private readonly recordings: RecordingCleanupService,
    @Inject(TranscriptCleanupService) private readonly transcripts: TranscriptCleanupService,
  ) {
    this.repos = createRepositories(connection.db);
  }

  onModuleInit(): void {
    this.registry.register(JOB_TYPES.CLEANUP_EXPIRED_CALLS, async (payload) => {
      await this.cleanup(typeof payload.clinic_id === 'string' ? payload.clinic_id : undefined);
    });
  }

  async cleanup(clinicId?: string) {
    const started = Date.now();
    const cutoff = new Date(started - CALL_HISTORY_RETENTION_DAYS * 86_400_000);
    const options = { ...(clinicId ? { clinicId } : {}), batchLimit: BATCH_SIZE, now: new Date(started) };
    let deleted = 0;
    let failed = 0;
    // Bounded work for serverless; a failure response makes an unfinished run
    // visible to the scheduler, and BullMQ retries it rather than claiming success.
    while (Date.now() - started < 20_000) {
      // Voice sessions can depend on a linked call's expiry. Drain their redaction first.
      const transcript = await this.transcripts.cleanupExpiredTranscripts(options);
      let recordingCount = 0;
      try {
        const recording = await this.recordings.cleanupExpiredRecordings(options);
        recordingCount = recording.deleted;
      } catch {
        failed++;
      }
      const rows = transcript.redactedSessions < BATCH_SIZE
        ? await this.repos.callInbox.listExpiredCalls(cutoff, BATCH_SIZE, clinicId)
        : [];
      for (const call of rows) {
        if (Date.now() - started >= 20_000) break;
        try {
          // Remove managed media first so deleting its database key cannot orphan it.
          if (
            call.recordingStorageKey && !call.recordingDeletedAt &&
            isManagedCallRecordingKey(call.recordingStorageKey, call.clinicId, call.id)
          ) {
            await this.storage.delete(call.recordingStorageKey);
          }
          if (await this.repos.callInbox.deleteExpiredCall(call.clinicId, call.id, cutoff))
            deleted++;
        } catch {
          failed++;
        }
      }
      if (failed > 0) break;
      if (
        rows.length === 0 && recordingCount < BATCH_SIZE &&
        transcript.redacted < BATCH_SIZE && transcript.redactedSessions < BATCH_SIZE
      ) {
        return { deleted, retention_days: CALL_HISTORY_RETENTION_DAYS };
      }
    }
    throw new AppError(
      'INTERNAL_ERROR',
      'Call-history cleanup is incomplete and must be retried.',
      {
        deleted,
        failed,
      },
    );
  }
}
