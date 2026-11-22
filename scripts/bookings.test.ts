/**
 * P4 bookings on the in-memory FakePrisma: creation with server-side pricing, availability integration, double-booking
 * protection (transactions serialized like PostgreSQL row locks), customer isolation, cancellation policy and admin
 * status transitions. No database, no network, no file writes; the clock is passed explicitly.
 *   npx tsx scripts/bookings.test.ts
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { Reflector } from '@nestjs/core';
import { AuditService } from '../src/audit/audit.service.js';
import { IS_PUBLIC_KEY, ROLES_KEY, type AuthUser } from '../src/auth/auth.decorators.js';
import { AvailabilityService } from '../src/availability/availability.service.js';
import { checkAdminTransition, customerCancellationFeePercent } from '../src/bookings/booking-rules.js';
import { PrismaBookingsBusySource } from '../src/bookings/bookings-busy.source.js';
import { BookingsController, MyBookingsController } from '../src/bookings/bookings.controller.js';
import { BookingsService, VAT_RATE } from '../src/bookings/bookings.service.js';
import { CreateBookingDto } from '../src/bookings/dto/booking.dto.js';
import { appValidationPipe } from '../src/common/validation.js';
import { Prisma } from '../src/generated/prisma/client.js';
import { weekdayOf } from '../src/staff/staff-rules.js';
import { FakePrisma } from './support/fake-prisma.js';

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void): Promise<void> {
  await fn();
  passed++;
  console.log(`  ok  ${name}`);
}
async function rejects(p: Promise<unknown>, code: string, status?: number): Promise<void> {
  await assert.rejects(p, (e: { getResponse?: () => { error?: { code?: string } }; getStatus?: () => number }) => {
    assert.equal(e.getResponse?.().error?.code, code);
    if (status !== undefined) assert.equal(e.getStatus?.(), status);
    return true;
  });
}

type Model = FakePrisma['user'];
/**
 * FakePrisma + P3/P4 tables. Transactions run one at a time (like competing PostgreSQL transactions blocked on the
 * same staff row lock) and roll back with Decimal values intact. Lock statements are recorded.
 */
class P4Fake extends FakePrisma {
  booking: Model;
  bookingAddon: Model;
  branchHours: Model;
  locks: string[] = [];
  private queue: Promise<unknown> = Promise.resolve();
  constructor() {
    super();
    const model = (t: string, p: string) => (this as unknown as { model: (t: string, p: string) => Model }).model(t, p);
    Object.assign(this.tables, { booking: [], bookingAddon: [], branchHours: [] });
    this.booking = model('booking', 'bk');
    this.bookingAddon = model('bookingAddon', 'ba');
    this.branchHours = model('branchHours', 'bh');
  }
  override async $queryRaw(strings: TemplateStringsArray, ...values: unknown[]) {
    if (/FOR UPDATE/.test(strings.join('?'))) this.locks.push(String(values[0]));
    return super.$queryRaw(strings, ...values);
  }
  override async $transaction<T>(fn: (tx: FakePrisma) => Promise<T>): Promise<T> {
    const run = async () => {
      const snapshot = Object.fromEntries(Object.entries(this.tables).map(([k, rows]) => [k, rows.map((r) => ({ ...r }))]));
      try {
        return await fn(this);
      } catch (e) {
        this.tables = snapshot;
        throw e;
      }
    };
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => undefined);
    return result;
  }
}

const D = (n: number) => new Prisma.Decimal(n);
const NOW = new Date('2026-11-22T06:00:00Z'); // 09:00 Riyadh
const DATE = '2026-12-01';
const alice: AuthUser = { id: 'cust-alice', role: 'CLIENT' };
const bob: AuthUser = { id: 'cust-bob', role: 'CLIENT' };
const admin: AuthUser = { id: 'adm', role: 'ADMIN' };

