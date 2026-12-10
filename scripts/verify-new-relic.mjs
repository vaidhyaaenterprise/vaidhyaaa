import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { loadLocalEnv } = require('@vaidya/config');
loadLocalEnv();
const { getLogger } = require('@vaidya/logging');
const logger = getLogger('vaidhyaa-verification', { minimumLevel: 'info' });

if (!process.env.NEW_RELIC_LICENSE_KEY?.trim()) {
  logger.warn('New Relic verification requires the server-only NEW_RELIC_LICENSE_KEY.', {
    event: 'logging.verification_skipped',
  });
  process.exitCode = 1;
} else {
  const verificationRunId = randomUUID();
  const attributes = { event: 'logging.verification', verification_run_id: verificationRunId };
  logger.info('New Relic INFO verification', attributes);
  logger.warn('New Relic WARN verification', attributes);
  logger.error('New Relic ERROR verification', {
    ...attributes,
    error: new Error('Intentional logging verification error'),
  });
  const result = await logger.flush();
  const accepted = result.sent === 3 && result.failed === 0;
  // This local summary is deliberately not enqueued as a fourth test event.
  process.stdout.write(
    `${JSON.stringify({
      timestamp: new Date().toISOString(),
      level: accepted ? 'INFO' : 'WARN',
      application_name: 'Vaidhyaa',
      environment: process.env.VERCEL_ENV || process.env.NODE_ENV || 'development',
      service_name: 'vaidhyaa-verification',
      message: accepted
        ? 'New Relic accepted the verification logs.'
        : 'New Relic verification delivery failed.',
      verification_run_id: verificationRunId,
      ...result,
    })}\n`,
  );
  if (!accepted) process.exitCode = 1;
}
