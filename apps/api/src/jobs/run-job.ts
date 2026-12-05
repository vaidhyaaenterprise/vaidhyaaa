import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { flushAllLogs, initializeProcessLogging } from '@vaidya/logging';

import { loadLocalEnv, parseApiEnv } from '@vaidya/config';
import { JOB_QUEUE_MAP, JOB_TYPES, type JobType } from '@vaidya/shared';

import { AppModule } from '../app.module';
import { AppLogger, getApiLogger, setApiLoggerServiceName } from '../common/logger/logger.service';
import { JobExecutorService } from '../common/jobs/job-executor.service';
import { SlotReconciliationService } from '../modules/slots/slot-reconciliation.service';

loadLocalEnv();
setApiLoggerServiceName('vaidhyaa-worker');
initializeProcessLogging('vaidhyaa-worker');

const JOB_ALIASES: Record<string, string> = {
  'slot-generation': JOB_TYPES.GENERATE_SLOTS,
  'slot-hold-expiry': JOB_TYPES.EXPIRE_SLOT_HOLDS,
  'call-retention': JOB_TYPES.CLEANUP_EXPIRED_CALLS,
  'doctor-activity-retention': JOB_TYPES.CLEANUP_DOCTOR_ACTIVITY,
  'activity-retention': JOB_TYPES.CLEANUP_DOCTOR_ACTIVITY,
  'appointment-no-shows': JOB_TYPES.MARK_APPOINTMENT_NO_SHOWS,
};

async function main(): Promise<void> {
  const alias = process.argv[2];
  if (!alias) {
    getApiLogger().error(
      'Usage: pnpm --filter @vaidya/api jobs:run <slot-generation|slot-hold-expiry|slot-reconciliation|call-retention|activity-retention|doctor-activity-retention|appointment-no-shows> [--retry-failed]',
    );
    await flushAllLogs();
    process.exit(1);
  }

  const jobType = JOB_ALIASES[alias] as JobType;
  if (!jobType && alias !== 'slot-reconciliation') {
    getApiLogger().error('Unknown job alias', { event: 'job_usage_invalid' });
    await flushAllLogs();
    process.exit(1);
  }

  const logger = new AppLogger(parseApiEnv());
  Logger.overrideLogger(logger);
  logger.info('Initializing job runner', {
    event: 'application_initializing',
    job_type: jobType ?? 'slot-reconciliation',
  });
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger,
    abortOnError: false,
  });
  try {
    if (alias === 'slot-reconciliation') {
      const jobs = app.get(SlotReconciliationService);
      if (process.argv.includes('--retry-failed')) await jobs.retryFailed();
      logger.info('Slot reconciliation run completed', {
        event: 'job_runner_completed',
        processed: await jobs.drain(undefined, 100),
      });
      return;
    }
    const executor = app.get(JobExecutorService);
    await executor.runValidatedJob(jobType, JOB_QUEUE_MAP[jobType], {});
    logger.info('Job runner completed', { event: 'job_runner_completed', job_type: jobType });
  } finally {
    await app.close();
    await flushAllLogs();
  }
}

main().catch(async (error: unknown) => {
  getApiLogger().error(error, { event: 'job_runner_failed' });
  await flushAllLogs();
  process.exit(1);
});
