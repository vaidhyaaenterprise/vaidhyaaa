// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { errorLog, infoLog, flush, context, initialize } = vi.hoisted(() => ({
  errorLog: vi.fn(),
  infoLog: vi.fn(),
  flush: vi.fn().mockResolvedValue(undefined),
  context: vi.fn((_attributes: Record<string, unknown>, run: () => unknown) => run()),
  initialize: vi.fn(),
}));
vi.mock('@vaidya/logging', () => ({ initializeProcessLogging: initialize }));
vi.mock('./server-logger', () => ({
  webLogger: { error: errorLog, info: infoLog },
  flushAllLogs: flush,
  withLogContext: context,
}));

import { registerServerLogging, reportServerRequestError } from './server-instrumentation';

describe('Next server error instrumentation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });
  it('initializes and flushes startup logging', async () => {
    await registerServerLogging();
    expect(initialize).toHaveBeenCalledWith('vaidhyaa-web');
    expect(infoLog).toHaveBeenCalledWith('Web server initialized', {
      event: 'application_startup',
    });
    expect(flush).toHaveBeenCalledOnce();
  });
  it('correlates SSR failures without request headers or query values', async () => {
    const error = Object.assign(new Error('SSR failed'), { digest: '1234567' });
    await reportServerRequestError(
      error,
      {
        path: '/patients/9876543210?token=secret',
        method: 'GET',
        headers: {
          'x-request-id': 'req_1234567890abcdef',
          authorization: 'secret',
          cookie: 'private',
        },
      },
      {
        routerKind: 'App Router',
        routePath: '/patients/[id]',
        routeType: 'render',
        revalidateReason: undefined,
      },
    );
    expect(context).toHaveBeenCalledWith(
      { request_id: 'req_1234567890abcdef', endpoint: '/patients/:id', method: 'GET' },
      expect.any(Function),
    );
    expect(errorLog).toHaveBeenCalledWith(
      'Next.js server request failed',
      expect.objectContaining({
        error,
        digest: '1234567',
        route_type: 'render',
        route_template: '/patients/:id',
      }),
    );
    expect(flush).toHaveBeenCalledOnce();
    expect(JSON.stringify(context.mock.calls)).not.toMatch(
      /9876543210|secret|authorization|cookie/,
    );
  });
});
