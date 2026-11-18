// End-to-end smoke test for slice W0 against a running API.
// Usage: npm run test:smoke   (needs the DB and API running, and SEED_ADMIN_* in .env)
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';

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
  assert.ok(riyadh.neighborhoodItems.some((n) => n.nameAr === 'النرجس' && 'nameEn' in n && n.id));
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

await check('validation details are field + constraint codes (no English text)', async () => {
  const { status, json } = await call('POST', '/branches', {
    token,
    body: { cityId: 'city-riyadh', nameAr: '   ', phone: '0501234567', addressAr: 'x' },
  });
  assert.equal(status, 400);
  assert.equal(json.error.code, 'VALIDATION_FAILED');
  const byField = Object.fromEntries(json.error.details.fields.map((f) => [f.field, f.errors]));
  assert.deepEqual(byField.nameAr, ['minLength']);
  assert.deepEqual(byField.phone, ['matches']);
  const nested = await call('PATCH', '/cities/city-riyadh', { token, body: { neighborhoods: [{ nameAr: '' }] } });
  assert.equal(nested.status, 400);
  assert.equal(nested.json.error.details.fields[0].field, 'neighborhoods.0.nameAr');
});

await check('PATCH with null clears optional branch text, then restores', async () => {
  const before = (await call('GET', '/branches/branch-makkah')).json;
  const cleared = await call('PATCH', '/branches/branch-makkah', {
    token,
    body: { workingHoursSummaryAr: null, workingHoursSummaryEn: null, nameEn: null },
  });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.json.workingHoursSummary, '');
  assert.equal(cleared.json.workingHoursSummaryEn, null);
  assert.equal(cleared.json.nameEn, null);
  const restored = await call('PATCH', '/branches/branch-makkah', {
    token,
    body: {
      workingHoursSummaryAr: before.workingHoursSummary || null,
      workingHoursSummaryEn: before.workingHoursSummaryEn,
      nameEn: before.nameEn,
    },
  });
  assert.equal(restored.status, 200);
  assert.equal(restored.json.workingHoursSummary, before.workingHoursSummary);
  assert.equal(restored.json.nameEn, before.nameEn);
});

