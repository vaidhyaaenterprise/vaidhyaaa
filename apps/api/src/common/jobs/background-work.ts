/**
 * Keep inline jobs alive after a serverless response. This is the request-context
 * protocol used by @vercel/functions' waitUntil; persistent Node workers need no hook.
 * https://github.com/vercel/vercel/blob/main/packages/functions/src/get-context.ts
 */
export function retainBackgroundWork(work: Promise<unknown>): void {
  const host = Reflect.get(globalThis, Symbol.for('@vercel/request-context')) as
    | { get?: () => { waitUntil?: (promise: Promise<unknown>) => void } }
    | undefined;
  host?.get?.()?.waitUntil?.(work);
}

export function scheduleBackgroundWork(operation: () => Promise<unknown>): void {
  const work = new Promise<void>((resolve) => setImmediate(resolve)).then(operation);
  retainBackgroundWork(work);
}
