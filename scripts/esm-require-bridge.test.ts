/**
 * ESM/CJS loading of @nestjs/throttler (CJS) with NestJS 12 (ESM-only), and unchanged rate limiting.
 *
 * Vercel Functions cannot require() ES modules (production crash: ERR_REQUIRE_ESM from throttler.decorator.js). That
 * runtime is reproduced with `node --no-experimental-require-module`. The children run plain compiled JavaScript
 * (like Vercel); tsx is not used for them because its loader hooks would mask the problem.
 *
 * Writes a temporary build to node_modules/.cache/esm-bridge-test (ignored by Git, removed at the end). Starts
 * short-lived servers on 127.0.0.1 only. No database (the full-app check uses an unreachable dummy URL), no network.
 *   npx tsx scripts/esm-require-bridge.test.ts
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = path.join(ROOT, 'node_modules', '.cache', 'esm-bridge-test');
const NO_REQUIRE_ESM = '--no-experimental-require-module';
const url = (rel: string) => pathToFileURL(path.join(OUT, rel)).href;

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void): Promise<void> {
  await fn();
  passed++;
  console.log(`  ok  ${name}`);
}
function node(args: string[], env: Record<string, string> = {}, timeout = 120_000) {
  const r = spawnSync(process.execPath, args, { cwd: ROOT, env: { ...process.env, ...env }, encoding: 'utf8', timeout });
  return { ...r, out: `${r.stdout}\n${r.stderr}` };
}
const result = (out: string) => out.split('\n').find((l) => l.startsWith('RESULT')) ?? `(no RESULT) ${out.slice(-1500)}`;

/**
 * Plain-JS scenario (ESM): bridge first (like main.ts), then a Nest app with the real throttler options, guard and
 * exception filter. Decorators are applied with Reflect.decorate because this script is not compiled.
 */
const scenario = (withBridge: boolean) => `
import 'reflect-metadata';
${withBridge ? `import '${url('common/esm-require-bridge.js')}';` : ''}
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
try {
  const { Controller, Get, Module, Post } = await import('@nestjs/common');
  const { APP_FILTER, APP_GUARD, NestFactory, Reflector } = await import('@nestjs/core');
  const { ThrottlerGuard, ThrottlerModule } = await import('@nestjs/throttler');
  const { LoginRateLimit, throttlerOptions } = await import('${url('common/rate-limit.js')}');
  const { AllExceptionsFilter } = await import('${url('common/http-exception.filter.js')}');
  const results = [];

  const throttlerRequire = createRequire(createRequire(import.meta.url).resolve('@nestjs/throttler'));
  assert.equal(throttlerRequire('@nestjs/core').Reflector, Reflector, 'one shared @nestjs/core instance');
  results.push('shared instances');

  class TestController { login() { return { ok: true }; } plain() { return { ok: true }; } }
  const d = (k) => Object.getOwnPropertyDescriptor(TestController.prototype, k);
  Reflect.decorate([Post('login'), LoginRateLimit()], TestController.prototype, 'login', d('login'));
  Reflect.decorate([Get('plain')], TestController.prototype, 'plain', d('plain'));
  Reflect.decorate([Controller('t')], TestController);
  class TestModule {}
  Reflect.decorate([Module({
    imports: [ThrottlerModule.forRoot(throttlerOptions)],
    controllers: [TestController],
    providers: [{ provide: APP_FILTER, useClass: AllExceptionsFilter }, { provide: APP_GUARD, useClass: ThrottlerGuard }],
  })], TestModule);

  const app = await NestFactory.create(TestModule, { logger: false });
  await app.listen(0, '127.0.0.1');
  const base = 'http://127.0.0.1:' + app.getHttpServer().address().port;
  const login = (email) => fetch(base + '/t/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) });
  try {
    for (let i = 1; i <= 5; i++) assert.equal((await login('a@example.test')).status, 201, 'login ' + i);
    const blocked = await login('A@example.test ');
    assert.equal(blocked.status, 429);
    assert.deepEqual(await blocked.json(), { error: { code: 'RATE_LIMITED' } });
    assert.equal((await login('b@example.test')).status, 201);
    results.push('login 5/min per IP+email');

    // default limiter: 120 / minute per IP, counted per route (the throttler keys on class + handler + tracker).
    for (let i = 1; i <= 120; i++) assert.equal((await fetch(base + '/t/plain')).status, 200, 'plain ' + i);
    const over = await fetch(base + '/t/plain');
    assert.equal(over.status, 429);
    assert.deepEqual(await over.json(), { error: { code: 'RATE_LIMITED' } });
    assert.ok(over.headers.get('retry-after'), 'Retry-After kept');
    results.push('default 120/min per IP per route');
  } finally {
    await app.close();
  }
  console.log('RESULT ok ' + JSON.stringify(results));
} catch (e) {
  console.log('RESULT ' + (e.code ?? 'error') + ' ' + String(e.stack ?? e).split('\\n')[0]);
}
`;