await check('PATCH with null on a required field -> 400 (not 500)', async () => {
  const branch = await call('PATCH', '/branches/branch-makkah', { token, body: { phone: null, active: null } });
  assert.equal(branch.status, 400);
  assert.deepEqual(branch.json.error.details.fields.map((f) => f.field).sort(), ['active', 'phone']);
  const city = await call('PATCH', '/cities/city-makkah', { token, body: { nameAr: null } });
  assert.equal(city.status, 400);
  assert.equal(city.json.error.code, 'VALIDATION_FAILED');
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

// ───────────── W1: services ─────────────
const mockServices = JSON.parse(readFileSync(new URL('../prisma/seed-data/services.json', import.meta.url), 'utf8'));

/**
 * CONTRACT check: shape and types, not exact values, so admins can edit seeded services without breaking smoke.
 * Exact seed values are checked by `npm run seed:parity` (fresh databases only).
 */
const hasArabic = (v) => typeof v === 'string' && /[؀-ۿ]/.test(v) && v.trim().length > 0;
const typeOf = (v) => (Array.isArray(v) ? 'array' : typeof v);

await check('public GET /services honours the SpaService contract (ids, fields, types, Arabic, add-ons)', async () => {
  const { status, json } = await call('GET', '/services');
  assert.equal(status, 200);
  assert.ok(json.every((s) => s.active === true), 'anonymous list must only contain active services');
  const byId = new Map(json.map((s) => [s.id, s]));
  // Seeded ids that are still active keep seed order.
  const seededIds = json.filter((s) => s.id.startsWith('srv-')).map((s) => s.id);
  assert.deepEqual(seededIds, mockServices.map((m) => m.id).filter((id) => byId.has(id)));
  for (const mock of mockServices) {
    const s = byId.get(mock.id);
    if (!s) continue; // deactivated by an admin
    for (const [key, value] of Object.entries(mock)) {
      if (key === 'originalPrice') continue; // optional: present only when set
      assert.ok(key in s, `${mock.id}.${key} missing`);
      assert.equal(typeOf(s[key]), typeOf(value), `${mock.id}.${key} type`);
    }
    if ('originalPrice' in s) assert.equal(typeof s.originalPrice, 'number');
    for (const key of ['nameAr', 'category', 'shortDescription', 'description']) assert.ok(hasArabic(s[key]), `${mock.id}.${key} Arabic`);
    assert.ok(s.benefits.every(hasArabic) && s.includes.every(hasArabic), `${mock.id} highlights Arabic`);
    assert.equal(typeof s.categoryId, 'string');
    // Add-ons: same ids as the seed (read-only this slice) and the mock add-on shape.
    assert.deepEqual(s.addons.map((a) => a.id), mock.addons.map((a) => a.id), `${mock.id} add-on ids`);
    for (const a of s.addons) {
      assert.deepEqual(Object.keys(a).sort(), ['descriptionAr', 'durationMinutes', 'id', 'nameAr', 'price']);
      assert.ok(hasArabic(a.nameAr) && hasArabic(a.descriptionAr));
      assert.ok(typeof a.price === 'number' && Number.isInteger(a.durationMinutes));
    }
  }
});

const SMOKE_SLUG = 'zz-smoke-service';
let smokeServiceId;

await check('admin create service (inactive, fixed slug) -> 201, or 409 SERVICE_SLUG_TAKEN if it exists', async () => {
  const body = {
    slug: SMOKE_SLUG, categoryId: 'cat-aromatherapy', nameAr: '  خدمة اختبار  ', shortDescriptionAr: 'وصف قصير',
    descriptionAr: 'وصف كامل', price: 100.5, durationMinutes: 30, active: false,
  };
  const { status, json } = await call('POST', '/services', { token, body });
  if (status === 201) {
    assert.equal(json.nameAr, 'خدمة اختبار');
    assert.equal(json.category, 'العلاج العطري');
    assert.equal(json.price, 100.5);
    assert.equal('originalPrice' in json, false);
    assert.deepEqual(json.addons, []);
    console.log('      (created fresh)');
  } else {
    assert.equal(status, 409);
    assert.equal(json.error.code, 'SERVICE_SLUG_TAKEN');
    console.log('      (already existed from a previous run)');
  }
  const adminList = await call('GET', '/services', { token });
  smokeServiceId = adminList.json.find((s) => s.slug === SMOKE_SLUG)?.id;
  assert.ok(smokeServiceId, 'admin list includes inactive services');
  const publicList = await call('GET', '/services');
  assert.equal(publicList.json.some((s) => s.slug === SMOKE_SLUG), false, 'inactive service hidden from public list');
  const publicGet = await call('GET', `/services/${smokeServiceId}`);
  assert.equal(publicGet.status, 404);
});

await check('admin PATCH service price round-trip (2 decimals) and originalPrice null', async () => {
  const a = await call('PATCH', `/services/${smokeServiceId}`, { token, body: { price: 199.99, originalPrice: 250 } });
  assert.equal(a.status, 200);
  assert.equal(a.json.price, 199.99);
  assert.equal(a.json.originalPrice, 250);
  const b = await call('PATCH', `/services/${smokeServiceId}`, { token, body: { price: 100.5, originalPrice: null } });
  assert.equal(b.json.price, 100.5);
  assert.equal('originalPrice' in b.json, false);
});

await check('services: unknown field 400, >2 decimals 400, unknown id 404, unknown category 400, duplicate slug 409', async () => {
  const unknownField = await call('PATCH', `/services/${smokeServiceId}`, { token, body: { rating: 5 } });
  assert.equal(unknownField.status, 400);
  assert.deepEqual(unknownField.json.error.details.fields, [{ field: 'rating', errors: ['whitelistValidation'] }]);
  const decimals = await call('PATCH', `/services/${smokeServiceId}`, { token, body: { price: 10.123 } });
  assert.equal(decimals.status, 400);
  assert.equal(decimals.json.error.details.fields[0].field, 'price');
  const missing = await call('PATCH', '/services/nope', { token, body: { price: 1 } });
  assert.equal(missing.status, 404);
  assert.equal(missing.json.error.code, 'SERVICE_NOT_FOUND');
  const badCategory = await call('PATCH', `/services/${smokeServiceId}`, { token, body: { categoryId: 'cat-nope' } });
  assert.equal(badCategory.status, 400);
  assert.equal(badCategory.json.error.code, 'CATEGORY_NOT_FOUND');
  const dupSlug = await call('PATCH', `/services/${smokeServiceId}`, { token, body: { slug: 'moroccan-royal-bath' } });
  assert.equal(dupSlug.status, 409);
  assert.equal(dupSlug.json.error.code, 'SERVICE_SLUG_TAKEN');
});

// ───────────── W1 S3A: service highlights (benefits / includes) ─────────────
// All writes go to the inactive test service, never to seeded services.
const hl = (path = '') => `/services/${smokeServiceId}/highlights${path}`;
const stamp = Date.now();
let benefitId;
let includeId;

await check('admin creates a BENEFIT (trimmed, empty textEn -> null) and an INCLUDE (with textEn)', async () => {
  const b = await call('POST', hl(), { token, body: { kind: 'BENEFIT', textAr: `  فائدة اختبار ${stamp}  `, textEn: '' } });
  assert.equal(b.status, 201);
  assert.equal(b.json.kind, 'BENEFIT');
  assert.equal(b.json.textAr, `فائدة اختبار ${stamp}`);
  assert.equal(b.json.textEn, null);
  assert.equal(b.json.active, true);
  benefitId = b.json.id;
  const i = await call('POST', hl(), { token, body: { kind: 'INCLUDE', textAr: `محتوى اختبار ${stamp}`, textEn: `Test kit item ${stamp}` } });
  assert.equal(i.status, 201);
  assert.equal(i.json.kind, 'INCLUDE');
  assert.equal(i.json.textEn, `Test kit item ${stamp}`);
  includeId = i.json.id;
});

await check('admin updates both kinds; kind is immutable (400)', async () => {
  const b = await call('PATCH', hl(`/${benefitId}`), { token, body: { textAr: `فائدة معدلة ${stamp}`, textEn: `Edited benefit ${stamp}` } });
  assert.equal(b.status, 200);
  assert.equal(b.json.textAr, `فائدة معدلة ${stamp}`);
  assert.equal(b.json.textEn, `Edited benefit ${stamp}`);
  const i = await call('PATCH', hl(`/${includeId}`), { token, body: { textEn: null, sortOrder: 7 } });
  assert.equal(i.status, 200);
  assert.equal(i.json.textEn, null);
  assert.equal(i.json.sortOrder, 7);
  const kind = await call('PATCH', hl(`/${benefitId}`), { token, body: { kind: 'INCLUDE' } });
  assert.equal(kind.status, 400);
});

await check('reorder: full id list sets 1..n; partial list -> 400 HIGHLIGHT_ORDER_MISMATCH', async () => {
  const svc = await call('GET', `/services/${smokeServiceId}`, { token });
  const ids = svc.json.highlights.filter((h) => h.kind === 'BENEFIT').map((h) => h.id).reverse();
  const ok = await call('PUT', hl('/order'), { token, body: { kind: 'BENEFIT', ids } });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.json.map((h) => [h.id, h.sortOrder]), ids.map((id, n) => [id, n + 1]));
  const bad = await call('PUT', hl('/order'), { token, body: { kind: 'BENEFIT', ids: [ids[0]].concat(ids.length > 1 ? [] : ['nope']) } });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error.code, 'HIGHLIGHT_ORDER_MISMATCH');
});

