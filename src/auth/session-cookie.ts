/**
 * Browser sessions live in an httpOnly cookie, never in JavaScript-readable storage (plan P0: "secure sessions").
 *
 * - The frontend calls the API through its own origin (`/api/v1`, a Vercel rewrite), so the cookie is first-party:
 *   HttpOnly, Secure in production, SameSite=Lax, Path=/api.
 * - CSRF: SameSite=Lax already stops cross-site POSTs carrying the cookie in modern browsers; on top of that every
 *   state-changing request authenticated by the cookie must send the `X-Relax-CSRF: 1` header. A cross-site page
 *   cannot add a custom header without a CORS preflight, which the API refuses for foreign origins.
 * - `Authorization: Bearer` still works for non-browser clients (scripts, tests); it needs no CSRF header.
 */
export const SESSION_COOKIE = 'relax_session';
export const CSRF_HEADER = 'x-relax-csrf';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

interface CookieResponse {
  cookie(name: string, value: string, options: Record<string, unknown>): unknown;
  clearCookie(name: string, options: Record<string, unknown>): unknown;
}

const baseOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: '/api',
});

/** Sets the session cookie; it expires with the token (`exp`, seconds since epoch). */
export function setSessionCookie(res: CookieResponse, token: string, expSeconds: number, now: number = Date.now()): void {
  res.cookie(SESSION_COOKIE, token, { ...baseOptions(), maxAge: Math.max(0, expSeconds * 1000 - now) });
}

export function clearSessionCookie(res: CookieResponse): void {
  res.clearCookie(SESSION_COOKIE, baseOptions());
}

/** The session token from the Cookie header, if any (no cookie-parser dependency). */
export function readSessionCookie(cookieHeader: string | undefined): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === SESSION_COOKIE) {
      const value = part.slice(i + 1).trim();
      try {
        return decodeURIComponent(value) || undefined;
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export interface RequestToken {
  token: string | undefined;
  /** The token came from the cookie and this is a state-changing request without the CSRF header. */
  csrfMissing: boolean;
}

/** Bearer header first (non-browser clients), then the session cookie (browsers, CSRF header required to write). */
export function tokenFromRequest(req: { method?: string; headers: Record<string, string | string[] | undefined> }): RequestToken {
  const auth = req.headers.authorization;
  const header = typeof auth === 'string' ? auth : '';
  if (header.startsWith('Bearer ')) return { token: header.slice(7) || undefined, csrfMissing: false };
  const cookie = req.headers.cookie;
  const token = readSessionCookie(typeof cookie === 'string' ? cookie : undefined);
  const csrf = req.headers[CSRF_HEADER];
  const csrfMissing = Boolean(token) && !SAFE_METHODS.has((req.method ?? 'GET').toUpperCase()) && csrf !== '1';
  return { token, csrfMissing };
}
