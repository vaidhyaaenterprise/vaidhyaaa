// Node-only package: never import this entrypoint into a client component.
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { errorAttributes, sanitizeAttributes, sanitizeMessage, sanitizeText } from './sanitize';

export { safeEndpoint, safeRequestId, sanitizeAttributes, sanitizeText } from './sanitize';
export type LogAttributes = Record<string, unknown>;
export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type FlushResult = { sent: number; failed: number };
export type LoggerOptions = { minimumLevel?: LogLevel };
export type FlushScheduler = (flush: () => Promise<void>) => void;

const ENDPOINT = 'https://log-api.newrelic.com/log/v1';
const MAX_BATCH_BYTES = 500_000;
const MAX_BATCH_COUNT = 50;
const MAX_QUEUE_BYTES = 2_000_000;
const MAX_QUEUE_COUNT = 500;
const MAX_ATTEMPTS = 3;
const REQUEST_TIMEOUT_MS = 1_500;
const FLUSH_BUDGET_MS = 8_000;
const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const originalConsole = {
  info: console.log.bind(console),
  warn: console.warn.bind(console),
  error: console.error.bind(console),
};
const contexts = new AsyncLocalStorage<LogAttributes>();
const loggers = new Map<string, StructuredLogger>();
let processMonitoringInstalled = false;

type LogEntry = LogAttributes & { timestamp: string; level: string; message: string };
type QueuedEntry = { entry: LogEntry; bytes: number };
type DeliveryFailureReason =
  | 'authentication_failed'
  | 'rate_limited'
  | 'provider_error'
  | 'http_error'
  | 'network_error'
  | 'timeout'
  | 'budget_exhausted'
  | 'configuration_missing';
type DeliveryResult =
  | { success: true }
  | { success: false; reason: DeliveryFailureReason; statusCode?: number };

function currentEnvironment(): string {
  return sanitizeText(process.env.VERCEL_ENV || process.env.NODE_ENV || 'development', 100);
}

function resolveLevel(value: unknown): LogLevel {
  return typeof value === 'string' && Object.hasOwn(LEVEL_ORDER, value.toLowerCase())
    ? (value.toLowerCase() as LogLevel)
    : 'info';
}

function output(entry: LogEntry): void {
  try {
    const write =
      entry.level === 'ERROR'
        ? originalConsole.error
        : entry.level === 'WARN'
          ? originalConsole.warn
          : originalConsole.info;
    write(JSON.stringify(entry));
  } catch {
    // Logging is always best effort, including stdout failures.
  }
}

async function delay(ms: number): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, ms));
}

export function withLogContext<T>(attributes: LogAttributes, callback: () => T): T {
  return contexts.run({ ...contexts.getStore(), ...sanitizeAttributes(attributes) }, callback);
}

export function addLogContext(attributes: LogAttributes): void {
  const current = contexts.getStore();
  if (current) Object.assign(current, sanitizeAttributes(attributes));
}

export class StructuredLogger {
  private queue: QueuedEntry[] = [];
  private queueBytes = 0;
  private inFlight: Promise<FlushResult> | null = null;
  private scheduled = false;
  private missingConfigurationWarned = false;
  private scheduler: FlushScheduler | undefined;
  private minimumLevel: LogLevel;

  constructor(
    private readonly serviceName: string,
    options: LoggerOptions = {},
  ) {
    if (typeof process === 'undefined' || !process.versions?.node)
      throw new Error('Application logging is server-only.');
    this.minimumLevel = options.minimumLevel ?? resolveLevel(process.env.LOG_LEVEL);
    if (!process.env.NEW_RELIC_LICENSE_KEY?.trim()) this.warnMissingConfiguration();
  }

  setMinimumLevel(level: LogLevel): void {
    this.minimumLevel = level;
  }
  setScheduler(scheduler: FlushScheduler): void {
    this.scheduler = scheduler;
    if (this.queue.length) this.schedule();
  }
  info(message: unknown, attributes: LogAttributes = {}): void {
    this.write('info', message, attributes);
  }
  warn(message: unknown, attributes: LogAttributes = {}): void {
    this.write('warn', message, attributes);
  }
  error(message: unknown, attributes: LogAttributes = {}): void {
    this.write('error', message, attributes);
  }
  debug(message: unknown, attributes: LogAttributes = {}): void {
    this.write('debug', message, attributes);
  }

