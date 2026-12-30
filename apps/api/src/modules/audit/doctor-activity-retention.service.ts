import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { createRepositories, type DatabaseConnection, type Repositories } from '@vaidya/db';
import {
  ADAPTER_TOKENS,
  AppError,
  JOB_TYPES,
  PORTAL_ACTIVITY_RETENTION_DAYS,
  type JobRegistry,
} from '@vaidya/shared';
import { DATABASE_CONNECTION } from '../database/database.module';
import { doctorActivityCutoff } from './doctor-activity.time';

/** Legacy job name retained; the unified repository expires activity for both portal roles. */
@Injectable()
export class DoctorActivityRetentionService implements OnModuleInit {
  private readonly repos: Repositories;

  constructor(
    @Inject(DATABASE_CONNECTION) connection: DatabaseConnection,
    @Inject(ADAPTER_TOKENS.JobRegistry) private readonly registry: JobRegistry,
  ) {
    this.repos = createRepositories(connection.db);
  }

  onModuleInit(): void {
    this.registry.register(JOB_TYPES.CLEANUP_DOCTOR_ACTIVITY, async () => { await this.cleanup(); });
  }

  async cleanup() {
    const started = Date.now();
    const cutoff = doctorActivityCutoff(new Date(started));
    let deleted = 0;
    while (Date.now() - started < 20_000) {
      const rows = await this.repos.doctorActivity.deleteExpired(cutoff, 500);
      deleted += rows.length;
      if (rows.length < 500) return { deleted, retention_days: PORTAL_ACTIVITY_RETENTION_DAYS };
    }
    throw new AppError('INTERNAL_ERROR', 'Activity-log cleanup is incomplete and must be retried.', { deleted });
  }
}