try {
  // Compile with the project's own build config (same as `npm run build`), into an ignored cache folder.
  fs.rmSync(OUT, { recursive: true, force: true });
  const tsc = node([path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc'), '-p', 'tsconfig.build.json', '--outDir', OUT]);
  assert.equal(tsc.status, 0, tsc.out);

  await check('Vercel-like runtime (no require(esm)), no bridge: throttler crashes with ERR_REQUIRE_ESM (production error reproduced)', () => {
    const r = node([NO_REQUIRE_ESM, '--input-type=module', '-e', scenario(false)]);
    assert.match(result(r.out), /^RESULT ERR_REQUIRE_ESM .*@nestjs[\\/]common[\\/]index\.js/, r.out);
  });

  await check('Vercel-like runtime with the bridge: throttler loads; login + default limits answer 429 RATE_LIMITED', () => {
    const r = node([NO_REQUIRE_ESM, '--input-type=module', '-e', scenario(true)]);
    assert.match(result(r.out), /^RESULT ok \["shared instances","login 5\/min per IP\+email","default 120\/min per IP per route"\]$/, r.out);
  });

  await check('normal runtime (require(esm) available) with the bridge: identical behaviour', () => {
    const r = node(['--input-type=module', '-e', scenario(true)]);
    assert.match(result(r.out), /^RESULT ok /, r.out);
  });

  await check('Vercel-like runtime: the compiled main.js loads the whole app graph (fails only at the dummy database)', () => {
    // Unreachable dummy database (nothing listens on port 1); NODE_ENV=production skips Swagger; the API port is
    // random. The process either starts or stops at the database connection, never with a module-loading error.
    const r = node([NO_REQUIRE_ESM, path.join(OUT, 'main.js')], {
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://nobody:nothing@127.0.0.1:1/none',
      JWT_SECRET: 'test-only-secret-not-used-anywhere-0123456789',
      PORT: '0',
      CORS_ORIGINS: 'http://localhost:3000',
      MAIL_PROVIDER: '',
      TRUST_PROXY_HOPS: '',
      RENDER: '',
    }, 30_000);
    assert.ok(!/ERR_REQUIRE_ESM|ERR_REQUIRE_ASYNC_MODULE|ERR_MODULE_NOT_FOUND|Cannot find module/.test(r.out), r.out.slice(-2000));
    assert.match(r.out, /Nest application successfully started|ECONNREFUSED|Can't reach database|P1001|connect/i, r.out.slice(-2000));
  });

  await check('bridge is idempotent: existing require.cache entries are never replaced', async () => {
    const r = node(['--input-type=module', '-e', `
      const { registerEsmRequireBridge } = await import('${url('common/esm-require-bridge.js')}');
      console.log('RESULT ' + JSON.stringify(registerEsmRequireBridge()));`]);
    assert.equal(result(r.out), 'RESULT []', r.out);
  });
} finally {
  fs.rmSync(OUT, { recursive: true, force: true });
}

console.log(`\n${passed} checks passed`);