await check('highlight validation: invalid kind, missing/blank Arabic text -> 400 with field codes', async () => {
  const kind = await call('POST', hl(), { token, body: { kind: 'FEATURE', textAr: 'نص' } });
  assert.equal(kind.status, 400);
  assert.deepEqual(kind.json.error.details.fields, [{ field: 'kind', errors: ['isIn'] }]);
  const missing = await call('POST', hl(), { token, body: { kind: 'BENEFIT' } });
  assert.equal(missing.status, 400);
  assert.equal(missing.json.error.details.fields[0].field, 'textAr');
  const blank = await call('POST', hl(), { token, body: { kind: 'BENEFIT', textAr: '   ' } });
  assert.equal(blank.status, 400);
  assert.deepEqual(blank.json.error.details.fields, [{ field: 'textAr', errors: ['minLength'] }]);
});

await check('unknown service -> 404 SERVICE_NOT_FOUND; unknown or foreign highlight -> 404 HIGHLIGHT_NOT_FOUND', async () => {
  const svc = await call('POST', '/services/nope/highlights', { token, body: { kind: 'BENEFIT', textAr: 'نص' } });
  assert.equal(svc.status, 404);
  assert.equal(svc.json.error.code, 'SERVICE_NOT_FOUND');
  const missing = await call('PATCH', hl('/nope'), { token, body: { active: false } });
  assert.equal(missing.status, 404);
  assert.equal(missing.json.error.code, 'HIGHLIGHT_NOT_FOUND');
  const foreign = await call('PATCH', hl('/srv-1-benefit-1'), { token, body: { active: false } });
  assert.equal(foreign.status, 404, 'a seeded highlight of another service must not be reachable here');
});

