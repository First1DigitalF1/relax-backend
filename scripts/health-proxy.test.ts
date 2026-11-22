/**
 * Deployment fixes: GET /api/v1/health (public liveness, no details) and Express `trust proxy` with a fixed hop count
 * (client IP for rate limiting behind Render's proxy, not spoofable through X-Forwarded-For).
 * Boots a minimal Nest app on 127.0.0.1 (random port). No database, no external network, no files.
 *   npx tsx scripts/health-proxy.test.ts
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { Controller, Get, Module, Req } from '@nestjs/common';
import { NestFactory, Reflector } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { IS_PUBLIC_KEY } from '../src/auth/auth.decorators.js';
import { applyTrustProxy, trustProxyHops } from '../src/common/trust-proxy.js';
import { HealthController } from '../src/health/health.controller.js';
import { HealthModule } from '../src/health/health.module.js';

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void): Promise<void> {
  await fn();
  passed++;
  console.log(`  ok  ${name}`);
}

/** Test-only route that reports what Express (and so the rate limiter) sees as the client IP. */
@Controller('test-ip')
class IpEchoController {
  @Get()
  ip(@Req() req: { ip?: string }): { ip: string | undefined } {
    return { ip: req.ip };
  }
}
@Module({ imports: [HealthModule], controllers: [IpEchoController] })
class TestModule {}

async function boot(env: Record<string, string | undefined>) {
  const app = await NestFactory.create<NestExpressApplication>(TestModule, { logger: false });
  applyTrustProxy(app, env);
  app.setGlobalPrefix('api/v1'); // same prefix as main.ts
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address() as AddressInfo;
  const get = (path: string, headers: Record<string, string> = {}) => fetch(`http://127.0.0.1:${port}/api/v1${path}`, { headers });
  const ipFor = async (xff?: string) => ((await (await get('/test-ip', xff ? { 'x-forwarded-for': xff } : {})).json()) as { ip: string }).ip;
  return { app, get, ipFor };
}
const loopback = (ip: string) => ['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(ip);

// ───────────── Health ─────────────

await check('GET /api/v1/health -> 200 {"status":"ok"} with nothing else in the body', async () => {
  const { app, get } = await boot({});
  try {
    const res = await get('/health');
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /application\/json/);
    assert.deepEqual(await res.json(), { status: 'ok' });
  } finally {
    await app.close();
  }
});

await check('health is public (opted out of the global JWT guard) and not rate-limit exempt', () => {
  const r = new Reflector();
  const handler = HealthController.prototype.check;
  assert.equal(r.getAllAndOverride(IS_PUBLIC_KEY, [handler, HealthController]), true);
  assert.equal(Reflect.getMetadataKeys(handler).some((k) => String(k).toLowerCase().includes('skip')), false);
});

await check('health body leaks no environment, database or host details', async () => {
  const secretish = { DATABASE_URL: 'postgresql://u:p@db.internal:5432/x', JWT_SECRET: 'x'.repeat(40), NODE_ENV: 'production' };
  const { app, get } = await boot(secretish);
  try {
    const text = await (await get('/health')).text();
    assert.ok(!/postgres|db\.internal|production|xxxx|127\.0\.0\.1|version|uptime|memory/i.test(text), text);
  } finally {
    await app.close();
  }
});

// ───────────── Trust proxy ─────────────

await check('hop count: off by default, 1 on Render, explicit TRUST_PROXY_HOPS wins; invalid values fail at boot', () => {
  assert.equal(trustProxyHops({}), 0);
  assert.equal(trustProxyHops({ RENDER: 'false' }), 0);
  assert.equal(trustProxyHops({ RENDER: 'true' }), 1);
  assert.equal(trustProxyHops({ RENDER: 'true', TRUST_PROXY_HOPS: '2' }), 2);
  assert.equal(trustProxyHops({ RENDER: 'true', TRUST_PROXY_HOPS: '0' }), 0);
  assert.equal(trustProxyHops({ TRUST_PROXY_HOPS: ' 1 ' }), 1);
  for (const bad of ['true', '-1', '1.5', 'abc', '6', '100', 'loopback']) {
    assert.throws(() => trustProxyHops({ TRUST_PROXY_HOPS: bad }), /TRUST_PROXY_HOPS must be an integer/, bad);
  }
});

await check('without trust proxy (local default): X-Forwarded-For is ignored; req.ip is the socket address', async () => {
  const { app, ipFor } = await boot({});
  try {
    assert.ok(loopback(await ipFor()), 'no header');
    assert.ok(loopback(await ipFor('203.0.113.9')), 'forged header ignored');
  } finally {
    await app.close();
  }
});

await check('on Render (1 hop): req.ip is the client address added by the proxy; forged left-most entries are ignored', async () => {
  const { app, ipFor } = await boot({ RENDER: 'true' });
  try {
    // Render's proxy appends the real client address as the right-most entry.
    assert.equal(await ipFor('198.51.100.7'), '198.51.100.7');
    // A client forging its own header cannot choose the IP: only the proxy-appended entry counts.
    assert.equal(await ipFor('1.2.3.4, 198.51.100.7'), '198.51.100.7');
    assert.equal(await ipFor('10.0.0.1, 1.2.3.4, 198.51.100.7'), '198.51.100.7');
    // Two different clients get two different trackers (separate rate-limit buckets).
    assert.notEqual(await ipFor('198.51.100.7'), await ipFor('198.51.100.8'));
  } finally {
    await app.close();
  }
});

await check('explicit 2 hops: the second address from the right is the client; anything further left is ignored', async () => {
  const { app, ipFor } = await boot({ TRUST_PROXY_HOPS: '2' });
  try {
    assert.equal(await ipFor('6.6.6.6, 198.51.100.7, 10.1.2.3'), '198.51.100.7');
  } finally {
    await app.close();
  }
});

console.log(`\n${passed} checks passed`);
