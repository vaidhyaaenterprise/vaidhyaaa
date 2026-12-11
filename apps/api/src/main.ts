import 'reflect-metadata';

import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, NestFastifyApplication } from '@nestjs/platform-fastify';
import type { FastifyInstance } from 'fastify';
import { Logger, RequestMethod } from '@nestjs/common';
import { flushAllLogs, initializeProcessLogging, setLogFlushScheduler } from '@vaidya/logging';
import { retainServerlessTask } from './common/logger/serverless-lifecycle';

import { parseApiEnv, loadLocalEnv } from '@vaidya/config';
import { REQUEST_ID_HEADER } from '@vaidya/shared';

import { DEV_AUTH_HEADERS } from './common/constants/auth.constants';

import { AppModule } from './app.module';
import { AppLogger, getApiLogger } from './common/logger/logger.service';
import { registerApiRequestLogging } from './common/logger/request-logging';

loadLocalEnv();
initializeProcessLogging('vaidhyaa-backend');
if (process.env.VERCEL || process.env.VERCEL_ENV) {
  setLogFlushScheduler('vaidhyaa-backend', (flush) => {
    retainServerlessTask(flush());
  });
}

async function bootstrap(): Promise<void> {
  const env = parseApiEnv();
  const bootstrapLogger = new AppLogger(env);
  Logger.overrideLogger(bootstrapLogger);
  bootstrapLogger.info('Initializing API application', { event: 'application_initializing' });

  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ logger: false }),
    { logger: bootstrapLogger, abortOnError: false },
  );

  const logger = app.get(AppLogger);
  app.useLogger(logger);
  app.enableShutdownHooks();

  const fastify = app.getHttpAdapter().getInstance() as FastifyInstance;
  registerApiRequestLogging(fastify);

  const corsOrigins = env.CORS_ORIGINS.split(',')
    .map((origin: string) => origin.trim())
    .filter((origin: string) => origin.length > 0);
  const corsOriginSetting =
    env.NODE_ENV === 'production' ? (corsOrigins.length > 0 ? corsOrigins : true) : true;

  app.enableCors({
    origin: corsOriginSetting,
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Accept',
      REQUEST_ID_HEADER,
      DEV_AUTH_HEADERS.USER_ID,
      DEV_AUTH_HEADERS.CLINIC_ID,
      DEV_AUTH_HEADERS.USER_ROLE,
      DEV_AUTH_HEADERS.DOCTOR_ID,
      'Authorization',
      'X-API-Key',
    ],
  });

  app.setGlobalPrefix('v1', {
    exclude: [{ path: 'internal/(.*)', method: RequestMethod.ALL }],
  });

  const port = env.PORT ?? env.API_PORT;
  await app.listen(port, '0.0.0.0');
  logger.log(`Vaidhyaa API listening on port ${port}`, 'Bootstrap');
  await flushAllLogs();
}

bootstrap().catch(async (error: unknown) => {
  getApiLogger().error(error, { event: 'application_startup_failed' });
  await flushAllLogs();
  process.exit(1);
});
