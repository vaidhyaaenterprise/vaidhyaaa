import { randomUUID } from 'node:crypto';

const REDACTED = '[REDACTED]';
const MAX_DEPTH = 5;
const MAX_KEYS = 45;
const SAFE_DATABASE_MESSAGE = 'Database operation failed.';
const SENSITIVE_KEY =
  /password|passwd|secret|credential|authorization|cookie|apikey|licensekey|accesskey|accesstoken|refreshtoken|sessiontoken|idtoken|otp|verificationcode|resetcode|pincode|privatekey|connectionstring|databaseurl|patient|phone|mobile|email|address|birth|^dob$|reasonforvisit|diagnos|medicine|prescription|symptom|^name$|fullname|firstname|lastname|username|summary|prompt|payload|^body$|headers|^query$|^params$|^sql$|^token$|^key$/i;

function secrets(): string[] {
  return Object.entries(process.env)
    .filter(
      ([key, value]) =>
        /key|token|secret|password|database_url|dsn/i.test(key) && value && value.length >= 6,
    )
    .flatMap(([, value]) => (value ? [value, encodeURIComponent(value)] : []));
}

/** Only sanitized data may reach either stdout or the remote transport. */
export function sanitizeText(value: string, maxLength = 8_000): string {
  let result = value.slice(0, 64_000);
  // Query values can include clinical notes and names that cannot be recognized
  // safely by text patterns. Never retain query/parameter diagnostics.
  result = result.replace(
    /(?:Failed query:|\bquery:|\bparams:)[\s\S]*/gi,
    '[REDACTED_DATABASE_QUERY]',
  );
  result = result.replace(
    /(invalid input (?:syntax for type|value for enum) [^:\n]{1,100}:)[^\n]*/gi,
    '$1 [REDACTED_DATABASE_VALUE]',
  );
  for (const secret of secrets()) result = result.split(secret).join(REDACTED);
  result = result
    .replace(
      /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis(?:s)?):\/\/[^\s'"<>]+/gi,
      '[REDACTED_DATABASE_URL]',
    )
    .replace(/\bBearer\s+[^\s,;'"}]+/gi, 'Bearer [REDACTED]')
    .replace(
      /\b(?:password|passwd|api[-_ ]?key|license[-_ ]?key|access[-_ ]?token|refresh[-_ ]?token|id[-_ ]?token|otp|verification[-_ ]?code|reset[-_ ]?code|pin(?:code)?|secret|authorization|cookie)\s*[=:]\s*(?:"[^"]*"|'[^']*'|[^\s,;}]+)/gi,
      '[REDACTED_CREDENTIAL]',
    )
    .replace(
      /\b(?:sk[-_][A-Za-z0-9_-]{12,}|xkeysib-[A-Za-z0-9_-]+|NR[A-Z]{2}-[A-Za-z0-9_-]+)\b/g,
      REDACTED,
    )
    .replace(/https?:\/\/[^\s'"<>]+/gi, (raw) => {
      try {
        const url = new URL(raw);
        const hadQuery = Boolean(url.search || url.hash);
        url.username = '';
        url.password = '';
        url.search = '';
        url.hash = '';
        return `${url.toString()}${hadQuery ? '?[REDACTED]' : ''}`;
      } catch {
        return '[REDACTED_URL]';
      }
    })
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[REDACTED_EMAIL]')
    .replace(/(?<![\w])\+?\d[\d ()-]{8,}\d(?![\w])/g, (candidate) => {
      const digits = candidate.replace(/\D/g, '');
      return digits.length >= 10 && digits.length <= 15 ? '[REDACTED_PHONE]' : candidate;
    });
  return result.slice(0, maxLength);
}

function sanitizeValue(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'string') {
    const trimmed = value.trim();
    // Existing callers sometimes JSON.stringify an event first. Parse before
    // redaction so nested request bodies and medical notes remain private.
    if (depth < MAX_DEPTH && trimmed.length <= 64_000 && /^[{[]/.test(trimmed)) {
      try {
        return JSON.stringify(sanitizeValue(JSON.parse(trimmed), depth + 1, seen));
      } catch {
        // Ordinary non-JSON text still receives credential/PII redaction.
      }
    }
    // Legacy loggers sometimes add a request-ID/context prefix before JSON.
    // Recognize a complete JSON object suffix before falling back to text.
    const objectStart = trimmed.indexOf('{');
    if (depth < MAX_DEPTH && objectStart > 0 && objectStart < 300 && trimmed.length <= 64_000) {
      try {
        const object = JSON.parse(trimmed.slice(objectStart));
        return `${sanitizeText(trimmed.slice(0, objectStart), 300)}${JSON.stringify(sanitizeValue(object, depth + 1, seen))}`;
      } catch {
        // A non-JSON suffix is ordinary text, not a structured event.
      }
    }
    return sanitizeText(value, 2_000);
  }
  if (value === undefined || typeof value === 'function' || typeof value === 'symbol')
    return undefined;
  if (value instanceof Date)
    return Number.isNaN(value.getTime()) ? '[Invalid Date]' : value.toISOString();
  if (depth >= MAX_DEPTH) return '[Truncated]';
  if (typeof value === 'object') {
    if (seen.has(value)) return '[Circular]';
    seen.add(value);
    if (Array.isArray(value)) {
      return value.slice(0, 20).map((entry) => sanitizeValue(entry, depth + 1, seen));
    }
    const output: Record<string, unknown> = Object.create(null);
    for (const [key, entry] of Object.entries(value).slice(0, MAX_KEYS)) {
      const normalized = key.replace(/[^a-z0-9]/gi, '');
      const safeKey = sanitizeText(key, 100);
      if (SENSITIVE_KEY.test(normalized)) {
        output[safeKey] = REDACTED;
        continue;
      }
      const safe = sanitizeValue(entry, depth + 1, seen);
      if (safe !== undefined) output[safeKey] = safe;
    }
    return output;
  }
  return '[Unsupported value]';
}

export function sanitizeAttributes(value: Record<string, unknown>): Record<string, unknown> {
  try {
    return sanitizeValue(value, 0, new WeakSet()) as Record<string, unknown>;
  } catch {
    return { sanitization_failed: true };
  }
}

function databaseErrorDetails(error: Error): { isDatabase: boolean; code?: string } {
  let current: unknown = error;
  let isDatabase = false;
  let code: string | undefined;
  for (let depth = 0; depth < 3 && current && typeof current === 'object'; depth += 1) {
    const entry = current as {
      name?: unknown;
      code?: unknown;
      cause?: unknown;
      constructor?: { name?: unknown };
    };
    if (
      entry.name === 'PostgresError' ||
      entry.name === 'DrizzleQueryError' ||
      entry.constructor?.name === 'PostgresError' ||
      entry.constructor?.name === 'DrizzleQueryError'
    )
      isDatabase = true;
    if (typeof entry.code === 'string' && /^[0-9A-Z]{5}$/.test(entry.code)) {
      isDatabase = true;
      code ??= entry.code;
    }
    current = entry.cause;
  }
  return { isDatabase, ...(code ? { code } : {}) };
}

export function sanitizeMessage(value: unknown): string {
  if (value instanceof Error) {
    return databaseErrorDetails(value).isDatabase
      ? SAFE_DATABASE_MESSAGE
      : sanitizeMessage(value.message);
  }
  if (typeof value === 'string') {
    const safe = sanitizeValue(value, 0, new WeakSet());
    return typeof safe === 'string' ? safe.slice(0, 8_000) : 'Application event';
  }
  if (value === undefined || value === null) return 'Application event';
  return (
    JSON.stringify(sanitizeValue(value, 0, new WeakSet()))?.slice(0, 8_000) ?? 'Application event'
  );
}

export function errorAttributes(error: unknown): Record<string, unknown> {
  if (!(error instanceof Error)) return {};
  const database = databaseErrorDetails(error);
  const message = database.isDatabase ? SAFE_DATABASE_MESSAGE : sanitizeMessage(error.message);
  const name = sanitizeText(error.name, 150);
  const frames = error.stack
    ?.split('\n')
    .filter((line) => /^\s+at\s/.test(line))
    .slice(0, 35);
  return {
    error_name: name,
    error_message: message,
    ...(database.code ? { db_error_code: database.code } : {}),
    ...(error.stack
      ? {
          stack_trace:
            `${name}: ${message}${frames?.length ? `\n${frames.map((frame) => sanitizeText(frame, 500)).join('\n')}` : ''}`.slice(
              0,
              12_000,
            ),
        }
      : {}),
  };
}

/** Client supplied IDs must be inert identifiers, never arbitrary header text. */
export function safeRequestId(value: unknown): string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value)
    ? value
    : `req_${randomUUID().replace(/-/g, '')}`;
}

export function safeEndpoint(value: string): string {
  return sanitizeText(value.split(/[?#]/, 1)[0] ?? '/', 500);
}
