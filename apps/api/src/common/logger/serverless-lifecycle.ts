/**
 * The Vercel Functions helper uses this request-context bridge internally:
 * https://github.com/vercel/vercel/blob/main/packages/functions/src/get-context.ts
 * https://github.com/vercel/vercel/blob/main/packages/functions/src/wait-until.ts
 * Feature-detect it so local servers and tests require no Vercel dependency.
 */
export function retainServerlessTask(task: Promise<void>): boolean {
  try {
    const bridge = (
      globalThis as typeof globalThis & {
        [key: symbol]: { get?: () => { waitUntil?: (promise: Promise<void>) => void } } | undefined;
      }
    )[Symbol.for('@vercel/request-context')];
    const context = bridge?.get?.();
    if (typeof context?.waitUntil !== 'function') return false;
    context.waitUntil(task);
    return true;
  } catch {
    return false;
  }
}