  private base(level: LogLevel, message: string, attributes: LogAttributes = {}): LogEntry {
    return {
      ...attributes,
      timestamp: new Date().toISOString(),
      level: level.toUpperCase(),
      application_name: 'Vaidhyaa',
      environment: currentEnvironment(),
      service_name: sanitizeText(this.serviceName, 100),
      deployment_platform: process.env.VERCEL || process.env.VERCEL_ENV ? 'vercel' : 'node',
      ...(process.env.VERCEL_REGION
        ? { deployment_region: sanitizeText(process.env.VERCEL_REGION, 100) }
        : {}),
      log_id: randomUUID(),
      message,
    };
  }

  private warnDelivery(message: string, attributes: LogAttributes): void {
    output(this.base('warn', message, sanitizeAttributes(attributes)));
  }

  private warnMissingConfiguration(): void {
    if (this.missingConfigurationWarned) return;
    this.missingConfigurationWarned = true;
    this.warnDelivery(
      'New Relic logging is disabled: NEW_RELIC_LICENSE_KEY is missing. Application logs remain available on stdout.',
      { event: 'logging.configuration_missing' },
    );
  }

  private write(level: LogLevel, message: unknown, attributes: LogAttributes): void {
    try {
      if (LEVEL_ORDER[level] < LEVEL_ORDER[this.minimumLevel]) return;
      const error = attributes.error ?? (message instanceof Error ? message : undefined);
      const { error: _error, ...rest } = attributes;
      const entry = this.base(level, sanitizeMessage(message), {
        ...sanitizeAttributes({ ...contexts.getStore(), ...rest }),
        ...errorAttributes(error),
      });
      output(entry);
      if (!process.env.NEW_RELIC_LICENSE_KEY?.trim()) {
        this.warnMissingConfiguration();
        return;
      }
      const bytes = Buffer.byteLength(JSON.stringify(entry), 'utf8');
      if (
        this.queue.length >= MAX_QUEUE_COUNT ||
        this.queueBytes + bytes > MAX_QUEUE_BYTES ||
        bytes > MAX_BATCH_BYTES - 100
      ) {
        this.warnDelivery(
          'New Relic logging buffer is full. The event remains available on stdout.',
          { event: 'logging.buffer_full', unforwarded_count: 1 },
        );
        return;
      }
      this.queue.push({ entry, bytes });
      this.queueBytes += bytes;
      this.schedule();
    } catch {
      this.warnDelivery('An application log could not be serialized safely.', {
        event: 'logging.serialization_failed',
      });
    }
  }

  private schedule(): void {
    if (this.scheduled || this.inFlight) return;
    // Vercel attaches this flush to waitUntil()/after() or awaits it explicitly.
    // A warm instance and an idle timer are never relied on for delivery.
    if (!this.scheduler && (process.env.VERCEL || process.env.VERCEL_ENV)) return;
    this.scheduled = true;
    const run = async () => {
      this.scheduled = false;
      await this.flush();
    };
    try {
      if (this.scheduler) this.scheduler(run);
      else
        queueMicrotask(() => {
          void run();
        });
    } catch {
      this.scheduled = false;
      // Startup/CLI calls have no active Next/Vercel request context.
      // The caller may also await flush() before exiting.
      queueMicrotask(() => {
        void this.flush();
      });
    }
  }

  flush(): Promise<FlushResult> {
    if (this.inFlight) return this.inFlight;
    this.inFlight = this.drain()
      .catch(() => {
        this.warnDelivery('New Relic log delivery failed. Logs remain available on stdout.', {
          event: 'logging.delivery_failed',
        });
        return { sent: 0, failed: 0 };
      })
      .finally(() => {
        this.inFlight = null;
        if (this.queue.length) this.schedule();
      });
    return this.inFlight;
  }

