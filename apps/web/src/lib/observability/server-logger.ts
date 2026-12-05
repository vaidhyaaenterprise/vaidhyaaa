// Server-only entrypoint. Client code must use browser-errors.ts instead.
import { after } from 'next/server';
import { flushAllLogs, getLogger, setLogFlushScheduler, withLogContext } from '@vaidya/logging';

export { flushAllLogs, withLogContext };
export const webLogger = getLogger('vaidhyaa-web');
export const browserLogger = getLogger('vaidhyaa-browser');

function scheduleFlush(flush: () => Promise<void>) {
  // Call the supplied flush too: it releases the originating logger's scheduled
  // flag. Drain all services so database/browser logs share the request lifetime.
  // Outside a request, after() throws and the transport safely handles that;
  // startup and SSR error hooks additionally await flushAllLogs explicitly.
  after(async () => {
    await flush();
    await flushAllLogs();
  });
}

setLogFlushScheduler('vaidhyaa-web', scheduleFlush);
setLogFlushScheduler('vaidhyaa-browser', scheduleFlush);
