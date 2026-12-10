import {
  Injectable,
  type LoggerService as NestLoggerService,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { flushAllLogs, getLogger } from '@vaidya/logging';
import { type ApiEnv } from '@vaidya/config';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
type Attributes = Record<string, unknown>;
let serviceName = 'vaidhyaa-backend';
export function setApiLoggerServiceName(name: string): void {
  serviceName = name;
}
export function getApiLogger() {
  return getLogger(serviceName);
}
function attributes(context?: string | Attributes): Attributes {
  return typeof context === 'string' ? { context } : (context ?? {});
}
function eventMessage(message: unknown): { message: unknown; fields: Attributes } {
  if (
    message &&
    typeof message === 'object' &&
    !(message instanceof Error) &&
    !Array.isArray(message)
  ) {
    const fields = message as Attributes;
    if (typeof fields.event === 'string') return { message: fields.event, fields };
  }
  if (typeof message === 'string' && message.length < 100_000 && message.trim().startsWith('{')) {
    try {
      const value: unknown = JSON.parse(message);
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const fields = value as Attributes;
        if (typeof fields.event === 'string') return { message: fields.event, fields };
      }
    } catch {
      /* Ordinary text goes through the same sanitizer. */
    }
  }
  return { message, fields: {} };
}

/** Adapts every Nest Logger instance to the shared, sanitized server logger. */
@Injectable()
export class AppLogger implements NestLoggerService, OnApplicationShutdown {
  private readonly logger;
  constructor(env: ApiEnv) {
    this.logger = getLogger(serviceName, { minimumLevel: env.LOG_LEVEL });
  }
  log(message: unknown, context?: string): void {
    const event = eventMessage(message);
    this.logger.info(event.message, { ...event.fields, ...attributes(context) });
  }
  info(message: unknown, fields?: Attributes): void {
    const event = eventMessage(message);
    this.logger.info(event.message, { ...event.fields, ...fields });
  }
  error(message: unknown, traceOrFields?: string | Attributes, context?: string): void {
    const event = eventMessage(message);
    const trace = typeof traceOrFields === 'string' ? traceOrFields : undefined;
    let error: Error | undefined;
    if (trace) {
      error = new Error(
        typeof event.fields.error_message === 'string'
          ? event.fields.error_message
          : typeof message === 'string'
            ? message
            : 'Application error',
      );
      error.name = trace.split(/[:\n]/, 1)[0] || 'Error';
      error.stack = trace;
    }
    this.logger.error(event.message, {
      ...event.fields,
      ...attributes(context),
      ...(typeof traceOrFields === 'object' ? traceOrFields : {}),
      ...(error ? { error } : {}),
    });
  }
  warn(message: unknown, contextOrFields?: string | Attributes): void {
    const event = eventMessage(message);
    this.logger.warn(event.message, { ...event.fields, ...attributes(contextOrFields) });
  }
  debug(message: unknown, contextOrFields?: string | Attributes): void {
    const event = eventMessage(message);
    this.logger.debug(event.message, { ...event.fields, ...attributes(contextOrFields) });
  }
  verbose(message: unknown, context?: string): void {
    this.logger.debug(message, attributes(context));
  }
  fatal(message: unknown, context?: string): void {
    this.logger.error(message, { ...attributes(context), event: 'application_fatal' });
  }
  child(context: string): AppLogger {
    const child = Object.create(this) as AppLogger;
    child.log = (message, childContext) => this.log(message, childContext ?? context);
    child.info = (message, fields) => this.info(message, { context, ...fields });
    child.warn = (message, fields) => this.warn(message, { context, ...attributes(fields) });
    child.debug = (message, fields) => this.debug(message, { context, ...attributes(fields) });
    child.error = (message, traceOrFields, childContext) =>
      this.error(message, traceOrFields, childContext ?? context);
    return child;
  }
  async flush(): Promise<void> {
    await flushAllLogs();
  }
  async onApplicationShutdown(signal?: string): Promise<void> {
    this.logger.info('Application shutdown', { event: 'application_shutdown', signal });
    await this.flush();
  }
}
