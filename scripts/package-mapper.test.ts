/**
 * Unit checks for the package read mapping and visibility rules (no database, no server).
 * Covers cases the HTTP smoke test cannot create yet without package write endpoints (S5B):
 * inactive packages, active services in inactive categories, missing originalPrice.
 *   npm run test:packages
 */
import assert from 'node:assert/strict';
import { Prisma } from '../src/generated/prisma/client.js';
import {
  isPackagePublic,
  packageSavings,
  toPackageAdminDto,
  toPackageDto,
  type PackageRow,
} from '../src/packages/package-mapper.js';
import {
  isOriginalPriceValid,
  isPackageSlugConflict,
  needsAvailabilityCheck,
  unavailableServiceIds,
} from '../src/packages/package-rules.js';

const D = (n: number) => new Prisma.Decimal(n);
const svc = (id: string, over: Partial<PackageRow['items'][number]['service']> = {}) => ({
  id,
  nameAr: `خدمة ${id}`,
  nameEn: null,
  price: D(100),
  durationMinutes: 60,
  active: true,
  category: { active: true },
  ...over,
});
const pkg = (over: Partial<PackageRow> = {}): PackageRow => ({
  id: 'pkg-x',
  slug: 'pkg-x',
  nameAr: 'باقة',
  nameEn: null,
  descriptionAr: 'وصف',
  descriptionEn: null,
  badgeAr: 'شارة',
  badgeEn: null,
  price: D(499),
  originalPrice: D(578),
  durationMinutes: 120,
  featured: true,
  active: true,
  sortOrder: 1,
  // deliberately out of order: the mapper must sort by item sortOrder
  items: [
    { sortOrder: 2, service: svc('srv-b', { price: D(189), durationMinutes: 45 }) },
    { sortOrder: 1, service: svc('srv-a', { price: D(249.5), durationMinutes: 60 }) },
  ],
  ...over,
});

let passed = 0;
const t = (name: string, fn: () => void) => {
  fn();
  passed += 1;
  console.log(`  ok  ${name}`);
};

t('visible: active package with all services available', () => assert.equal(isPackagePublic(pkg()), true));
t('hidden: inactive package', () => assert.equal(isPackagePublic(pkg({ active: false })), false));
t('hidden: contains an inactive service', () => {
  const p = pkg();
  p.items[0]!.service.active = false;
  assert.equal(isPackagePublic(p), false);
});
t('hidden: contains an active service whose category is inactive', () => {
  const p = pkg();
  p.items[1]!.service.category = { active: false };
  assert.equal(isPackagePublic(p), false);
});

t('savings = originalPrice - price; 0 without originalPrice; never negative', () => {
  assert.equal(packageSavings(D(499), D(578)), 79);
  assert.equal(packageSavings(D(499.5), D(578.25)), 78.75);
  assert.equal(packageSavings(D(499), null), 0);
  assert.equal(packageSavings(D(600), D(500)), 0);
});

t('public shape: mock contract fields, ordered ids/names, badgeText, description', () => {
  const dto = toPackageDto(pkg());
  for (const key of ['id', 'slug', 'nameAr', 'nameEn', 'price', 'originalPrice', 'savings', 'durationMinutes', 'serviceIds',
    'serviceNames', 'description', 'badgeText', 'active', 'featured']) {
    assert.ok(key in dto, `missing ${key}`);
  }
  assert.deepEqual(dto.serviceIds, ['srv-a', 'srv-b']);
  assert.deepEqual(dto.serviceNames, ['خدمة srv-a', 'خدمة srv-b']);
  assert.equal(dto.description, 'وصف');
  assert.equal(dto.badgeText, 'شارة');
  assert.equal(dto.price, 499);
  assert.equal(dto.originalPrice, 578);
  assert.equal('services' in dto, false, 'admin fields are not public');
});

t('optional originalPrice: key omitted, savings 0; missing badge -> empty badgeText', () => {
  const dto = toPackageDto(pkg({ originalPrice: null, badgeAr: null }));
  assert.equal('originalPrice' in dto, false);
  assert.equal(dto.savings, 0);
  assert.equal(dto.badgeText, '');
});

