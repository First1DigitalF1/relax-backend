/**
 * Unit checks for the service original-price rule (S6, same rule as packages D2): no database, no server.
 * ServicesService runs against an in-memory fake of the few Prisma calls it makes, so refused requests can be shown
 * to write nothing. DTO checks run the app's own ValidationPipe.
 *   npm run test:service-pricing
 */
import assert from 'node:assert/strict';
import { ArgumentMetadata } from '@nestjs/common';
import { Prisma } from '../src/generated/prisma/client.js';
import { appValidationPipe } from '../src/common/validation.js';
import { CreateServiceDto, UpdateServiceDto } from '../src/services/dto/service.dto.js';
import { ServicesService } from '../src/services/services.service.js';
import { isOriginalPriceValid } from '../src/packages/package-rules.js';

const D = (n: number) => new Prisma.Decimal(n);
const category = { id: 'cat-1', slug: 'cat', nameAr: 'تصنيف', nameEn: null, sortOrder: 1, active: true };

type Row = Record<string, unknown> & { price: Prisma.Decimal; originalPrice: Prisma.Decimal | null };
function fakePrisma(existing?: Partial<Row>) {
  const writes: string[] = [];
  const base: Row = {
    id: 'srv-x', slug: 'srv-x', categoryId: 'cat-1', nameAr: 'خدمة', nameEn: null,
    shortDescriptionAr: 'قصير', shortDescriptionEn: null, descriptionAr: 'وصف', descriptionEn: null,
    price: D(300), originalPrice: null, durationMinutes: 60, popular: false, active: false,
    rating: D(0), reviewsCount: 0, accentColor: '#CF3A69', sortOrder: 0,
    createdAt: new Date(), updatedAt: new Date(), ...existing,
  };
  const withRelations = (r: Row) => ({ ...r, category, addons: [], highlights: [] });
  const fromData = (data: Record<string, unknown>) => {
    const r: Row = { ...base };
    for (const [k, v] of Object.entries(data)) if (v !== undefined) (r as Record<string, unknown>)[k] = v;
    return r;
  };
  const prisma = {
    serviceCategory: { findUnique: async () => ({ active: true }) },
    service: {
      count: async () => 0,
      findUnique: async () => (existing ? base : null),
      create: async ({ data }: { data: Record<string, unknown> }) => (writes.push('create'), withRelations(fromData(data))),
      update: async ({ data }: { data: Record<string, unknown> }) => (writes.push('update'), withRelations(fromData(data))),
    },
  };
  return { service: new ServicesService(prisma as never), writes };
}

const createBody = (over: Record<string, unknown> = {}) => ({
  slug: 'new-service', categoryId: 'cat-1', nameAr: 'خدمة', shortDescriptionAr: 'قصير', descriptionAr: 'وصف',
  price: 300, durationMinutes: 60, accentColor: '#CF3A69', active: false, ...over,
});
async function rejects(p: Promise<unknown>, code: string) {
  await assert.rejects(p, (e: { getResponse?: () => { error?: { code?: string } } }) => {
    assert.equal(e.getResponse?.().error?.code, code);
    return true;
  });
}

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log(`  ok  ${name}`);
}

// ── shared rule ──
await check('the rule is the package rule (D2): null ok, strictly greater ok, equal/lower refused', () => {
  assert.equal(isOriginalPriceValid(300, null), true);
  assert.equal(isOriginalPriceValid(300, 350), true);
  assert.equal(isOriginalPriceValid(300, 300), false);
  assert.equal(isOriginalPriceValid(300, 250), false);
});

