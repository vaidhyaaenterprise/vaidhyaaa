import { randomUUID } from 'node:crypto';
import { flushAllLogs, withLogContext } from '@vaidya/logging';

import { Inject, Injectable } from '@nestjs/common';

import {
  ADAPTER_TOKENS,
  type JobExecutionContext,
  type JobHandler,
  type JobRegistry,
  validateJobPayload,
} from '@vaidya/shared';

import { AppLogger } from '../logger/logger.service';

const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_BACKOFF_MS = 250;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

@Injectable()
export class JobExecutorService {
  constructor(
    @Inject(ADAPTER_TOKENS.JobRegistry) private readonly registry: JobRegistry,
    @Inject(AppLogger) private readonly logger: AppLogger,
  ) {}

  async execute(
    handler: JobHandler,
    payload: Record<string, unknown>,
    context: JobExecutionContext,
    maxAttempts = DEFAULT_MAX_ATTEMPTS,
  ): Promise<void> {
    return withLogContext(
      {
        job_id: context.jobId,
        job_type: context.jobType,
        queue: context.queue,
        ...(context.correlationId ? { request_id: context.correlationId } : {}),
      },
      async () => {
        let attempt = context.attempt;
        try {
          while (attempt <= maxAttempts) {
            const startedAt = performance.now();
            this.logger.log(
              JSON.stringify({
                event: 'job_started',
                job_id: context.jobId,
                job_type: context.jobType,
                attempt,
              }),
              'JobExecutorService',
            );
            try {
              await handler(payload, { ...context, attempt });
              this.logger.log(
                JSON.stringify({
                  event: 'job_completed',
                  job_id: context.jobId,
                  job_type: context.jobType,
                  attempt,
                  execution_time: Math.max(0, performance.now() - startedAt),
                }),
                'JobExecutorService',
              );
              return;
            } catch (error) {
              this.logger.error(
                error instanceof Error ? error : new Error('Job handler failed'),
                {
                  event: 'job_failed',
                  job_id: context.jobId,
                  job_type: context.jobType,
                  queue: context.queue,
                  attempt,
                  max_attempts: maxAttempts,
                  correlation_id: context.correlationId,
                  execution_time: Math.max(0, performance.now() - startedAt),
                },
                'JobExecutorService',
              );
              if (attempt >= maxAttempts) throw error;
              await sleep(DEFAULT_BACKOFF_MS * 2 ** (attempt - 1));
              attempt += 1;
            }
          }
        } finally {
          await flushAllLogs();
        }
      },
    );
  }

  async runValidatedJob(
    jobType: string,
    queue: string,
    payload: Record<string, unknown>,
    options: {
      jobId?: string;
      correlationId?: string;
      clinicId?: string;
      maxAttempts?: number;
    } = {},
  ): Promise<void> {
    const validatedPayload = validateJobPayload(jobType, payload);
    const handler = this.registry.getHandler(jobType);
    if (!handler) {
      throw new Error(`No handler registered for job type: ${jobType}`);
    }

    const context: JobExecutionContext = {
      jobId: options.jobId ?? randomUUID(),
      jobType,
      queue,
      attempt: 1,
      ...(options.correlationId ? { correlationId: options.correlationId } : {}),
      ...(options.clinicId
        ? { clinicId: options.clinicId }
        : validatedPayload.clinic_id
          ? { clinicId: validatedPayload.clinic_id as string }
          : {}),
    };

    await this.execute(handler, validatedPayload, context, options.maxAttempts);
  }
}
