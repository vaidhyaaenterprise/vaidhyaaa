import { createHash } from 'node:crypto';
import type { NextRequest } from 'next/server';

const COOKIE_AGE_SECONDS = 365 * 24 * 60 * 60;
const PUBLIC_ID_PATTERN = /^[a-f0-9]{32}$/;
const TOKEN_PATTERN = /^[\w.-]{1,2048}$/;

type PortalCookie = { id: string; token: string };

export function isPortalToken(value: unknown): value is string {
  return typeof value === 'string' && TOKEN_PATTERN.test(value);
}

export function portalSessionId(token: string): string {
  return createHash('sha256').update(token).digest('hex').slice(0, 32);
}

export function portalCookies(request: NextRequest, secure: boolean) {
  const selector = secure ? '__Host-vaidhyaa_portal' : 'vaidhyaa_portal';
  const credentialPrefix = `${selector}_`;
  const id = request.cookies.get(selector)?.value;
  const token =
    id && PUBLIC_ID_PATTERN.test(id)
      ? request.cookies.get(`${credentialPrefix}${id}`)?.value
      : undefined;
  const current: PortalCookie | null =
    id && isPortalToken(token) && id === portalSessionId(token) ? { id, token } : null;

  function write(headers: Headers, name: string, value: string, maxAge: number) {
    headers.append(
      'set-cookie',
      `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`,
    );
  }

  return {
    current,
    hasSelection: id !== undefined,
    establish(headers: Headers, token: string) {
      const nextId = portalSessionId(token);
      for (const { name } of request.cookies.getAll()) {
        if (name.startsWith(credentialPrefix) && name !== `${credentialPrefix}${nextId}`) {
          write(headers, name, '', 0);
        }
      }
      write(headers, selector, nextId, COOKIE_AGE_SECONDS);
      write(headers, `${credentialPrefix}${nextId}`, token, COOKIE_AGE_SECONDS);
    },
    expire(headers: Headers) {
      // A late response for the previous account cannot clear a newer login.
      if (current) write(headers, `${credentialPrefix}${current.id}`, '', 0);
    },
  };
}