function world(staffIds = ['st-a', 'st-b']) {
  const db = new P4Fake();
  db.tables.service!.push(
    {
      id: 'srv', nameAr: 'مساج', active: true, durationMinutes: 60, price: D(300), category: { id: 'cat', active: true },
      addons: [
        { id: 'add-1', nameAr: 'إضافة', active: true, durationMinutes: 30, price: D(75.5) },
        { id: 'add-off', nameAr: 'موقوفة', active: false, durationMinutes: 15, price: D(20) },
      ],
    },
    { id: 'srv-off', nameAr: 'موقوفة', active: false, durationMinutes: 60, price: D(100), category: { id: 'cat', active: true }, addons: [] },
  );
  db.tables.branch!.push({ id: 'br', active: true, city: { id: 'riyadh', active: true, deliveryFee: D(25) } });
  for (const id of staffIds) {
    db.tables.staff!.push({ id, branchId: 'br', active: true });
    db.tables.staffService!.push({ staffId: id, serviceId: 'srv' });
    db.tables.staffWeeklyShift!.push({ id: `sh-${id}`, staffId: id, weekday: weekdayOf(DATE), startTime: '10:00', endTime: '14:00' });
  }
  const availability = new AvailabilityService(db as never, new PrismaBookingsBusySource(db as never));
  const service = new BookingsService(db as never, availability, new AuditService(db as never));
  return { db, availability, service };
}
const req = (over: Partial<CreateBookingDto> = {}): CreateBookingDto => Object.assign(new CreateBookingDto(), {
  serviceId: 'srv', branchId: 'br', date: DATE, startTime: '10:00', ...over,
});

// ───────────── Creation and pricing ─────────────

await check('successful booking: PENDING, staff assigned, times with explicit +03:00 instants, add-on snapshot', async () => {
  const { db, service } = world();
  const b = await service.create(alice, req({ addonIds: ['add-1'], notes: ' بدون عطور ' }), NOW);
  assert.equal(b.status, 'PENDING');
  assert.equal(b.startTime, '10:00');
  assert.equal(b.endTime, '11:30');
  assert.equal(b.durationMinutes, 90);
  assert.equal(b.startsAt, '2026-12-01T07:00:00.000Z');
  assert.deepEqual(b.addons, [{ id: 'add-1', nameAr: 'إضافة', price: 75.5, durationMinutes: 30 }]);
  assert.equal(b.customerNotes, 'بدون عطور');
  const row = db.tables.booking![0]!;
  assert.equal(row.customerId, 'cust-alice');
  assert.equal(row.staffId, 'st-a');
  assert.ok(db.tables.auditLog!.some((a) => a.action === 'BOOKING_CREATED' && a.entityType === 'BOOKING'));
});

await check('pricing integrity: server-side P1 totals from catalog prices (VAT-inclusive, delivery fee, no client amounts)', async () => {
  const { db, service } = world();
  const b = await service.create(alice, req({ addonIds: ['add-1'] }), NOW);
  // 300 + 75.50 = 375.50 discountable; + 25 delivery = 400.50; VAT inside = 400.50 × 0.15 / 1.15 = 52.24
  assert.deepEqual(b.pricing, {
    discountableAmount: 375.5, discountAmount: 0, discountSource: null, deliveryFee: 25, vatRate: VAT_RATE, vatAmount: 52.24, totalPayable: 400.5,
  });
  const row = db.tables.booking![0]!;
  assert.ok(row.totalPayable instanceof Prisma.Decimal && row.totalPayable.equals(D(400.5)));
  assert.equal((row.pricingBreakdown as { taxableGrossAmount: number }).taxableGrossAmount, 400.5);
  db.tables.service![0]!.price = D(350);
  const later = await service.create(bob, req({ startTime: '12:00' }), NOW);
  assert.equal(later.pricing.discountableAmount, 350, 'current catalog price is used for new bookings');
  assert.ok(row.totalPayable.equals(D(400.5)), 'existing booking keeps its price snapshot');
  const v = appValidationPipe;
  await assert.rejects(Promise.resolve().then(() => v.transform({ ...req(), totalPayable: 1 }, { type: 'body', metatype: CreateBookingDto })));
  await assert.rejects(Promise.resolve().then(() => v.transform({ ...req(), couponCode: 'RELAX20' }, { type: 'body', metatype: CreateBookingDto })));
  await assert.rejects(Promise.resolve().then(() => v.transform({ ...req(), startTime: '10:00:00' }, { type: 'body', metatype: CreateBookingDto })));
});

