import { Inject, Injectable } from '@nestjs/common';

import type { ApiEnv } from '@vaidya/config';
import { createRepositories, type Repositories } from '@vaidya/db';

import type { DatabaseConnection } from '@vaidya/db';

import { API_ENV } from '../../config/api-config.module';
import { DATABASE_CONNECTION } from '../database/database.module';

@Injectable()
export class TranscriptCleanupService {
  private readonly repos: Repositories;

  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {
    this.repos = createRepositories(connection.db);
  }

  async cleanupExpiredTranscripts(input: {
    clinicId?: string;
    retentionDays?: number;
    batchLimit?: number;
    now?: Date;
  } = {}) {
    const now = input.now ?? new Date();
    const retentionDays = input.retentionDays ?? this.env.DEFAULT_TRANSCRIPT_RETENTION_DAYS;
    const limit = input.batchLimit ?? 100;
    const redactedSessions = await this.repos.callInbox.redactExpiredVoiceSessions(
      now,
      retentionDays,
      limit,
      input.clinicId,
    );
    const rows = await this.repos.platformOps.listExpiredTranscripts(
      input.clinicId,
      retentionDays,
      limit,
      now,
    );

    let redacted = 0;
    for (const transcript of rows) {
      await this.repos.platformOps.redactTranscript(transcript.clinicId, transcript.id);
      redacted += 1;
    }

    return { redacted, redactedSessions };
  }
}
