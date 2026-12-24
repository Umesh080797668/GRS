import { randomUUID } from 'crypto';
import { ForbiddenException } from '@nestjs/common';
import { isOriginAllowed } from '../common/security/origins';
import type { Request, Response } from 'express';

/**
 * The web refresh token lives only in an HttpOnly cookie, so injected script
 * (XSS) can never read it.
 *
 *   AUTH_COOKIE_SAMESITE = strict (default) | lax | none
 *   AUTH_COOKIE_DOMAIN   = optional, e.g. .example.lk to share across app./api.
 *   AUTH_COOKIE_SECURE   = force Secure outside production
 *   WEB_REFRESH_IN_BODY  = "true" re-enables the legacy JSON field (migration only)
 *
 * SameSite=Strict needs the dashboard and API to be the same site (same
 * registrable domain, or the API proxied under the dashboard origin).
 * See docs/runbooks/web-session-cookie.md.
 */
const isProd = () => process.env.NODE_ENV === 'production';

export const refreshCookieName = () =>
  process.env.AUTH_COOKIE_NAME || (isProd() ? '__Secure-grs_rt' : 'grs_rt');

export function readCookie(req: Request | undefined, name: string): string | undefined {
  const header: string | undefined = req?.headers?.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

function cookieAttributes(maxAgeMs?: number): string {
  const sameSite = (process.env.AUTH_COOKIE_SAMESITE || 'strict').toLowerCase();
  const sameSiteValue = sameSite === 'none' ? 'None' : sameSite === 'lax' ? 'Lax' : 'Strict';
  const secure = isProd() || process.env.AUTH_COOKIE_SECURE === 'true' || sameSiteValue === 'None';
  const parts = ['Path=/v1/auth', 'HttpOnly', `SameSite=${sameSiteValue}`];
  if (secure) parts.push('Secure');
  if (process.env.AUTH_COOKIE_DOMAIN) parts.push(`Domain=${process.env.AUTH_COOKIE_DOMAIN}`);
  if (maxAgeMs !== undefined) {
    parts.push(`Max-Age=${Math.floor(maxAgeMs / 1000)}`);
    parts.push(`Expires=${new Date(Date.now() + maxAgeMs).toUTCString()}`);
  }
  return parts.join('; ');
}

function appendCookie(res: Response | undefined, value: string): void {
  if (!res?.setHeader) return;
  const prev = res.getHeader?.('Set-Cookie');
  const list = Array.isArray(prev) ? prev : prev ? [String(prev)] : [];
  res.setHeader('Set-Cookie', [...list, value]);
}

export const deviceCookieName = () =>
  process.env.AUTH_DEVICE_COOKIE_NAME || (isProd() ? '__Secure-grs_did' : 'grs_did');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEVICE_COOKIE_TTL_MS = 365 * 24 * 60 * 60 * 1000;

/**
 * Random id that marks one browser. It survives sign-out, so signing in again from the
 * same browser replaces its entry in the signed-in devices list instead of adding one.
 * It only labels a browser: it never authenticates anything.
 */
export function ensureDeviceCookie(
  req: Request | undefined,
  res: Response | undefined,
): string | undefined {
  const existing = readCookie(req, deviceCookieName());
  if (existing && UUID_RE.test(existing)) return existing.toLowerCase();
  if (!res?.setHeader) return undefined;
  const id = randomUUID();
  appendCookie(res, `${deviceCookieName()}=${id}; ${cookieAttributes(DEVICE_COOKIE_TTL_MS)}`);
  return id;
}

export const WEB_REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export function setRefreshCookie(res: Response | undefined, token: string): void {
  appendCookie(res, `${refreshCookieName()}=${encodeURIComponent(token)}; ${cookieAttributes(WEB_REFRESH_TTL_MS)}`);
}

export function clearRefreshCookie(res: Response | undefined): void {
  appendCookie(res, `${refreshCookieName()}=; ${cookieAttributes(0)}`);
}

/**
 * Cookie-authenticated requests must come from an allowed origin. SameSite is the
 * first defence; this closes the gap for browsers or proxies that weaken it.
 */
export function assertCookieRequestOrigin(req: Request | undefined): void {
  const headers = req?.headers ?? {};
  const origin = headers['origin'];
  const fetchSite = headers['sec-fetch-site'];
  if (typeof origin === 'string' && origin !== 'null') {
    if (isOriginAllowed(origin)) return;
  } else if (fetchSite === 'same-origin' || fetchSite === 'same-site') {
    return;
  }
  throw new ForbiddenException({ code: 'CSRF_BLOCKED', message: 'Request origin not allowed' });
}

/** Moves the refresh token of a web session into the cookie. */
export function deliverSession<T extends object>(result: T, clientType: string | undefined, res: Response | undefined): T {
  const token = (result as { refreshToken?: unknown })?.refreshToken;
  if (clientType !== 'web' || typeof token !== 'string' || !res?.setHeader) return result;
  setRefreshCookie(res, token);
  if (process.env.WEB_REFRESH_IN_BODY === 'true') return result;
  const { refreshToken: _omit, ...rest } = result as T & { refreshToken?: unknown };
  return rest as unknown as T;
}
