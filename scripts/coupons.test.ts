/**
 * F1: admin coupons (GET / POST / PATCH /coupons). ADMIN-only, no DELETE, validation of code / kind / value / dates /
 * amounts / limits, uppercase unique codes, PATCH merge semantics (code fixed, null clears), row lock on update,
 * audit on every write, and no redemption writes. No database: an in-memory stub records the Prisma calls.
 *   npm run test:coupons  (or npx tsx scripts/coupons.test.ts)
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { Reflector } from '@nestjs/core';
import { RequestMethod } from '@nestjs/common';
import { AuditService } from '../src/audit/audit.service.js';
import { IS_PUBLIC_KEY, ROLES_KEY, type AuthUser } from '../src/auth/auth.decorators.js';
import { appValidationPipe } from '../src/common/validation.js';
import { CouponsController } from '../src/coupons/coupons.controller.js';
import { CouponsService } from '../src/coupons/coupons.service.js';
import { CouponListQueryDto, CreateCouponDto, UpdateCouponDto } from '../src/coupons/dto/coupon.dto.js';
import { Prisma } from '../src/generated/prisma/client.js';

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log(`  ok  ${name}`);
}

const admin: AuthUser = { id: 'usr-admin', role: 'ADMIN' };
const D = (v: number) => new Prisma.Decimal(v);

/** In-memory coupons table + call log. Only the calls the service is allowed to make are implemented. */
function world() {
  const coupons: Record<string, any>[] = [];
  const audit: Record<string, any>[] = [];
  const calls: string[] = [];
  const locks: unknown[] = [];
  let seq = 0;
  const shape = (r: Record<string, any>) => ({ ...r, _count: { redemptions: 0 } });
  const coupon = {
    findUnique: async (a: any) => {
      calls.push('coupon.findUnique');
      const r = coupons.find((c) => (a.where.id ? c.id === a.where.id : c.code === a.where.code));
      return r ? shape(r) : null;
    },
    findMany: async (a: any) => {
      calls.push('coupon.findMany');
      (world as any).lastFindMany = a;
      return coupons.map(shape);
    },
    create: async (a: any) => {
      calls.push('coupon.create');
      if (coupons.some((c) => c.code === a.data.code)) {
        throw new Prisma.PrismaClientKnownRequestError('unique', { code: 'P2002', clientVersion: 'test' });
      }
      const row = { id: `cpn-${++seq}`, createdAt: new Date('2026-11-24T08:00:00Z'), updatedAt: new Date('2026-11-24T08:00:00Z'), ...a.data };
      coupons.push(row);
      return shape(row);
    },
    update: async (a: any) => {
      calls.push('coupon.update');
      const r = coupons.find((c) => c.id === a.where.id)!;
      Object.assign(r, a.data, { updatedAt: new Date('2026-11-24T09:00:00Z') });
      return shape(r);
    },
  };
  const tx = {
    coupon,
    auditLog: { create: async (a: any) => { audit.push(a.data); } },
    couponRedemption: new Proxy({}, { get: () => () => { throw new Error('no redemption writes in F1'); } }),
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      assert.match(strings.join('?'), /SELECT id FROM coupons WHERE id = \? FOR UPDATE/);
      locks.push(values[0]);
      return [];
    },
  };
  const prisma = {
    ...tx,
    $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => {
      const snapshot = coupons.map((c) => ({ ...c }));
      try { return await fn(tx); } catch (e) { coupons.splice(0, coupons.length, ...snapshot); throw e; }
    },
  };
  const service = new CouponsService(prisma as never, new AuditService(prisma as never));
  return { service, coupons, audit, calls, locks, findManyArgs: () => (world as any).lastFindMany };
}

const body = <T>(metatype: new () => T, v: Record<string, unknown>) => appValidationPipe.transform(v, { type: 'body', metatype }) as Promise<T>;
const create = (v: Record<string, unknown>) => body(CreateCouponDto, v);
const update = (v: Record<string, unknown>) => body(UpdateCouponDto, v);
async function rejects(p: Promise<unknown>, code: string, status: number, field?: string) {
  try { await p; } catch (e) {
    const err = e as { getStatus(): number; getResponse(): { error: { code: string; details?: { fields?: { field: string; errors: string[] }[] } } } };
    assert.equal(err.getResponse().error.code, code);
    assert.equal(err.getStatus(), status);
    if (field) assert.ok(err.getResponse().error.details?.fields?.some((f) => f.field === field), `field ${field}`);
    return;
  }
  assert.fail(`expected ${code}`);
}