await check('deactivated highlight is hidden from public details, still visible to admin; no DELETE route', async () => {
  const off = await call('PATCH', hl(`/${benefitId}`), { token, body: { active: false } });
  assert.equal(off.status, 200);
  assert.equal(off.json.active, false);
  const del = await call('DELETE', hl(`/${benefitId}`), { token });
  assert.equal(del.status, 404, 'hard delete is not exposed');
  // Briefly make the test service public to check what anonymous callers see; always switch it back.
  await call('PATCH', `/services/${smokeServiceId}`, { token, body: { active: true } });
  try {
    const pub = await call('GET', `/services/${smokeServiceId}`);
    assert.equal(pub.status, 200);
    assert.equal(pub.json.benefits.includes(`فائدة معدلة ${stamp}`), false);
    assert.ok(pub.json.includes.includes(`محتوى اختبار ${stamp}`));
    assert.ok(pub.json.highlights.every((h) => h.active === true));
    assert.equal(pub.json.highlights.some((h) => h.id === benefitId), false);
    assert.ok(pub.json.benefits.every((t) => typeof t === 'string') && pub.json.includes.every((t) => typeof t === 'string'));
  } finally {
    await call('PATCH', `/services/${smokeServiceId}`, { token, body: { active: false } });
  }
  const admin = await call('GET', `/services/${smokeServiceId}`, { token });
  assert.equal(admin.json.active, false);
  assert.ok(admin.json.highlights.some((h) => h.id === benefitId && h.active === false));
});

await check('public highlights[] is additive: textAr/textEn per item, benefits/includes unchanged', async () => {
  const { json } = await call('GET', '/services/srv-1');
  assert.deepEqual(json.benefits, json.highlights.filter((h) => h.kind === 'BENEFIT').map((h) => h.textAr));
  assert.deepEqual(json.includes, json.highlights.filter((h) => h.kind === 'INCLUDE').map((h) => h.textAr));
  for (const h of json.highlights) {
    assert.deepEqual(Object.keys(h).sort(), ['active', 'id', 'kind', 'serviceId', 'sortOrder', 'textAr', 'textEn']);
  }
});

// ───────────── W1 S3B: service add-ons ─────────────
// All writes go to the inactive test service, never to seeded services/add-ons.
const ad = (path = '') => `/services/${smokeServiceId}/addons${path}`;
let addonA;
let addonB;

await check('admin creates add-ons (201, trimmed, money 2dp, empty nameEn -> null, default order at the end)', async () => {
  const before = await call('GET', ad(), { token });
  assert.equal(before.status, 200);
  const a = await call('POST', ad(), {
    token,
    body: { nameAr: `  إضافة اختبار ${stamp}  `, nameEn: '', descriptionAr: 'وصف الإضافة', price: 45.5, durationMinutes: 15 },
  });
  assert.equal(a.status, 201);
  assert.equal(a.json.nameAr, `إضافة اختبار ${stamp}`);
  assert.equal(a.json.nameEn, null);
  assert.equal(a.json.price, 45.5);
  assert.equal(a.json.active, true);
  assert.equal(a.json.serviceId, smokeServiceId);
  assert.deepEqual(Object.keys(a.json).sort(), [
    'active', 'descriptionAr', 'descriptionEn', 'durationMinutes', 'id', 'nameAr', 'nameEn', 'price', 'serviceId', 'sortOrder',
  ]);
  addonA = a.json.id;
  const b = await call('POST', ad(), {
    token,
    body: { nameAr: `إضافة ثانية ${stamp}`, nameEn: `Second add-on ${stamp}`, descriptionAr: 'وصف', descriptionEn: 'Desc', price: 20, durationMinutes: 0 },
  });
  assert.equal(b.status, 201);
  assert.ok(b.json.sortOrder > a.json.sortOrder);
  addonB = b.json.id;
});

