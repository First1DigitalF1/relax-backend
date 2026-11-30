/**
 * Slice 1 (secure sessions): the session travels in an httpOnly cookie; writes authenticated by the cookie need the
 * X-Relax-CSRF header; Bearer still works for scripts. Pure functions plus the guard with a fake account store.
 * No network, no database.   npx tsx scripts/session-cookie.test.ts
 */
import assert from 'node:assert/strict';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { AuthGuard } from '../src/auth/auth.guard.js';
import { IS_PUBLIC_KEY } from '../src/auth/auth.decorators.js';
import { clearSessionCookie, readSessionCookie, SESSION_COOKIE, setSessionCookie, tokenFromRequest } from '../src/auth/session-cookie.js';

let passed = 0;
const t = async (name: string, fn: () => unknown) => { await fn(); passed++; console.log(`  ok   ${name}`); };

await t('cookie header parsing: finds the session among other cookies, tolerates junk', () => {
  assert.equal(readSessionCookie(`a=1; ${SESSION_COOKIE}=abc.def.ghi; b=2`), 'abc.def.ghi');
  assert.equal(readSessionCookie('a=1'), undefined);
  assert.equal(readSessionCookie(undefined), undefined);
  assert.equal(readSessionCookie(`${SESSION_COOKIE}=%E0%A4%A`), undefined, 'bad encoding ignored');
});

await t('token source: Bearer first (no CSRF needed); cookie reads are fine; cookie writes need X-Relax-CSRF: 1', () => {
  const cookie = `${SESSION_COOKIE}=tok`;
  assert.deepEqual(tokenFromRequest({ method: 'POST', headers: { authorization: 'Bearer b1', cookie } }), { token: 'b1', csrfMissing: false });
  assert.deepEqual(tokenFromRequest({ method: 'GET', headers: { cookie } }), { token: 'tok', csrfMissing: false });
  assert.deepEqual(tokenFromRequest({ method: 'POST', headers: { cookie } }), { token: 'tok', csrfMissing: true });
  assert.deepEqual(tokenFromRequest({ method: 'PATCH', headers: { cookie, 'x-relax-csrf': '1' } }), { token: 'tok', csrfMissing: false });
  assert.deepEqual(tokenFromRequest({ method: 'DELETE', headers: { cookie, 'x-relax-csrf': 'yes' } }), { token: 'tok', csrfMissing: true });
  assert.deepEqual(tokenFromRequest({ method: 'POST', headers: {} }), { token: undefined, csrfMissing: false });
});

await t('cookie attributes: httpOnly, SameSite=Lax, Path=/api, expires with the token; clear uses the same path', () => {
  const calls: unknown[][] = [];
  const res = { cookie: (...a: unknown[]) => calls.push(['set', ...a]), clearCookie: (...a: unknown[]) => calls.push(['clear', ...a]) };
  setSessionCookie(res, 'tok', 1_000 + 3600, 1_000_000);
  const [, name, value, opts] = calls[0] as [string, string, string, Record<string, unknown>];
  assert.equal(name, SESSION_COOKIE); assert.equal(value, 'tok');
  assert.equal(opts.httpOnly, true); assert.equal(opts.sameSite, 'lax'); assert.equal(opts.path, '/api');
  assert.equal(opts.maxAge, (1_000 + 3600) * 1000 - 1_000_000);
  clearSessionCookie(res);
  assert.equal((calls[1] as [string, string, Record<string, unknown>])[2].path, '/api');
});

// Guard with a real JWT and a fake account store.
const jwt = new JwtService({ secret: 'test-secret-for-session-cookie' });
const account = { role: 'ADMIN', active: true, mustChangePassword: false, tokenVersion: 0, emailVerifiedAt: null };
const prisma = { user: { findUnique: async () => account } } as never;
const ctx = (req: Record<string, unknown>, isPublic = false) => {
  const handler = () => undefined;
  if (isPublic) Reflect.defineMetadata(IS_PUBLIC_KEY, true, handler);
  return { getHandler: () => handler, getClass: () => class {}, switchToHttp: () => ({ getRequest: () => req }) } as never;
};
const guard = new AuthGuard(jwt, new Reflector(), prisma);
const token = await jwt.signAsync({ sub: 'u1', role: 'ADMIN', tv: 0 });
const rejects = async (p: Promise<unknown>, code: string, status: number) =>
  assert.rejects(p, (e: { getStatus(): number; getResponse(): { error: { code: string } } }) => e.getStatus() === status && e.getResponse().error.code === code);

await t('guard: cookie session works for reads and for writes with the CSRF header', async () => {
  const get = { method: 'GET', headers: { cookie: `${SESSION_COOKIE}=${token}` } } as Record<string, unknown>;
  assert.equal(await guard.canActivate(ctx(get)), true);
  assert.deepEqual(get.user, { id: 'u1', role: 'ADMIN' });
  assert.equal(await guard.canActivate(ctx({ method: 'POST', headers: { cookie: `${SESSION_COOKIE}=${token}`, 'x-relax-csrf': '1' } })), true);
});

await t('guard: a cookie write without the CSRF header is refused (403 CSRF_REQUIRED); no token is 401', async () => {
  await rejects(guard.canActivate(ctx({ method: 'POST', headers: { cookie: `${SESSION_COOKIE}=${token}` } })), 'CSRF_REQUIRED', 403);
  await rejects(guard.canActivate(ctx({ method: 'POST', headers: {} })), 'UNAUTHENTICATED', 401);
});

await t('guard on public routes: a cookie write without the header is treated as anonymous, not as the user', async () => {
  const req = { method: 'POST', headers: { cookie: `${SESSION_COOKIE}=${token}` } } as Record<string, unknown>;
  assert.equal(await guard.canActivate(ctx(req, true)), true);
  assert.equal(req.user, undefined);
});

console.log(`\n${passed} passed, 0 failed`);
