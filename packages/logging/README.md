# Server application logging

`@vaidya/logging` is a Node-only package. Never import it in a client component.
It reads `NEW_RELIC_LICENSE_KEY` only in the server runtime and posts sanitized,
structured batches to the New Relic US Log API. Missing configuration disables
remote delivery and emits a warning; application functionality continues.

```ts
import { getLogger, withLogContext } from '@vaidya/logging';

const logger = getLogger('vaidhyaa-backend');
withLogContext({ request_id: 'req_example', endpoint: '/v1/health' }, () => {
  logger.info('Request completed.', { status_code: 200, execution_time: 12 });
});
await logger.flush();
```

Use `setLogFlushScheduler(serviceName, callback)` to attach flushing to the
runtime's request lifecycle. The API uses Vercel `waitUntil`; Next uses `after`.
Outside those runtimes, logs flush in a microtask. CLI/bootstrap/shutdown paths
should explicitly await `flushAllLogs()` before exiting. No idle timer or
persistent warm function is required.

Every event is written once to sanitized stdout before it is queued. Delivery
uses batches of at most 50 events / 500 KB, an eight-second flush budget,
1.5-second per-attempt timeouts and at most three attempts. Authentication and
other permanent HTTP failures are not retried. A queue overflow or exhausted
retry writes a structured warning with an unforwarded-event count, a fixed
`delivery_reason`, and the last HTTP `status_code` when a response was received.
No provider response body, credentials or request headers are included. These
warnings do not recursively forward themselves.

This provides bounded, best-effort remote delivery. Stdout is the fallback if
New Relic remains unavailable; there is no durable local queue in a serverless
function. A platform log drain is required for replay/delivery guarantees across
forced function termination or long provider outages. Do not configure a second
drain for the same events without a deduplication plan.

Sanitization is applied before stdout and forwarding, including nested objects,
JSON-stringified messages, credential-bearing URLs, environment secret values,
emails and phone numbers. Request bodies/headers, patient fields, prompts and
provider payloads are redacted. Callers must still use event metadata instead of
free-text patient or conversation data.
