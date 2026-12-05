// Browser-safe allowlists only. Never import the server logging transport here.
export const BROWSER_ERROR_EVENTS = [
  'javascript_error',
  'unhandled_rejection',
  'api_failure',
  'render_error',
] as const;

export type BrowserErrorEventName = (typeof BROWSER_ERROR_EVENTS)[number];

export type BrowserErrorEvent = {
  event: BrowserErrorEventName;
  endpoint: string;
  error_name: string;
  request_id?: string;
  status_code?: number;
  method?: string;
  digest?: string;
  stack_trace?: string;
};

const SAFE_ROUTE_SEGMENTS = new Set(
  'api backend v1 auth login logout register registration verify-email request-otp verify-otp resend-verification-code forgot-password reset-password resend-password-reset-code verify-password-reset-code health ready live me clinics doctors doctor doctor-services services doctor-schedules schedules hours holidays booking-rules appointments appointment-requests appointment-actions appointment-status slots availability hold release preview confirm cancel reschedule approve reject visit visited history patient-history patients analytics today activity-log settings clinic-setup call-inbox knowledge knowledge-base search calls users credentials pause resume phone email verify notifications notification-preferences whatsapp agent agent-settings deployment status slot-reconciliation retry run consent internal platform payment payments callbacks emergency'.split(
    ' ',
  ),
);

/** Drop all query values and replace unknown/dynamic path components. */
export function safeTelemetryEndpoint(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return '/';
  const pathname = value.slice(0, 2_048).split(/[?#]/, 1)[0] ?? '/';
  return (
    '/' +
    pathname
      .split('/')
      .filter(Boolean)
      .slice(0, 12)
      .map((part) => (SAFE_ROUTE_SEGMENTS.has(part) ? part : ':id'))
      .join('/')
  );
}

const SAFE_ERROR_NAMES = new Set([
  'Error',
  'TypeError',
  'ReferenceError',
  'SyntaxError',
  'RangeError',
  'URIError',
  'EvalError',
  'AggregateError',
  'DOMException',
  'ApiRequestError',
  'ApiRequestTimeoutError',
]);

export function safeBrowserErrorName(value: unknown): string {
  return typeof value === 'string' && SAFE_ERROR_NAMES.has(value) ? value : 'Error';
}

export function safeTelemetryRequestId(value: unknown): string | undefined {
  return typeof value === 'string' && /^req_[a-f0-9]{16,64}$/i.test(value) ? value : undefined;
}

export function safeErrorDigest(value: unknown): string | undefined {
  return typeof value === 'string' && /^[a-f0-9]{1,64}$/i.test(value) ? value : undefined;
}

/** Keep only application asset locations; never include the error's message. */
export function safeBrowserStack(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const locations = value
    .slice(0, 12_000)
    .split('\n')
    .slice(0, 20)
    .flatMap((line) => {
      if (!/^\s*(?:at\s|[a-zA-Z0-9_.$<>]*@)/.test(line)) return [];
      const match = /(\/_next\/static\/[a-zA-Z0-9_./-]+):(\d{1,7}):(\d{1,7})(?:\)|\s|$)/.exec(line);
      return match ? [`at ${match[1]}:${match[2]}:${match[3]}`] : [];
    })
    .slice(0, 10);
  return locations.length ? locations.join('\n').slice(0, 2_000) : undefined;
}