await check('admin updates names, descriptions, price, duration, sortOrder', async () => {
  const u = await call('PATCH', ad(`/${addonA}`), {
    token,
    body: { nameAr: `إضافة معدلة ${stamp}`, nameEn: `Edited add-on ${stamp}`, descriptionAr: 'وصف معدل', descriptionEn: 'Edited', price: 99.99, durationMinutes: 30, sortOrder: 50 },
  });
  assert.equal(u.status, 200);
  assert.equal(u.json.nameAr, `إضافة معدلة ${stamp}`);
  assert.equal(u.json.nameEn, `Edited add-on ${stamp}`);
  assert.equal(u.json.descriptionEn, 'Edited');
  assert.equal(u.json.price, 99.99);
  assert.equal(u.json.durationMinutes, 30);
  assert.equal(u.json.sortOrder, 50);
  const clear = await call('PATCH', ad(`/${addonA}`), { token, body: { nameEn: null, descriptionEn: '' } });
  assert.equal(clear.json.nameEn, null);
  assert.equal(clear.json.descriptionEn, null);
});

await check('add-on reorder: full list sets 1..n; partial list -> 400 ADDON_ORDER_MISMATCH', async () => {
  const list = await call('GET', ad(), { token });
  const ids = list.json.map((x) => x.id).reverse();
  const ok = await call('PUT', ad('/order'), { token, body: { ids } });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.json.map((x) => [x.id, x.sortOrder]), ids.map((id, n) => [id, n + 1]));
  const after = await call('GET', ad(), { token });
  assert.deepEqual(after.json.map((x) => x.id), ids, 'admin list follows the new order');
  const bad = await call('PUT', ad('/order'), { token, body: { ids: [ids[0]] } });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error.code, 'ADDON_ORDER_MISMATCH');
});

await check('add-on validation: >2 decimals, negative price, missing/blank Arabic, unknown field -> 400 with field codes', async () => {
  const dec = await call('PATCH', ad(`/${addonA}`), { token, body: { price: 1.234 } });
  assert.equal(dec.status, 400);
  // class-validator reports IsNumber({ maxDecimalPlaces }) failures under the `isNumber` constraint.
  assert.deepEqual(dec.json.error.details.fields, [{ field: 'price', errors: ['isNumber'] }]);
  const neg = await call('PATCH', ad(`/${addonA}`), { token, body: { price: -1 } });
  assert.deepEqual(neg.json.error.details.fields, [{ field: 'price', errors: ['min'] }]);
  const missing = await call('POST', ad(), { token, body: { descriptionAr: 'وصف', price: 1, durationMinutes: 5 } });
  assert.equal(missing.status, 400);
  assert.ok(missing.json.error.details.fields.some((f) => f.field === 'nameAr'));
  const blank = await call('POST', ad(), { token, body: { nameAr: 'اسم', descriptionAr: '   ', price: 1, durationMinutes: 5 } });
  assert.deepEqual(blank.json.error.details.fields, [{ field: 'descriptionAr', errors: ['minLength'] }]);
  const unknown = await call('PATCH', ad(`/${addonA}`), { token, body: { serviceId: 'srv-1' } });
  assert.equal(unknown.status, 400, 'serviceId cannot be moved via PATCH');
  const nullRequired = await call('PATCH', ad(`/${addonA}`), { token, body: { price: null } });
  assert.equal(nullRequired.status, 400);
});

await check('add-ons: unknown service 404, unknown add-on 404, another service\'s add-on 404 (ownership)', async () => {
  const svc = await call('GET', '/services/nope/addons', { token });
  assert.equal(svc.status, 404);
  assert.equal(svc.json.error.code, 'SERVICE_NOT_FOUND');
  const missing = await call('PATCH', ad('/nope'), { token, body: { active: false } });
  assert.equal(missing.status, 404);
  assert.equal(missing.json.error.code, 'ADDON_NOT_FOUND');
  const foreign = await call('PATCH', ad('/add-1'), { token, body: { active: false } });
  assert.equal(foreign.status, 404, 'seeded add-on of srv-1 is not reachable through another service');
  assert.equal(foreign.json.error.code, 'ADDON_NOT_FOUND');
  const seeded = await call('GET', '/services/srv-1/addons', { token });
  assert.deepEqual(seeded.json.slice(0, 2).map((x) => x.id), ['add-1', 'add-2']);
});

