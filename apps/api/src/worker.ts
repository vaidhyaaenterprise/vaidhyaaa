import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import { Logger, Module } from '@nestjs/common';
import { flushAllLogs, initializeProcessLogging } from '@vaidya/logging';

import { loadLocalEnv, parseApiEnv } from '@vaidya/config';
import { ADAPTER_TOKENS, type WorkerBootstrap } from '@vaidya/shared';

import { ApiConfigModule } from './config/api-config.module';
import { AdaptersModule } from './common/adapters/adapters.module';
import { JobInfrastructureModule } from './common/jobs/job-infrastructure.module';
import { LoggerModule } from './common/logger/logger.module';
import { AppLogger, getApiLogger, setApiLoggerServiceName } from './common/logger/logger.service';
import { DatabaseModule } from './modules/database/database.module';
import { JobsModule } from './modules/jobs/jobs.module';
import { SlotReconciliationService } from './modules/slots/slot-reconciliation.service';
import { NotificationOutboxService } from './modules/notification/notification-outbox.service';
import { NotificationSchedulerService } from './modules/notification/notification-scheduler.service';

loadLocalEnv();
setApiLoggerServiceName('vaidhyaa-worker');
initializeProcessLogging('vaidhyaa-worker');

@Module({
  imports: [
    ApiConfigModule,
    LoggerModule,
    AdaptersModule,
    DatabaseModule,
    JobInfrastructureModule,
    JobsModule,
  ],
})
class WorkerAppModule {}

async function bootstrapWorker(): Promise<void> {
  const env = parseApiEnv();
  const bootstrapLogger = new AppLogger(env);
  Logger.overrideLogger(bootstrapLogger);
  bootstrapLogger.info('Initializing worker application', { event: 'application_initializing' });
  const app = await NestFactory.createApplicationContext(WorkerAppModule, {
    logger: bootstrapLogger,
    abortOnError: false,
  });

  const logger = app.get(AppLogger);
  app.useLogger(logger);

  const worker = app.get<WorkerBootstrap>(ADAPTER_TOKENS.WorkerBootstrap);
  await worker.start();
  app.get(SlotReconciliationService).startWorker();
  app.get(NotificationOutboxService).startWorker();
  app.get(NotificationSchedulerService).startWorker();

  logger.log(
    JSON.stringify({
      event: 'worker_process_ready',
      queue_mode: env.QUEUE_MODE,
      worker_enabled: env.JOB_WORKER_ENABLED,
    }),
    'WorkerBootstrap',
  );

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      await worker.stop();
      await app.close();
    } catch (error) {
      getApiLogger().error(error, { event: 'application_shutdown_failed' });
      process.exitCode = 1;
    } finally {
      await flushAllLogs();
      process.exit(process.exitCode ?? 0);
    }
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

bootstrapWorker().catch(async (error: unknown) => {
  getApiLogger().error(error, { event: 'application_startup_failed' });
  await flushAllLogs();
  process.exit(1);
});
