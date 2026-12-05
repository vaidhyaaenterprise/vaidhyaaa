import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { safeBrowserStack, safeTelemetryEndpoint } from './browser-event';

describe('browser error reporting', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.resetModules();
    fetchMock.mockReset().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('sends only fixed metadata and application asset stack locations', async () => {
    const { reportBrowserError } = await import('./browser-errors');
    const error = new TypeError('Patient Jane: password=secret, jane@example.com');
    error.stack =
      'TypeError: password=secret jane@example.com\n    at book (https://app.test/_next/static/chunks/main-ab12.js:10:20)\n    at private (https://app.test/patients/Jane?token=secret:20:30)';
    reportBrowserError('javascript_error', error, {
      endpoint: '/v1/patients/9876543210?token=secret',
      requestId: 'req_1234567890abcdef',
    });
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, options] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/telemetry/browser');
    expect(options).toMatchObject({ credentials: 'omit', keepalive: true });
    expect(JSON.parse(options.body)).toEqual({
      event: 'javascript_error',
      endpoint: '/v1/patients/:id',
      error_name: 'TypeError',
      request_id: 'req_1234567890abcdef',
      stack_trace: 'at /_next/static/chunks/main-ab12.js:10:20',
    });
    expect(options.body).not.toMatch(/Jane|9876543210|secret|example.com|password/);
  });

  it('captures window errors and rejected promises, ignores aborts, and cleans up listeners', async () => {
    const { installBrowserErrorMonitoring } = await import('./browser-errors');
    const removeListener = vi.spyOn(window, 'removeEventListener');
    const uninstall = installBrowserErrorMonitoring();
    window.dispatchEvent(new ErrorEvent('error', { error: new TypeError('private input') }));
    window.dispatchEvent(
      new ErrorEvent('error', { error: new DOMException('cancelled', 'AbortError') }),
    );
    window.dispatchEvent(
      Object.assign(new Event('unhandledrejection'), { reason: new RangeError('private input') }),
    );
    window.dispatchEvent(
      Object.assign(new Event('unhandledrejection'), {
        reason: new DOMException('cancelled', 'AbortError'),
      }),
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.map(([, options]) => JSON.parse(options.body).event)).toEqual([
      'javascript_error',
      'unhandled_rejection',
    ]);
    uninstall();
    expect(removeListener).toHaveBeenCalledWith('error', expect.any(Function));
    expect(removeListener).toHaveBeenCalledWith('unhandledrejection', expect.any(Function));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('deduplicates repeated failures and caps reports to ten per minute', async () => {
    const { reportBrowserError } = await import('./browser-errors');
    const error = new Error('private');
    reportBrowserError('render_error', error);
    reportBrowserError('render_error', error);
    expect(fetchMock).toHaveBeenCalledOnce();
    for (let index = 0; index < 12; index += 1) {
      reportBrowserError('api_failure', error, {
        requestId: `req_${String(index).padStart(16, '0')}`,
        statusCode: 503,
      });
    }
    expect(fetchMock).toHaveBeenCalledTimes(10);
  });

  it('never throws when monitoring delivery fails', async () => {
    fetchMock.mockRejectedValue(new Error('network unavailable'));
    const { reportBrowserError } = await import('./browser-errors');
    expect(() => reportBrowserError('javascript_error', new Error('private'))).not.toThrow();
    await Promise.resolve();
  });

  it('does not turn custom rejection objects into log messages', async () => {
    const { reportBrowserError } = await import('./browser-errors');
    reportBrowserError('unhandled_rejection', { patient: 'Jane', token: 'secret' });
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual({
      event: 'unhandled_rejection',
      endpoint: '/',
      error_name: 'Error',
    });
  });

  it('masks unknown path values and rejects query-bearing stack locations', () => {
    expect(safeTelemetryEndpoint('/doctor/patients/name@example.com?phone=9876543210')).toBe(
      '/doctor/patients/:id',
    );
    expect(safeTelemetryEndpoint('https://private.example/patients')).toBe('/');
    expect(
      safeBrowserStack('Error: user input /_next/static/chunks/private.js:10:20'),
    ).toBeUndefined();
    expect(
      safeBrowserStack(
        'Error: private\nat f (https://app.test/_next/static/chunks/main.js?token=secret:10:20)',
      ),
    ).toBeUndefined();
  });
});
