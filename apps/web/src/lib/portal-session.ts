export const SESSION_REVISION_KEY = 'vaidhyaa_session_revision';
export const SESSION_ID_HEADER = 'x-vaidhyaa-session-id';

const LEGACY_SHARED_KEY = 'vaidya_shared_auth_session_v1';
const LEGACY_TOKEN_KEY = 'vaidya_access_token';
const LEGACY_KEYS = [
  LEGACY_SHARED_KEY,
  LEGACY_TOKEN_KEY,
  'vaidya_dev_auth',
  'vaidhyaa_tab_session_id',
];

let sessionId: string | null = null;
let observedRevision: string | null = null;
let sessionVersion = 0;
let legacyToken: string | null = null;

function storedRevision(): string | null {
  try {
    return window.localStorage.getItem(SESSION_REVISION_KEY);
  } catch {
    return null;
  }
}

export function getAuthSessionVersion(): number {
  const revision = storedRevision();
  if (revision !== observedRevision) {
    observedRevision = revision;
    sessionVersion += 1;
  }
  return sessionVersion;
}

export function getPortalSessionId(): string | null {
  return sessionId;
}

export function setPortalSessionId(id: string | null): void {
  if (sessionId === id) return;
  sessionId = id;
  sessionVersion += 1;
}

/** Only a change notification is shared. The cookie identifies the new session. */
export function publishPortalSessionChange(id: string | null): void {
  setPortalSessionId(id);
  sessionVersion += 1;
  try {
    observedRevision = window.crypto.randomUUID();
    window.localStorage.setItem(SESSION_REVISION_KEY, observedRevision);
  } catch {
    // A document without storage can still use its cookie.
  }
}

export async function updateBrowserSession<T>(operation: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  return locks ? await locks.request('vaidhyaa-portal-session', operation) : operation();
}

/** Remove legacy browser credentials immediately and hold one candidate for server verification. */
export function collectLegacyPortalSession(): void {
  let shared: string | null | undefined;
  let tabToken: string | null = null;
  try {
    shared = window.localStorage.getItem(LEGACY_SHARED_KEY);
    for (const key of LEGACY_KEYS) window.localStorage.removeItem(key);
  } catch {
    // A storage failure cannot establish an authenticated session.
  }
  try {
    tabToken = window.sessionStorage.getItem(LEGACY_TOKEN_KEY);
    for (const key of LEGACY_KEYS) window.sessionStorage.removeItem(key);
  } catch {
    // Same as above, including browsers with disabled storage.
  }
  if (storedRevision() !== null) {
    legacyToken = null;
    return;
  }
  try {
    const token = shared === null ? tabToken : shared ? readLegacySharedToken(shared) : null;
    if (typeof token === 'string' && /^[\w.-]{1,2048}$/.test(token)) legacyToken = token;
  } catch {
    legacyToken = null;
  }
}

function readLegacySharedToken(raw: string): unknown {
  const record = JSON.parse(raw) as { version?: number; token?: unknown; signed_out?: boolean };
  return record.version === 1 && !record.signed_out ? record.token : null;
}

export function takeLegacyPortalToken(): string | null {
  const token = storedRevision() === null ? legacyToken : null;
  legacyToken = null;
  return token;
}