await check('routes: GET/POST/PATCH /coupons, ADMIN-only, not public, no DELETE', () => {
  const r = new Reflector();
  assert.equal(Reflect.getMetadata('path', CouponsController), 'coupons');
  const handlers = Object.getOwnPropertyNames(CouponsController.prototype).filter((n) => n !== 'constructor');
  assert.deepEqual(handlers.sort(), ['create', 'list', 'update']);
  const methods = handlers.map((h) => Reflect.getMetadata('method', (CouponsController.prototype as any)[h]));
  assert.deepEqual(methods.sort(), [RequestMethod.GET, RequestMethod.POST, RequestMethod.PATCH].sort());
  for (const h of handlers) {
    const fn = (CouponsController.prototype as any)[h];
    assert.deepEqual(r.getAllAndOverride(ROLES_KEY, [fn, CouponsController]), ['ADMIN'], h);
    assert.ok(!r.getAllAndOverride(IS_PUBLIC_KEY, [fn, CouponsController]), h);
  }
});

await check('DTO: code trimmed + uppercased (A-Z 0-9 - _, 3-32); kind, value, dates, amounts and limits validated', async () => {
  const ok = await create({ code: '  ramadan-15 ', kind: 'PERCENTAGE', value: 15, startDate: '2026-12-01', endDate: '2026-12-31', minEligibleAmount: 100, maxDiscountAmount: 50, totalUsageLimit: 100, perCustomerUsageLimit: 1 });
  assert.equal(ok.code, 'RAMADAN-15');
  const base = { code: 'WELCOME', kind: 'FIXED', value: 20 };
  for (const bad of [
    { ...base, code: 'AB' }, { ...base, code: 'X'.repeat(33) }, { ...base, code: 'خصم10' }, { ...base, code: 'WEL COME' },
    { ...base, kind: 'BOGO' }, { ...base, value: 0 }, { ...base, value: -5 }, { ...base, value: 10.555 }, { ...base, value: 100001 },
    { ...base, startDate: '2026-1-5' }, { ...base, endDate: '31-12-2026' },
    { ...base, minEligibleAmount: -1 }, { ...base, maxDiscountAmount: 0 },
    { ...base, totalUsageLimit: 0 }, { ...base, totalUsageLimit: 1.5 }, { ...base, perCustomerUsageLimit: 0 },
    { ...base, discount: 5 }, { kind: 'FIXED', value: 20 },
  ]) {
    await assert.rejects(create(bad), JSON.stringify(bad));
  }
  await assert.rejects(update({ code: 'NEWCODE' }), 'code cannot be changed');
  const q = (await appValidationPipe.transform({ active: 'false', q: ' ram ' }, { type: 'query', metatype: CouponListQueryDto })) as CouponListQueryDto;
  assert.equal(q.active, false);
  assert.equal(q.q, 'ram');
});

await check('create: stored uppercase with Decimal money and DATE days; defaults active, unlimited; audited COUPON_CREATED', async () => {
  const w = world();
  const out = await w.service.create(admin, await create({ code: 'welcome10', kind: 'PERCENTAGE', value: 10, endDate: '2026-12-31', maxDiscountAmount: 75.5 }));
  assert.deepEqual(out, {
    id: 'cpn-1', code: 'WELCOME10', kind: 'PERCENTAGE', value: 10, active: true, startDate: null, endDate: '2026-12-31',
    minEligibleAmount: null, maxDiscountAmount: 75.5, totalUsageLimit: null, perCustomerUsageLimit: null, redemptionsCount: 0,
    createdAt: '2026-11-24T08:00:00.000Z', updatedAt: '2026-11-24T08:00:00.000Z',
  });
  const row = w.coupons[0]!;
  assert.ok(row.value instanceof Prisma.Decimal && row.maxDiscountAmount instanceof Prisma.Decimal);
  assert.equal(row.endDate.toISOString(), '2026-12-31T00:00:00.000Z');
  assert.deepEqual(w.audit.map((a) => [a.action, a.entityType, a.entityId, a.actorUserId]), [['COUPON_CREATED', 'COUPON', 'cpn-1', 'usr-admin']]);
});

await check('create: cross-field rules (percent <= 100, end >= start, per-customer <= total) and duplicate codes', async () => {
  const w = world();
  await rejects(w.service.create(admin, await create({ code: 'BIG', kind: 'PERCENTAGE', value: 150 })), 'VALIDATION_FAILED', 400, 'value');
  await rejects(w.service.create(admin, await create({ code: 'DATES', kind: 'FIXED', value: 10, startDate: '2026-12-10', endDate: '2026-12-01' })), 'INVALID_DATE_RANGE', 400);
  await rejects(w.service.create(admin, await create({ code: 'LIMITS', kind: 'FIXED', value: 10, totalUsageLimit: 5, perCustomerUsageLimit: 6 })), 'VALIDATION_FAILED', 400, 'perCustomerUsageLimit');
  assert.equal(w.coupons.length, 0, 'nothing written');
  await w.service.create(admin, await create({ code: 'SAME', kind: 'FIXED', value: 10, startDate: '2026-12-01', endDate: '2026-12-01', totalUsageLimit: 5, perCustomerUsageLimit: 5 }));
  await rejects(w.service.create(admin, await create({ code: ' same ', kind: 'FIXED', value: 5 })), 'COUPON_CODE_TAKEN', 409);
  assert.equal(w.coupons.length, 1);
  assert.equal(w.audit.length, 1, 'failed creates are not audited');
});

