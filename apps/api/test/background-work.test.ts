import { afterEach, describe, expect, it, vi } from 'vitest';

import { scheduleBackgroundWork } from '../src/common/jobs/background-work';

const contextKey = Symbol.for('@vercel/request-context');
const originalContext = Reflect.get(globalThis, contextKey);

afterEach(() => {
  if (originalContext === undefined) Reflect.deleteProperty(globalThis, contextKey);
  else Reflect.set(globalThis, contextKey, originalContext);
});

describe('serverless inline background work', () => {
  it('registers the complete asynchronous job before returning to the request', async () => {
    const waitUntil = vi.fn();
    Reflect.set(globalThis, contextKey, { get: () => ({ waitUntil }) });
    let finish!: () => void;
    const operation = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );

    scheduleBackgroundWork(operation);

    expect(operation).not.toHaveBeenCalled();
    expect(waitUntil).toHaveBeenCalledOnce();
    const retained = waitUntil.mock.calls[0]![0] as Promise<unknown>;
    let completed = false;
    void retained.then(() => {
      completed = true;
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(operation).toHaveBeenCalledOnce();
    expect(completed).toBe(false);
    finish();
    await retained;
    expect(completed).toBe(true);
  });

  it('also executes in a persistent Node process without a Vercel context', async () => {
    Reflect.deleteProperty(globalThis, contextKey);
    const operation = vi.fn().mockResolvedValue(undefined);
    scheduleBackgroundWork(operation);
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(operation).toHaveBeenCalledOnce();
  });
});
