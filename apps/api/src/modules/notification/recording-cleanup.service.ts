import { Inject, Injectable } from '@nestjs/common';

import type { ApiEnv } from '@vaidya/config';
import { createRepositories, DatabaseService, type Repositories } from '@vaidya/db';
import { ADAPTER_TOKENS, type ObjectStorageProvider } from '@vaidya/shared';

import type { DatabaseConnection } from '@vaidya/db';

import { isManagedCallRecordingKey } from '../../common/call-recording-key';
import { API_ENV } from '../../config/api-config.module';
import { DATABASE_CONNECTION } from '../database/database.module';

@Injectable()
export class RecordingCleanupService {
  private readonly repos: Repositories;

  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(ADAPTER_TOKENS.ObjectStorageProvider)
    private readonly objectStorage: ObjectStorageProvider,
    @Inject(API_ENV) private readonly env: ApiEnv,
    @Inject(DatabaseService) private readonly db: DatabaseService,
  ) {
    this.repos = createRepositories(connection.db);
  }

  async cleanupExpiredRecordings(input: { clinicId?: string; batchLimit?: number; now?: Date } = {}) {
    const rows = await this.repos.platformOps.listExpiredRecordings(
      input.clinicId,
      input.batchLimit ?? 100,
      input.now,
      this.env.DEFAULT_RECORDING_RETENTION_DAYS,
    );

    let deleted = 0;
    for (const call of rows) {
      if (await this.db.isClinicDeleted(call.clinicId)) continue;
      if (
        call.recordingStorageKey && !call.recordingDeletedAt &&
        isManagedCallRecordingKey(call.recordingStorageKey, call.clinicId, call.id)
      ) {
        await this.objectStorage.delete(call.recordingStorageKey);
      }
      const [updated] = await this.repos.platformOps.markRecordingDeleted(call);
      if (updated) deleted += 1;
    }

    return { deleted };
  }
}