await check('create: a concurrent duplicate (unique violation P2002) also answers 409 COUPON_CODE_TAKEN', async () => {
  const w = world();
  const realFind = (w.service as any).prisma.coupon.findUnique;
  (w.service as any).prisma.coupon.findUnique = async () => null; // the pre-check misses the other request's row
  w.coupons.push({ id: 'other', code: 'RACE', kind: 'FIXED', value: D(5), active: true, createdAt: new Date(), updatedAt: new Date() });
  await rejects(w.service.create(admin, await create({ code: 'race', kind: 'FIXED', value: 5 })), 'COUPON_CODE_TAKEN', 409);
  (w.service as any).prisma.coupon.findUnique = realFind;
});

await check('update: lock, partial merge (null clears, code fixed), deactivate / reactivate, audited before/after', async () => {
  const w = world();
  const c = await w.service.create(admin, await create({ code: 'EDIT', kind: 'FIXED', value: 30, minEligibleAmount: 200, totalUsageLimit: 50 }));
  const changed = await w.service.update(admin, c.id, await update({ kind: 'PERCENTAGE', value: 20, minEligibleAmount: null, endDate: '2027-01-31' }));
  assert.deepEqual(w.locks, [c.id], 'coupon row locked');
  assert.equal(changed.code, 'EDIT');
  assert.deepEqual([changed.kind, changed.value, changed.minEligibleAmount, changed.totalUsageLimit, changed.endDate], ['PERCENTAGE', 20, null, 50, '2027-01-31']);
  assert.equal((await w.service.update(admin, c.id, await update({ active: false }))).active, false);
  assert.equal((await w.service.update(admin, c.id, await update({ active: true }))).active, true);
  const last = w.audit.at(-1)!;
  assert.equal(last.action, 'COUPON_UPDATED');
  assert.equal(last.before.active, false);
  assert.equal(last.after.active, true);
  assert.equal(w.audit.length, 4);
});

await check('update: validates the merged result; null on required fields rejected; unknown id -> 404', async () => {
  const w = world();
  const c = await w.service.create(admin, await create({ code: 'MERGE', kind: 'FIXED', value: 150, startDate: '2026-12-10' }));
  await rejects(w.service.update(admin, c.id, await update({ kind: 'PERCENTAGE' })), 'VALIDATION_FAILED', 400, 'value');
  await rejects(w.service.update(admin, c.id, await update({ endDate: '2026-12-01' })), 'INVALID_DATE_RANGE', 400);
  await rejects(w.service.update(admin, c.id, await update({ perCustomerUsageLimit: 3, totalUsageLimit: 2 })), 'VALIDATION_FAILED', 400, 'perCustomerUsageLimit');
  await rejects(w.service.update(admin, c.id, await update({ value: null })), 'VALIDATION_FAILED', 400, 'value');
  await rejects(w.service.update(admin, c.id, await update({ active: null })), 'VALIDATION_FAILED', 400, 'active');
  await rejects(w.service.update(admin, 'missing', await update({ active: false })), 'COUPON_NOT_FOUND', 404);
  assert.equal(w.coupons[0]!.kind, 'FIXED', 'unchanged after failures');
  assert.equal(w.audit.length, 1);
});

await check('list: newest first, at most 200, filters active and part of the code (uppercased); read-only', async () => {
  const w = world();
  await w.service.create(admin, await create({ code: 'LISTME', kind: 'FIXED', value: 5 }));
  w.calls.length = 0;
  const all = await w.service.list({});
  assert.equal(all.length, 1);
  assert.deepEqual(w.findManyArgs().where, {});
  assert.deepEqual(w.findManyArgs().orderBy, [{ createdAt: 'desc' }, { id: 'desc' }]);
  assert.equal(w.findManyArgs().take, 200);
  assert.deepEqual(w.findManyArgs().include, { _count: { select: { redemptions: { where: { releasedAt: null } } } } }, 'counts only unreleased redemptions');
  await w.service.list({ active: true, q: 'list' });
  assert.deepEqual(w.findManyArgs().where, { active: true, code: { contains: 'LIST' } });
  assert.deepEqual(w.calls, ['coupon.findMany', 'coupon.findMany']);
});

console.log(`\n${passed} checks passed`);