await check('invalid or inactive service / add-on / branch and bad dates are rejected without writing', async () => {
  const { db, service } = world();
  await rejects(service.create(alice, req({ serviceId: 'srv-off' }), NOW), 'SERVICE_NOT_FOUND', 404);
  await rejects(service.create(alice, req({ serviceId: 'ghost' }), NOW), 'SERVICE_NOT_FOUND', 404);
  await rejects(service.create(alice, req({ addonIds: ['add-off'] }), NOW), 'ADDON_NOT_FOUND', 400);
  await rejects(service.create(alice, req({ branchId: 'ghost' }), NOW), 'BRANCH_NOT_FOUND', 404);
  await rejects(service.create(alice, req({ date: '2026-11-21' }), NOW), 'INVALID_DATE_RANGE', 400);
  assert.equal(db.tables.booking!.length, 0);
});

await check('unavailable slot: outside shifts, off-grid start, or holiday -> 409 BOOKING_SLOT_UNAVAILABLE', async () => {
  const { db, service } = world();
  await rejects(service.create(alice, req({ startTime: '13:30' }), NOW), 'BOOKING_SLOT_UNAVAILABLE', 409);
  await rejects(service.create(alice, req({ startTime: '10:15' }), NOW), 'BOOKING_SLOT_UNAVAILABLE', 409);
  await rejects(service.create(alice, req({ startTime: '08:00' }), NOW), 'BOOKING_SLOT_UNAVAILABLE', 409);
  db.tables.holiday!.push({ id: 'h', branchId: null, startDate: new Date(`${DATE}T00:00:00Z`), endDate: new Date(`${DATE}T00:00:00Z`), active: true });
  await rejects(service.create(alice, req(), NOW), 'BOOKING_SLOT_UNAVAILABLE', 409);
  assert.equal(db.tables.booking!.length, 0);
});

// ───────────── Double booking ─────────────

await check('booked time disappears from availability; overlapping booking on the only staff member -> 409', async () => {
  const { availability, service } = world(['st-a']);
  await service.create(alice, req({ startTime: '11:00' }), NOW);
  const slots = (await availability.getSlots({ serviceId: 'srv', branchId: 'br', date: DATE }, NOW)).slots.map((s) => s.startTime);
  assert.deepEqual(slots, ['10:00', '12:00', '12:30', '13:00'], '10:30 and 11:30 overlap 11:00-12:00');
  await rejects(service.create(bob, req({ startTime: '11:30' }), NOW), 'BOOKING_SLOT_UNAVAILABLE', 409);
  await service.create(bob, req({ startTime: '12:00' }), NOW); // back-to-back is fine
});