await check('add-on deactivate/activate: admin sees inactive; public sees active only in the mock shape; no DELETE', async () => {
  const off = await call('PATCH', ad(`/${addonB}`), { token, body: { active: false } });
  assert.equal(off.status, 200);
  assert.equal(off.json.active, false);
  const admin = await call('GET', ad(), { token });
  assert.ok(admin.json.some((x) => x.id === addonB && x.active === false));
  const del = await call('DELETE', ad(`/${addonB}`), { token });
  assert.equal(del.status, 404, 'hard delete is not exposed');
  const anon = await call('GET', ad());
  assert.equal(anon.status, 401, 'admin read path requires a token');
  const staff = await call('GET', ad(), { token: signTestJwt({ sub: 'smoke-staff', role: 'STAFF' }) });
  assert.equal(staff.status, 403);
  await call('PATCH', `/services/${smokeServiceId}`, { token, body: { active: true } });
  try {
    const pub = await call('GET', `/services/${smokeServiceId}`);
    assert.equal(pub.status, 200);
    assert.equal(pub.json.addons.some((x) => x.id === addonB), false, 'inactive add-on hidden from public');
    const visibleA = pub.json.addons.find((x) => x.id === addonA);
    assert.deepEqual(visibleA, { id: addonA, nameAr: `إضافة معدلة ${stamp}`, price: 99.99, durationMinutes: 30, descriptionAr: 'وصف معدل' });
  } finally {
    await call('PATCH', `/services/${smokeServiceId}`, { token, body: { active: false } });
  }
  const on = await call('PATCH', ad(`/${addonB}`), { token, body: { active: true } });
  assert.equal(on.json.active, true);
  const offAgain = await call('PATCH', ad(`/${addonB}`), { token, body: { active: false } });
  assert.equal(offAgain.json.active, false);
});

await check('GET /service-categories: public sees active only, admin token sees all; Arabic names', async () => {
  const pub = await call('GET', '/service-categories');
  const admin = await call('GET', '/service-categories', { token });
  assert.equal(pub.status, 200);
  assert.equal(admin.status, 200);
  assert.ok(pub.json.every((c) => c.active === true));
  assert.ok(admin.json.length >= pub.json.length);
  for (const c of admin.json) {
    assert.deepEqual(Object.keys(c).sort(), ['active', 'id', 'nameAr', 'nameEn', 'slug', 'sortOrder']);
    assert.ok(hasArabic(c.nameAr));
  }
  assert.ok(pub.json.some((c) => c.id === 'cat-royal-bath' && c.nameAr === 'الحمام الملكي'));
});

/** HS256 JWT signed with the API secret, to exercise role checks without a STAFF account. */
function signTestJwt(payload) {
  const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ ...payload, iat: now, exp: now + 300 })}`;
  const sig = createHmac('sha256', process.env.JWT_SECRET).update(unsigned).digest('base64url');
  return `${unsigned}.${sig}`;
}

await check('STAFF token on admin route -> 403 FORBIDDEN', async () => {
  const staffToken = signTestJwt({ sub: 'smoke-staff', role: 'STAFF' });
  const { status, json } = await call('PATCH', '/branches/branch-riyadh', { token: staffToken, body: { active: true } });
  assert.equal(status, 403);
  assert.deepEqual(json, { error: { code: 'FORBIDDEN' } });
});

await check('tampered token -> 401 UNAUTHENTICATED', async () => {
  const { status, json } = await call('GET', '/auth/me', { token: `${token.slice(0, -4)}AAAA` });
  assert.equal(status, 401);
  assert.deepEqual(json, { error: { code: 'UNAUTHENTICATED' } });
});

await check('6th login attempt within a minute (same IP + email) -> 429 RATE_LIMITED', async () => {
  const email = `ratelimit-${Date.now()}@relax.sa`;
  const statuses = [];
  for (let i = 0; i < 6; i += 1) {
    const { status, json } = await call('POST', '/auth/login', { body: { email, password: 'x' } });
    statuses.push(status);
    if (i === 5) assert.equal(json.error.code, 'RATE_LIMITED');
  }
  assert.deepEqual(statuses, [401, 401, 401, 401, 401, 429]);
});

console.log(`\n${results.length} checks passed`);
