import { createHmac, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';

// Keep the wire name and signature context so the two projects can roll out independently.
export const REQUEST_SOURCE_HEADER = 'x-vaidhyaa-login-source';
export const VERCEL_CLIENT_IP_HEADER = 'x-vercel-forwarded-for';
const MAX_SOURCE_AGE_MS = 60_000;

export function normalizeClientIp(value: string | null | undefined): string | null {
  const ip = value?.trim();
  if (!ip || ip.includes('%')) return null;

  const family = isIP(ip);
  if (family === 4) return ip;
  if (family !== 6) return null;

  const canonical = new URL(`http://[${ip}]`).hostname.slice(1, -1);
  const mapped = /^::ffff:([0-9a-f]+):([0-9a-f]+)$/.exec(canonical);
  if (!mapped) return canonical;

  return mapped
    .slice(1)
    .flatMap((part) => {
      const value = Number.parseInt(part, 16);
      return [value >> 8, value & 255];
    })
    .join('.');
}

function signSource(secret: string, source: string, requestId: string): Buffer {
  return createHmac('sha256', secret)
    .update(JSON.stringify(['portal-password-login', source, requestId]))
    .digest();
}

export function signRequestSource(ip: string, requestId: string, secret: string): string {
  const source = `${Date.now()};${ip}`;
  return `${source};${signSource(secret, source, requestId).toString('hex')}`;
}

export function verifyRequestSource(
  value: string,
  requestId: string,
  secret: string,
): string | null {
  const match = /^(\d{13});([0-9a-f:.]{1,45});([0-9a-f]{64})$/.exec(value);
  if (!match) return null;

  const [, timestamp, ip, signature] = match;
  if (
    !timestamp ||
    !ip ||
    !signature ||
    Math.abs(Date.now() - Number(timestamp)) > MAX_SOURCE_AGE_MS
  )
    return null;

  const expected = signSource(secret, `${timestamp};${ip}`, requestId);
  return timingSafeEqual(expected, Buffer.from(signature, 'hex')) ? normalizeClientIp(ip) : null;
}