await check('concurrent requests for the same slot: one staff -> exactly one succeeds; two staff -> both, on different staff', async () => {
  const one = world(['st-a']);
  const results = await Promise.allSettled([
    one.service.create(alice, req(), NOW),
    one.service.create(bob, req(), NOW),
    one.service.create(bob, req({ startTime: '10:30' }), NOW),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  for (const r of results.filter((x) => x.status === 'rejected')) {
    assert.equal((r as PromiseRejectedResult).reason.getResponse().error.code, 'BOOKING_SLOT_UNAVAILABLE');
  }
  assert.equal(one.db.tables.booking!.length, 1);
  assert.ok(one.db.locks.length >= 3 && one.db.locks.every((id) => id === 'st-a'), 'staff row locked inside every transaction');

  const two = world(['st-a', 'st-b']);
  const both = await Promise.all([two.service.create(alice, req(), NOW), two.service.create(bob, req(), NOW)]);
  assert.equal(both.length, 2);
  assert.deepEqual(two.db.tables.booking!.map((b) => b.staffId).sort(), ['st-a', 'st-b']);
});

await check('the in-transaction re-check is authoritative even when the availability pre-check is stale', async () => {
  const { db, service } = world(['st-a']);
  await service.create(alice, req(), NOW);
  const stale = new BookingsService(db as never, { staffAvailableAt: async () => ['st-a'] } as unknown as AvailabilityService, new AuditService(db as never));
  await rejects(stale.create(bob, req({ startTime: '10:30' }), NOW), 'BOOKING_SLOT_UNAVAILABLE', 409);
  assert.equal(db.tables.booking!.length, 1);
  assert.equal(db.tables.auditLog!.filter((a) => a.action === 'BOOKING_CREATED').length, 1, 'rolled back completely');
});

// ───────────── Customer isolation and views ─────────────

await check('customer isolation: own list/details only; another customer\'s booking is 404; no staff data exposed', async () => {
  const { service } = world();
  const a = await service.create(alice, req(), NOW);
  await service.create(bob, req({ startTime: '12:00' }), NOW);
  assert.deepEqual((await service.listOwn(alice.id)).map((b) => b.id), [a.id]);
  assert.equal((await service.getOwn(alice.id, a.id)).id, a.id);
  await rejects(service.getOwn(bob.id, a.id), 'BOOKING_NOT_FOUND', 404);
  await rejects(service.cancelOwn(bob, a.id, undefined, NOW), 'BOOKING_NOT_FOUND', 404);
  const json = JSON.stringify(await service.getOwn(alice.id, a.id));
  assert.ok(!/staffId|st-a|st-b|customerId|pricingBreakdown/.test(json));
  const adminView = await service.get(a.id);
  assert.equal(adminView.staffId, 'st-a');
  assert.equal(adminView.customerId, 'cust-alice');
});

await check('routes: create and /me/bookings are CLIENT-only; listing, details and status changes are ADMIN-only; none public', () => {
  const r = new Reflector();
  const roles = (cls: { prototype: object }, h: string) =>
    r.getAllAndOverride(ROLES_KEY, [(cls.prototype as Record<string, () => void>)[h]!, cls as never]);
  assert.deepEqual(roles(BookingsController, 'create'), ['CLIENT']);
  for (const h of ['list', 'get', 'updateStatus']) assert.deepEqual(roles(BookingsController, h), ['ADMIN']);
  for (const h of ['list', 'get', 'cancel']) assert.deepEqual(roles(MyBookingsController, h), ['CLIENT']);
  for (const cls of [BookingsController, MyBookingsController]) {
    for (const h of Object.getOwnPropertyNames(cls.prototype).filter((n) => n !== 'constructor')) {
      assert.ok(!r.get(IS_PUBLIC_KEY, (cls.prototype as unknown as Record<string, () => void>)[h]!), `${cls.name}.${h}`);
    }
  }
});

// ───────────── Cancellation and transitions ─────────────

await check('cancellation policy: >= 12 h free, 3-12 h 50 %, < 3 h 100 %, after start not allowed', () => {
  const start = new Date('2026-12-01T07:00:00Z');
  const before = (h: number) => new Date(start.getTime() - h * 3_600_000);
  assert.equal(customerCancellationFeePercent(start, before(12)), 0);
  assert.equal(customerCancellationFeePercent(start, before(11.99)), 50);
  assert.equal(customerCancellationFeePercent(start, before(3)), 50);
  assert.equal(customerCancellationFeePercent(start, before(2.99)), 100);
  assert.equal(customerCancellationFeePercent(start, start), null);
});

await check('customer cancel: records fee and frees the slot; second cancel and cancel after start -> 409', async () => {
  const { db, availability, service } = world(['st-a']);
  const b = await service.create(alice, req(), NOW);
  const fourHoursBefore = new Date('2026-12-01T03:00:00Z');
  const cancelled = await service.cancelOwn(alice, b.id, 'ظرف طارئ', fourHoursBefore);
  assert.equal(cancelled.status, 'CANCELLED');
  assert.equal(cancelled.cancellationFeePercent, 50);
  assert.equal(db.tables.booking![0]!.cancelledByUserId, 'cust-alice');
  await rejects(service.cancelOwn(alice, b.id, undefined, fourHoursBefore), 'BOOKING_CANNOT_CANCEL', 409);
  assert.ok((await availability.getSlots({ serviceId: 'srv', branchId: 'br', date: DATE }, NOW)).slots.some((s) => s.startTime === '10:00'));
  const c = await service.create(bob, req(), NOW);
  await rejects(service.cancelOwn(bob, c.id, undefined, new Date('2026-12-01T07:30:00Z')), 'BOOKING_CANNOT_CANCEL', 409);
});

await check('admin transitions: valid path PENDING -> CONFIRMED -> COMPLETED; invalid ones -> 409; terminal is final', async () => {
  const { db, service } = world();
  const b = await service.create(alice, req(), NOW);
  await rejects(service.updateStatus(admin, b.id, 'COMPLETED', undefined, NOW), 'BOOKING_INVALID_TRANSITION', 409);
  await rejects(service.updateStatus(admin, b.id, 'PENDING', undefined, NOW), 'BOOKING_INVALID_TRANSITION', 409);
  assert.equal((await service.updateStatus(admin, b.id, 'CONFIRMED', undefined, NOW)).status, 'CONFIRMED');
  await rejects(service.updateStatus(admin, b.id, 'COMPLETED', undefined, NOW), 'BOOKING_INVALID_TRANSITION', 409); // not started yet
  const afterStart = new Date('2026-12-01T08:00:00Z');
  assert.equal((await service.updateStatus(admin, b.id, 'COMPLETED', undefined, afterStart)).status, 'COMPLETED');
  for (const to of ['CANCELLED', 'NO_SHOW', 'CONFIRMED'] as const) {
    await rejects(service.updateStatus(admin, b.id, to, undefined, afterStart), 'BOOKING_INVALID_TRANSITION', 409);
  }
  await rejects(service.cancelOwn(alice, b.id, undefined, NOW), 'BOOKING_CANNOT_CANCEL', 409);
  assert.ok(db.tables.auditLog!.filter((a) => a.action === 'BOOKING_STATUS_CHANGED').length === 2);
  const c = await service.create(bob, req({ startTime: '12:00' }), NOW);
  const adminCancel = await service.updateStatus(admin, c.id, 'CANCELLED', 'إغلاق', NOW);
  assert.equal(adminCancel.status, 'CANCELLED');
  assert.equal(adminCancel.cancellationFeePercent, 0, 'admin-initiated cancellation never carries a fee');
  await rejects(service.updateStatus(admin, 'ghost', 'CONFIRMED', undefined, NOW), 'BOOKING_NOT_FOUND', 404);
  assert.equal(checkAdminTransition('CONFIRMED', 'NO_SHOW', new Date(0), NOW), null);
});

await check('admin list filters by status, date and branch', async () => {
  const { service } = world();
  const b = await service.create(alice, req(), NOW);
  await service.create(bob, req({ startTime: '12:00' }), NOW);
  await service.updateStatus(admin, b.id, 'CONFIRMED', undefined, NOW);
  assert.equal((await service.list({})).length, 2);
  assert.deepEqual((await service.list({ status: 'CONFIRMED' })).map((x) => x.id), [b.id]);
  assert.equal((await service.list({ date: '2026-12-02' })).length, 0);
  assert.equal((await service.list({ branchId: 'br', date: DATE })).length, 2);
});

console.log(`\n${passed} checks passed`);