t('admin shape: services with availability, informational totals, hasUnavailableServices', () => {
  const p = pkg();
  p.items[0]!.service.category = { active: false }; // srv-b (sortOrder 2)
  const dto = toPackageAdminDto(p);
  assert.deepEqual(dto.services.map((s) => [s.id, s.available, s.categoryActive]), [['srv-a', true, true], ['srv-b', false, false]]);
  assert.equal(dto.servicesTotalPrice, 438.5);
  assert.equal(dto.servicesTotalDuration, 105);
  assert.equal(dto.hasUnavailableServices, true);
  assert.equal(dto.durationMinutes, 120, 'duration stays the admin value (D4)');
});

// ───────────── W1 S5B: write rules (package-rules.ts) ─────────────
t('D2: originalPrice must be strictly greater than price; null is allowed', () => {
  assert.equal(isOriginalPriceValid(499, 578), true);
  assert.equal(isOriginalPriceValid(499, null), true);
  assert.equal(isOriginalPriceValid(499, 499), false);
  assert.equal(isOriginalPriceValid(499, 450), false);
  assert.equal(isOriginalPriceValid(0, 0.01), true);
});

t('unavailableServiceIds: inactive service or inactive category, in input order', () => {
  assert.deepEqual(
    unavailableServiceIds([
      { id: 'a', active: true, categoryActive: true },
      { id: 'b', active: false, categoryActive: true },
      { id: 'c', active: true, categoryActive: false },
    ]),
    ['b', 'c'],
  );
  assert.deepEqual(unavailableServiceIds([{ id: 'a', active: true, categoryActive: true }]), []);
});

t('Q1/Q3: availability is checked only when activating, or changing services while ending up active', () => {
  const check = (wasActive: boolean, willBeActive: boolean, servicesChanged: boolean) =>
    needsAvailabilityCheck({ wasActive, willBeActive, servicesChanged });
  assert.equal(check(false, true, false), true, 'activation');
  assert.equal(check(false, true, true), true, 'create active / activate with new services');
  assert.equal(check(true, true, true), true, 'services changed on an active package');
  assert.equal(check(true, true, false), false, 'edit other fields of an active (possibly hidden) package: allowed (Q1)');
  assert.equal(check(false, false, true), false, 'inactive draft may contain unavailable services (Q3)');
  assert.equal(check(true, false, false), false, 'deactivation never blocked');
});

t('R2: isPackageSlugConflict matches only a P2002 on the package slug (real adapter-pg shape + classic shape)', () => {
  // Shape captured from a real duplicate-slug INSERT through @prisma/adapter-pg (the INSERT was rejected; no row written).
  const realAdapterError = {
    code: 'P2002',
    meta: {
      driverAdapterError: {
        name: 'DriverAdapterError',
        cause: {
          originalCode: '23505',
          kind: 'UniqueConstraintViolation',
          constraint: { index: 'service_packages_slug_key' },
          table: 'service_packages',
        },
      },
      modelName: 'ServicePackage',
    },
  };
  assert.equal(isPackageSlugConflict(realAdapterError), true);
  assert.equal(isPackageSlugConflict({ code: 'P2002', meta: { modelName: 'ServicePackage', target: ['slug'] } }), true);
  // Not matched: other models, other unique indexes on the same table, other error codes, non-errors.
  assert.equal(isPackageSlugConflict({ code: 'P2002', meta: { modelName: 'Service', target: ['slug'] } }), false);
  assert.equal(
    isPackageSlugConflict({
      code: 'P2002',
      meta: { modelName: 'ServicePackageItem', driverAdapterError: { cause: { table: 'service_package_items',
        constraint: { index: 'service_package_items_package_id_service_id_key' } } } },
    }),
    false,
  );
  assert.equal(isPackageSlugConflict({ code: 'P2002', meta: { modelName: 'ServicePackage', target: ['other'] } }), false);
  assert.equal(isPackageSlugConflict({ code: 'P2025', meta: { modelName: 'ServicePackage', target: ['slug'] } }), false);
  assert.equal(isPackageSlugConflict(null), false);
  assert.equal(isPackageSlugConflict(new Error('x')), false);
});

console.log(`\n${passed} checks passed`);
