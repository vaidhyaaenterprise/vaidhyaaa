import type { Instrumentation } from 'next';

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { registerServerLogging } = await import('./lib/observability/server-instrumentation');
    await registerServerLogging();
  }
}

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { reportServerRequestError } = await import('./lib/observability/server-instrumentation');
    await reportServerRequestError(error, request, context);
  }
};
