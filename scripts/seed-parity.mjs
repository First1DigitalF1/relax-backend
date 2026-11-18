// Exact-value parity between the API and the seed source (frontend mock export).
// Run ONLY on a freshly seeded database (db:migrate + db:seed, before any admin edits):
//   npm run seed:parity
// Day-to-day regression checks use the contract check in scripts/smoke.mjs instead.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const base = `http://localhost:${process.env.PORT ?? 4000}/api/v1`;
const mockServices = JSON.parse(readFileSync(new URL('../prisma/seed-data/services.json', import.meta.url), 'utf8'));

const res = await fetch(`${base}/services`);
assert.equal(res.status, 200);
const services = await res.json();
const seeded = services.filter((s) => s.id.startsWith('srv-'));
assert.deepEqual(seeded.map((s) => s.id), mockServices.map((s) => s.id), 'seeded ids / order');

let failures = 0;
for (const [i, mock] of mockServices.entries()) {
  // Compare only the mock's keys (the API adds categoryId, categoryEn, *En fields, sortOrder).
  const actual = Object.fromEntries(Object.keys(seeded[i]).filter((k) => k in mock).map((k) => [k, seeded[i][k]]));
  try {
    assert.deepEqual(actual, mock);
    console.log(`  ok  ${mock.id} ${mock.slug}`);
  } catch (err) {
    failures += 1;
    console.log(`  FAIL ${mock.id}: ${err.message.split('\n')[0]}`);
  }
}
if (failures) {
  console.log(`\n${failures} service(s) differ from the seed (expected only on a fresh database).`);
  process.exit(1);
}
console.log(`\nAll ${mockServices.length} seeded services match the seed source exactly.`);
