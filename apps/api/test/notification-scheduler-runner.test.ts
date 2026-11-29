import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const source = readFileSync(
  resolve(__dirname, '../../../scripts/run-notification-scheduler.mjs'),
  'utf8',
);
const secret = 'runner-test-secret';
const completed = { skipped: false, remindersQueued: 1, digestsQueued: 0, announcementsQueued: 0 };

async function run(
  input: { body?: unknown; status?: number; env?: Record<string, string>; failure?: Error } = {},
) {
  const process = {
    env: input.env ?? {
      NOTIFICATION_API_BASE_URL: 'https://api.example.test',
      CRON_SECRET: secret,
    },
    exitCode: 0,
  };
  const fetch = vi.fn().mockImplementation(async () => {
    if (input.failure) throw input.failure;
    return {
      ok: (input.status ?? 200) < 400,
      status: input.status ?? 200,
      json: async () => input.body ?? completed,
    };
  });
  const console = { error: vi.fn(), info: vi.fn() };
  await runInNewContext(
    `(async () => {\n${source}\n})()`,
    { process, fetch, console, URL, AbortSignal },
    { timeout: 1000 },
  );
  return { process, fetch, console };
}

describe('external notification scheduler runner', () => {
  it.each([completed, { data: completed, meta: { request_id: 'request-1' } }])(
    'accepts direct or API-enveloped scheduling results',
    async (body) => {
      const result = await run({ body });
      expect(result.process.exitCode).toBe(0);
      expect(result.console.info).toHaveBeenCalledWith('Notification scheduler run completed.');
      expect(result.console.error).not.toHaveBeenCalled();
      const [url, options] = result.fetch.mock.calls[0]!;
      expect(url.href).toBe('https://api.example.test/internal/jobs/notifications');
      expect(options).toMatchObject({
        headers: { authorization: `Bearer ${secret}` },
        redirect: 'error',
      });
      expect(options.signal).toBeInstanceOf(AbortSignal);
    },
  );

  it.each([{ disabled: true }, { data: { disabled: true }, meta: { request_id: 'request-1' } }])(
    'fails for disabled scheduling whether direct or enveloped',
    async (body) => {
      const result = await run({ body });
      expect(result.process.exitCode).toBe(1);
      expect(result.console.error).toHaveBeenCalledWith(
        'Notification scheduling is disabled on the API.',
      );
      expect(result.console.info).not.toHaveBeenCalled();
    },
  );

  it.each([401, 429, 500])('fails for HTTP %i without claiming completion', async (status) => {
    const result = await run({ status });
    expect(result.process.exitCode).toBe(1);
    expect(result.console.error).toHaveBeenCalledWith(
      `Notification scheduler request failed (HTTP ${status}).`,
    );
    expect(result.console.info).not.toHaveBeenCalled();
  });

  it.each([{}, { CRON_SECRET: secret }, { NOTIFICATION_API_BASE_URL: 'https://api.example.test' }])(
    'requires both configuration values before calling fetch',
    async (env) => {
      const result = await run({ env });
      expect(result.process.exitCode).toBe(1);
      expect(result.fetch).not.toHaveBeenCalled();
      expect(result.console.error).toHaveBeenCalledWith(
        'NOTIFICATION_API_BASE_URL and CRON_SECRET are required.',
      );
    },
  );

  it('does not expose credentials or provider errors when the request fails', async () => {
    const result = await run({ failure: new Error(`Network detail: ${secret}`) });
    expect(result.process.exitCode).toBe(1);
    expect(result.console.info).not.toHaveBeenCalled();
    expect(result.console.error).toHaveBeenCalledWith(
      'Notification scheduler request could not be completed.',
    );
    expect(JSON.stringify(result.console.error.mock.calls)).not.toContain(secret);
  });

  it.each([{ data: null }, { data: [] }, { error: { message: 'Unexpected API error' } }])(
    'rejects malformed or error response bodies',
    async (body) => {
      const result = await run({ body });
      expect(result.process.exitCode).toBe(1);
      expect(result.console.info).not.toHaveBeenCalled();
      expect(result.console.error).toHaveBeenCalledWith(
        'Notification scheduler request could not be completed.',
      );
    },
  );
});
