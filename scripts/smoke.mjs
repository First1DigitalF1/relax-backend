// End-to-end smoke test for slice W0 against a running API.
// Usage: npm run test:smoke   (needs the DB and API running, and SEED_ADMIN_* in .env)
import assert from 'node:assert/strict';

const base = `http://localhost:${process.env.PORT ?? 4000}/api/v1`;
const results = [];

async function call(method, path, { token, body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

async function check(name, fn) {
  await fn();
  results.push(name);
  console.log(`  ok  ${name}`);
}

await check('public GET /cities returns 4 seeded cities with Arabic intact', async () => {
  const { status, json } = await call('GET', '/cities');
  assert.equal(status, 200);
  assert.ok(json.length >= 4);
  const riyadh = json.find((c) => c.id === 'city-riyadh');
  assert.equal(riyadh.nameAr, 'الرياض');
  assert.equal(riyadh.nameEn, 'Riyadh');
  assert.equal(typeof riyadh.deliveryFee, 'number');
  assert.ok(riyadh.neighborhoods.includes('النرجس'));
  assert.equal(json.find((c) => c.id === 'city-dammam').deliveryFee, 25);
});

await check('public GET /branches returns cityName and address', async () => {
  const { status, json } = await call('GET', '/branches');
  assert.equal(status, 200);
  const b = json.find((x) => x.id === 'branch-dammam');
  assert.equal(b.cityName, 'الدمام');
  assert.equal(b.address, 'طريق الملك فيصل، حي الشاطئ، الخبر');
});

await check('login with wrong password -> 401 AUTH_INVALID_CREDENTIALS', async () => {
  const { status, json } = await call('POST', '/auth/login', {
    body: { email: process.env.SEED_ADMIN_EMAIL, password: 'wrong-password' },
  });
  assert.equal(status, 401);
  assert.equal(json.error.code, 'AUTH_INVALID_CREDENTIALS');
});

await check('login with unknown email -> same 401 code', async () => {
  const { status, json } = await call('POST', '/auth/login', { body: { email: 'nobody@relax.sa', password: 'x' } });
  assert.equal(status, 401);
  assert.equal(json.error.code, 'AUTH_INVALID_CREDENTIALS');
});

await check('invalid body -> 400 VALIDATION_FAILED', async () => {
  const { status, json } = await call('POST', '/auth/login', { body: { email: 'not-an-email' } });
  assert.equal(status, 400);
  assert.equal(json.error.code, 'VALIDATION_FAILED');
});

await check('PATCH /branches without token -> 401 UNAUTHENTICATED', async () => {
  const { status, json } = await call('PATCH', '/branches/branch-riyadh', { body: { active: false } });
  assert.equal(status, 401);
  assert.equal(json.error.code, 'UNAUTHENTICATED');
});

const login = await call('POST', '/auth/login', {
  body: { email: process.env.SEED_ADMIN_EMAIL, password: process.env.SEED_ADMIN_PASSWORD },
});
const token = login.json?.accessToken;

await check('admin login -> token + ADMIN user, GET /auth/me works', async () => {
  assert.equal(login.status, 200);
  assert.ok(token);
  assert.equal(login.json.user.role, 'ADMIN');
  assert.equal(login.json.user.passwordHash, undefined);
  const me = await call('GET', '/auth/me', { token });
  assert.equal(me.status, 200);
  assert.equal(me.json.email, process.env.SEED_ADMIN_EMAIL);
});

await check('admin toggles branch active and back', async () => {
  const off = await call('PATCH', '/branches/branch-makkah', { token, body: { active: false } });
  assert.equal(off.status, 200);
  assert.equal(off.json.active, false);
  const on = await call('PATCH', '/branches/branch-makkah', { token, body: { active: true } });
  assert.equal(on.json.active, true);
});

await check('unknown branch -> 404 BRANCH_NOT_FOUND', async () => {
  const { status, json } = await call('PATCH', '/branches/nope', { token, body: { active: true } });
  assert.equal(status, 404);
  assert.equal(json.error.code, 'BRANCH_NOT_FOUND');
});

await check('unknown field rejected (whitelist) -> 400', async () => {
  const { status } = await call('PATCH', '/branches/branch-riyadh', { token, body: { staffCount: 99 } });
  assert.equal(status, 400);
});

await check('money with >2 decimals rejected; 2 decimals round-trips', async () => {
  const bad = await call('PATCH', '/cities/city-dammam', { token, body: { deliveryFee: 25.123 } });
  assert.equal(bad.status, 400);
  const ok = await call('PATCH', '/cities/city-dammam', { token, body: { deliveryFee: 25.5 } });
  assert.equal(ok.json.deliveryFee, 25.5);
  const back = await call('PATCH', '/cities/city-dammam', { token, body: { deliveryFee: 25 } });
  assert.equal(back.json.deliveryFee, 25);
});

console.log(`\n${results.length} checks passed`);