  private async drain(): Promise<FlushResult> {
    const result: FlushResult = { sent: 0, failed: 0 };
    const deadline = Date.now() + FLUSH_BUDGET_MS;
    let batches = 0;
    while (this.queue.length && batches < 10 && Date.now() < deadline) {
      const batch: LogEntry[] = [];
      let batchBytes = 50;
      while (this.queue.length && batch.length < MAX_BATCH_COUNT) {
        const next = this.queue[0]!;
        if (batch.length && batchBytes + next.bytes + 20 > MAX_BATCH_BYTES) break;
        this.queue.shift();
        this.queueBytes -= next.bytes;
        batch.push(next.entry);
        batchBytes += next.bytes + 20;
      }
      const key = process.env.NEW_RELIC_LICENSE_KEY?.trim();
      const delivery: DeliveryResult = key
        ? await this.sendBatch(batch, key, deadline)
        : { success: false, reason: 'configuration_missing' };
      if (delivery.success) result.sent += batch.length;
      else {
        result.failed += batch.length;
        this.warnDelivery(
          'New Relic log delivery exhausted its bounded retries. Logs remain available on stdout.',
          {
            event: 'logging.delivery_failed',
            unforwarded_count: batch.length,
            delivery_reason: delivery.reason,
            ...(delivery.statusCode !== undefined ? { status_code: delivery.statusCode } : {}),
          },
        );
      }
      batches += 1;
    }
    return result;
  }

  private async sendBatch(
    batch: LogEntry[],
    key: string,
    deadline: number,
  ): Promise<DeliveryResult> {
    let reason: DeliveryFailureReason = 'budget_exhausted';
    let statusCode: number | undefined;
    const failure = (): DeliveryResult => ({
      success: false,
      reason,
      ...(statusCode !== undefined ? { statusCode } : {}),
    });
    const body = JSON.stringify([
      {
        logs: batch.map(({ timestamp, message, ...attributes }) => ({
          timestamp,
          message,
          attributes,
        })),
      },
    ]);
    for (let attempt = 0; attempt < MAX_ATTEMPTS && Date.now() < deadline; attempt += 1) {
      const controller = new AbortController();
      const timeoutMs = Math.min(REQUEST_TIMEOUT_MS, deadline - Date.now());
      let timer: ReturnType<typeof setTimeout> | undefined;
      let response: Response | undefined;
      try {
        response = await Promise.race([
          fetch(ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Api-Key': key },
            body,
            signal: controller.signal,
            redirect: 'error',
          }),
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(
              () => {
                controller.abort();
                reject(new Error('Log delivery timed out.'));
              },
              Math.max(1, timeoutMs),
            );
          }),
        ]);
        if (response.ok) return { success: true };
        statusCode = response.status;
        reason =
          statusCode === 401 || statusCode === 403
            ? 'authentication_failed'
            : statusCode === 429
              ? 'rate_limited'
              : statusCode >= 500
                ? 'provider_error'
                : 'http_error';
        if (response.status !== 429 && response.status < 500) return failure();
      } catch {
        // Provider failures may contain credentials. Do not log their contents.
        reason = controller.signal.aborted ? 'timeout' : 'network_error';
      } finally {
        if (timer) clearTimeout(timer);
        void response?.body?.cancel().catch(() => undefined);
      }
      if (attempt === MAX_ATTEMPTS - 1) return failure();
      const retryAfter = Number(response?.headers.get('retry-after'));
      const backoff = Math.max(
        100 * 2 ** attempt,
        Number.isFinite(retryAfter) ? Math.min(1_000, retryAfter * 1_000) : 0,
      );
      if (Date.now() + backoff >= deadline) return failure();
      await delay(backoff);
    }
    return failure();
  }
}

export function getLogger(serviceName: string, options: LoggerOptions = {}): StructuredLogger {
  let logger = loggers.get(serviceName);
  if (!logger) {
    logger = new StructuredLogger(serviceName, options);
    loggers.set(serviceName, logger);
  } else if (options.minimumLevel) logger.setMinimumLevel(options.minimumLevel);
  return logger;
}

export function setLogFlushScheduler(serviceName: string, scheduler: FlushScheduler): void {
  getLogger(serviceName).setScheduler(scheduler);
}

export async function flushAllLogs(): Promise<void> {
  await Promise.all([...loggers.values()].map((logger) => logger.flush()));
}

export function initializeProcessLogging(serviceName: string): void {
  if (processMonitoringInstalled) return;
  processMonitoringInstalled = true;
  process.on('uncaughtExceptionMonitor', (error, origin) => {
    getLogger(serviceName).error('Unhandled process exception.', {
      event: 'process.unhandled_exception',
      error,
      origin,
    });
  });
}