// ── create ──
await check('create: originalPrice omitted -> created, no strike-through price', async () => {
  const { service, writes } = fakePrisma();
  const dto = await service.create(createBody() as never);
  assert.deepEqual(writes, ['create']);
  assert.equal(dto.originalPrice, undefined);
});
await check('create: originalPrice null -> created', async () => {
  const { service, writes } = fakePrisma();
  await service.create(createBody({ originalPrice: null }) as never);
  assert.deepEqual(writes, ['create']);
});
await check('create: originalPrice greater than price -> created with it', async () => {
  const { service, writes } = fakePrisma();
  const dto = await service.create(createBody({ price: 300, originalPrice: 350.5 }) as never);
  assert.deepEqual(writes, ['create']);
  assert.equal(dto.originalPrice, 350.5);
});
await check('create: originalPrice equal to price -> 400 SERVICE_ORIGINAL_PRICE_INVALID, nothing written', async () => {
  const { service, writes } = fakePrisma();
  await rejects(service.create(createBody({ price: 300, originalPrice: 300 }) as never), 'SERVICE_ORIGINAL_PRICE_INVALID');
  assert.deepEqual(writes, []);
});
await check('create: originalPrice lower than price -> 400 SERVICE_ORIGINAL_PRICE_INVALID, nothing written', async () => {
  const { service, writes } = fakePrisma();
  await rejects(service.create(createBody({ price: 300, originalPrice: 299.99 }) as never), 'SERVICE_ORIGINAL_PRICE_INVALID');
  assert.deepEqual(writes, []);
});

// ── update (resulting values) ──
await check('update: only a new price below the existing originalPrice -> ok', async () => {
  const { service, writes } = fakePrisma({ price: D(300), originalPrice: D(400) });
  await service.update('srv-x', { price: 350 } as never);
  assert.deepEqual(writes, ['update']);
});
await check('update: only a new price equal/above the existing originalPrice -> refused, nothing written', async () => {
  for (const price of [400, 450]) {
    const { service, writes } = fakePrisma({ price: D(300), originalPrice: D(400) });
    await rejects(service.update('srv-x', { price } as never), 'SERVICE_ORIGINAL_PRICE_INVALID');
    assert.deepEqual(writes, []);
  }
});
await check('update: only a new originalPrice not above the existing price -> refused', async () => {
  for (const originalPrice of [300, 200]) {
    const { service, writes } = fakePrisma({ price: D(300), originalPrice: null });
    await rejects(service.update('srv-x', { originalPrice } as never), 'SERVICE_ORIGINAL_PRICE_INVALID');
    assert.deepEqual(writes, []);
  }
});
await check('update: originalPrice null removes it (always allowed)', async () => {
  const { service, writes } = fakePrisma({ price: D(300), originalPrice: D(400) });
  const dto = await service.update('srv-x', { originalPrice: null } as never);
  assert.deepEqual(writes, ['update']);
  assert.equal(dto.originalPrice, undefined);
});
await check('update: no price fields -> rule not evaluated (other edits keep working)', async () => {
  const { service, writes } = fakePrisma({ price: D(300), originalPrice: D(300) }); // legacy bad row
  await service.update('srv-x', { nameAr: 'اسم جديد' } as never);
  assert.deepEqual(writes, ['update']);
});

// ── DTO: invalid numeric values (app ValidationPipe) ──
const body = (metatype: unknown): ArgumentMetadata => ({ type: 'body', metatype: metatype as never });
const pipeRejects = async (value: unknown, metatype: unknown) => {
  await assert.rejects(appValidationPipe.transform(value, body(metatype)) as Promise<unknown>);
};
await check('DTO: non-numeric, negative, >2 decimals and too-large originalPrice -> VALIDATION_FAILED', async () => {
  for (const originalPrice of ['350', -1, 350.555, 100001]) {
    await pipeRejects(createBody({ originalPrice }), CreateServiceDto);
    await pipeRejects({ originalPrice }, UpdateServiceDto);
  }
  await pipeRejects(createBody({ price: 'abc' }), CreateServiceDto);
});
await check('DTO: valid numbers and null pass validation', async () => {
  await appValidationPipe.transform(createBody({ originalPrice: 350 }), body(CreateServiceDto));
  await appValidationPipe.transform(createBody({ originalPrice: null }), body(CreateServiceDto));
  await appValidationPipe.transform({ originalPrice: null }, body(UpdateServiceDto));
});

console.log(`\n${passed} checks passed`);
