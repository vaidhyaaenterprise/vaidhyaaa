import { afterEach, describe, expect, it, vi } from 'vitest';
import type { JobExecutionContext, JobRegistry } from '@vaidya/shared';
import { JobExecutorService } from '../src/common/jobs/job-executor.service';
import { AppLogger, getApiLogger } from '../src/common/logger/logger.service';
import { SarvamLlmClient } from '../src/common/llm/sarvam-client';
import { LoggingAuditService } from '../src/common/adapters/mock-adapters';

const context: JobExecutionContext = {
  jobId: 'job-123',
  jobType: 'notification.send',
  queue: 'notifications',
  attempt: 1,
  correlationId: 'req_job',
};
afterEach(() => vi.restoreAllMocks());
function fixture() {
  const logger = { log: vi.fn(), error: vi.fn(), warn: vi.fn() };
  return {
    logger,
    executor: new JobExecutorService({} as JobRegistry, logger as unknown as AppLogger),
  };
}
describe('operational event logging', () => {
  it('records job start and completion without logging its private payload', async () => {
    const { logger, executor } = fixture();
    const handler = vi.fn(async () => undefined);
    const payload = {
      patient_name: 'Private patient',
      phone: '9876543210',
      reason: 'Private medical details',
    };
    await executor.execute(handler, payload, context, 1);
    expect(handler).toHaveBeenCalledWith(payload, context);
    const events = logger.log.mock.calls.map(([message]) => JSON.parse(message as string));
    expect(events.map((event) => event.event)).toEqual(['job_started', 'job_completed']);
    expect(events[1]).toMatchObject({ job_id: context.jobId, execution_time: expect.any(Number) });
    expect(JSON.stringify(events)).not.toMatch(/Private|9876543210/);
  });
  it('preserves a failed job and sends the Error through the shared sanitizer', async () => {
    const { logger, executor } = fixture();
    const error = new Error('Provider temporarily unavailable');
    await expect(
      executor.execute(
        async () => {
          throw error;
        },
        { password: 'private-password' },
        context,
        1,
      ),
    ).rejects.toBe(error);
    expect(logger.error).toHaveBeenCalledWith(
      error,
      expect.objectContaining({
        event: 'job_failed',
        job_id: context.jobId,
        attempt: 1,
        execution_time: expect.any(Number),
      }),
      'JobExecutorService',
    );
    expect(JSON.stringify(logger.log.mock.calls)).not.toContain('private-password');
  });
  it('keeps audit IDs but excludes old/new patient and credential values', async () => {
    const { logger } = fixture();
    await new LoggingAuditService(logger as unknown as AppLogger).log({
      eventType: 'appointment.updated',
      actorType: 'clinic_admin',
      entityType: 'appointment',
      entityId: 'appointment-123',
      oldValues: { patient_name: 'Private patient' },
      newValues: { password: 'private-password', reason: 'Private medical details' },
    });
    const entry = JSON.parse(logger.log.mock.calls[0]![0] as string);
    expect(entry).toMatchObject({
      event: 'audit_log',
      event_type: 'appointment.updated',
      entity_id: 'appointment-123',
    });
    expect(entry).not.toHaveProperty('oldValues');
    expect(entry).not.toHaveProperty('newValues');
    expect(JSON.stringify(entry)).not.toMatch(/Private|private-password/);
  });
});
describe('provider log privacy', () => {
  it.each(['development', 'production'])(
    'excludes raw Sarvam payloads in %s even with logRaw enabled',
    async (nodeEnv) => {
      const info = vi.spyOn(getApiLogger(), 'info').mockImplementation(() => undefined);
      const fetchMock = vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              model: 'sarvam-30b',
              choices: [{ message: { content: 'Private patient has a confidential concern' } }],
            }),
            { status: 200 },
          ),
      );
      const client = new SarvamLlmClient({
        apiKey: 'synthetic-api-key',
        authMode: 'subscription',
        nodeEnv,
        fetchImpl: fetchMock as typeof fetch,
        options: {
          timeoutMs: 1000,
          enableFallback: false,
          primaryModel: 'sarvam-30b',
          fallbackModel: 'sarvam-30b',
          logRaw: true,
        },
      });
      const result = await client.chat({
        model: 'sarvam-30b',
        messages: [
          { role: 'user', content: 'Private name, phone 9876543210 and confidential symptoms' },
        ],
      });
      expect(result.content).toContain('Private patient');
      expect(info).toHaveBeenCalledWith(
        'LLM provider request completed',
        expect.objectContaining({ provider: 'sarvam', classification_ms: expect.any(Number) }),
      );
      expect(JSON.stringify(info.mock.calls)).not.toMatch(
        /Private|9876543210|confidential|synthetic-api-key/,
      );
    },
  );
});
