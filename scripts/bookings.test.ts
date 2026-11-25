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
import { BookingsController, MyBookingsController, StaffBookingsController } from '../src/bookings/bookings.controller.js';
import { BookingsService, MAX_ACTIVE_BOOKINGS_PER_CUSTOMER, VAT_RATE } from '../src/bookings/bookings.service.js';
import { CreateBookingDto, UpdateStaffBookingStatusDto } from '../src/bookings/dto/booking.dto.js';
import { appValidationPipe } from '../src/common/validation.js';
import { Prisma } from '../src/generated/prisma/client.js';
import { CustomerNotifier } from '../src/notifications/customer-notifier.service.js';
import { NotificationsService } from '../src/notifications/notifications.service.js';
import { StaffScheduleService } from '../src/staff/staff-schedule.service.js';
import { weekdayOf } from '../src/staff/staff-rules.js';
import { StaffService } from '../src/staff/staff.service.js';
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
  override booking: Model;
  bookingAddon: Model;
  branchHours: Model;
  payment: Model; // cancellation rejects pending payments (Batch 3a)
  locks: string[] = [];
  private queue: Promise<unknown> = Promise.resolve();
  constructor() {
    super();
    const model = (t: string, p: string) => (this as unknown as { model: (t: string, p: string) => Model }).model(t, p);
    Object.assign(this.tables, { booking: [], bookingAddon: [], branchHours: [], payment: [] });
    this.booking = model('booking', 'bk');
    this.bookingAddon = model('bookingAddon', 'ba');
    this.branchHours = model('branchHours', 'bh');
    this.payment = model('payment', 'pay');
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
  const staffLocks = one.db.locks.filter((id) => id.startsWith('st-'));
  assert.ok(staffLocks.length >= 3 && staffLocks.every((id) => id === 'st-a'), 'staff row locked inside every transaction');
  assert.ok(one.db.locks.filter((id) => id.startsWith('cust-')).length === 3, 'customer row locked inside every transaction (Batch 3b)');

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

// ───────────── Batch 3b: per-customer limits ─────────────

const code = (r: PromiseSettledResult<unknown>) => (r as PromiseRejectedResult).reason?.getResponse?.().error.code;

await check('customer overlap: a second active booking overlapping the first is refused even with another staff free; touching is fine', async () => {
  const { db, service } = world(['st-a', 'st-b']);
  const first = await service.create(alice, req(), NOW); // 10:00-11:00 on st-a
  await rejects(service.create(alice, req({ startTime: '10:30' }), NOW), 'BOOKING_CUSTOMER_OVERLAP', 409); // st-b is free
  assert.equal(db.tables.booking!.length, 1, 'nothing written');
  assert.ok((await service.create(alice, req({ startTime: '11:00' }), NOW)).id, 'adjacent booking allowed');
  assert.ok((await service.create(bob, req({ startTime: '10:30' }), NOW)).id, 'other customers unaffected');
  await service.cancelOwn(alice, first.id, undefined, NOW);
  assert.ok((await service.create(alice, req({ startTime: '10:00' }), NOW)).id, 'cancelled bookings no longer count');
});

await check(`booking cap: at most ${MAX_ACTIVE_BOOKINGS_PER_CUSTOMER} active upcoming bookings (PENDING + CONFIRMED) per customer`, async () => {
  const { service } = world(['st-a', 'st-b']);
  const made = [];
  for (const t of ['10:00', '11:00', '12:00']) made.push(await service.create(alice, req({ startTime: t }), NOW));
  await service.updateStatus(admin, made[0]!.id, 'CONFIRMED', undefined, NOW); // confirmed bookings still count
  await rejects(service.create(alice, req({ startTime: '13:00' }), NOW), 'BOOKING_LIMIT_REACHED', 409);
  assert.ok((await service.create(bob, req({ startTime: '13:00' }), NOW)).id, 'cap is per customer');
  await service.cancelOwn(alice, made[1]!.id, undefined, NOW);
  assert.ok((await service.create(alice, req({ startTime: '13:00' }), NOW)).id, 'a cancellation frees a place');
});

await check('concurrency: parallel requests of one customer cannot exceed the cap or create overlapping bookings', async () => {
  const capped = world(['st-a', 'st-b']);
  const many = await Promise.allSettled(['10:00', '11:00', '12:00', '13:00'].map((t) => capped.service.create(alice, req({ startTime: t }), NOW)));
  assert.equal(many.filter((r) => r.status === 'fulfilled').length, MAX_ACTIVE_BOOKINGS_PER_CUSTOMER);
  assert.deepEqual(many.filter((r) => r.status === 'rejected').map(code), ['BOOKING_LIMIT_REACHED']);
  const overlap = world(['st-a', 'st-b']);
  const same = await Promise.allSettled([overlap.service.create(alice, req(), NOW), overlap.service.create(alice, req({ startTime: '10:30' }), NOW)]);
  assert.equal(same.filter((r) => r.status === 'fulfilled').length, 1, 'two staff free, still only one booking');
  assert.deepEqual(same.filter((r) => r.status === 'rejected').map(code), ['BOOKING_CUSTOMER_OVERLAP']);
  assert.equal(overlap.db.tables.booking!.length, 1);
});

// ───────────── Batch 3c: staff schedule changes vs active bookings ─────────────

/** One staff member (st-a, shifts 10:00-14:00 on DATE's weekday) with alice's booking 10:00-11:00 on DATE. */
async function scheduleWorld(withBooking = true) {
  const w = world(['st-a']);
  // Full staff row fields read by StaffService.deactivate's admin response.
  Object.assign(w.db.tables.staff![0]!, { nameAr: 'أخصائية', commissionRate: new Prisma.Decimal(30), createdAt: NOW, updatedAt: NOW, deactivatedAt: null });
  const audit = new AuditService(w.db as never);
  const notifications = new NotificationsService(w.db as never);
  const staff = new StaffService(w.db as never, audit, notifications);
  const schedules = new StaffScheduleService(w.db as never, audit, notifications, staff);
  const booking = withBooking ? await w.service.create(alice, req(), NOW) : null;
  return { ...w, staff, schedules, booking };
}
const NEXT_DAY = '2026-12-02';
const conflictIds = async (p: Promise<unknown>) => {
  try { await p; } catch (e) {
    const err = (e as { getStatus(): number; getResponse(): { error: { code: string; details: { bookings: { id: string }[] } } } });
    assert.equal(err.getStatus(), 409);
    assert.equal(err.getResponse().error.code, 'STAFF_BOOKING_CONFLICT');
    return err.getResponse().error.details.bookings.map((b) => b.id);
  }
  assert.fail('expected 409 STAFF_BOOKING_CONFLICT');
};

await check('time-off: leave or blocked time over an active booking -> 409 STAFF_BOOKING_CONFLICT; touching or other days are fine', async () => {
  const w = await scheduleWorld();
  assert.deepEqual(await conflictIds(w.schedules.createTimeOff(admin, 'st-a', { kind: 'LEAVE', startDate: DATE, endDate: DATE } as never)), [w.booking!.id]);
  await conflictIds(w.schedules.createTimeOff(admin, 'st-a', { kind: 'BLOCKED', startDate: DATE, endDate: DATE, startTime: '10:30', endTime: '12:00' } as never));
  assert.equal(w.db.tables.staffTimeOff!.length, 0, 'nothing written');
  assert.ok((await w.schedules.createTimeOff(admin, 'st-a', { kind: 'BLOCKED', startDate: DATE, endDate: DATE, startTime: '11:00', endTime: '12:00' } as never)).id, 'touching block allowed');
  assert.ok((await w.schedules.createTimeOff(admin, 'st-a', { kind: 'LEAVE', startDate: NEXT_DAY, endDate: NEXT_DAY } as never)).id, 'other day allowed');
});

await check('exceptions: a day off or custom hours that exclude the booking -> 409; hours that still cover it are fine', async () => {
  const w = await scheduleWorld();
  await conflictIds(w.schedules.createException(admin, 'st-a', { date: DATE, dayOff: true } as never));
  await conflictIds(w.schedules.createException(admin, 'st-a', { date: DATE, dayOff: false, startTime: '10:30', endTime: '14:00' } as never));
  assert.equal(w.db.tables.staffScheduleException!.length, 0);
  assert.ok((await w.schedules.createException(admin, 'st-a', { date: DATE, dayOff: false, startTime: '09:00', endTime: '12:00' } as never)).id);
});

await check('weekly schedule: removing the hours of a booked day -> 409; a schedule that still covers it, or an exception day, is fine', async () => {
  const w = await scheduleWorld();
  const day = weekdayOf(DATE);
  await conflictIds(w.schedules.setWeekly(admin, 'st-a', { shifts: [{ weekday: (day + 1) % 7, startTime: '10:00', endTime: '14:00' }] } as never));
  await conflictIds(w.schedules.setWeekly(admin, 'st-a', { shifts: [{ weekday: day, startTime: '10:30', endTime: '14:00' }] } as never));
  assert.ok(await w.schedules.setWeekly(admin, 'st-a', { shifts: [{ weekday: day, startTime: '09:00', endTime: '11:00' }] } as never));
  await w.schedules.createException(admin, 'st-a', { date: DATE, dayOff: false, startTime: '09:00', endTime: '12:00' } as never);
  assert.ok(await w.schedules.setWeekly(admin, 'st-a', { shifts: [] } as never), 'the exception now governs DATE');
});

await check('deactivation with active future bookings -> 409; allowed once the booking is cancelled (cancelled bookings never block)', async () => {
  const w = await scheduleWorld();
  await conflictIds(w.staff.deactivate(admin, 'st-a'));
  assert.equal(w.db.tables.staff!.find((s) => s.id === 'st-a')!.active, true);
  await w.service.cancelOwn(alice, w.booking!.id, undefined, NOW);
  assert.equal((await w.staff.deactivate(admin, 'st-a')).active, false);
  const x = await scheduleWorld();
  await x.service.cancelOwn(alice, x.booking!.id, undefined, NOW);
  assert.ok((await x.schedules.createTimeOff(admin, 'st-a', { kind: 'LEAVE', startDate: DATE, endDate: DATE } as never)).id);
});

await check('race: time-off committed after the availability pre-check is caught inside the booking transaction', async () => {
  const w = await scheduleWorld(false);
  const original = w.availability.staffAvailableAt.bind(w.availability);
  let calls = 0;
  w.availability.staffAvailableAt = async (...args: Parameters<typeof original>) => {
    const result = await original(...args);
    // Right after the pre-check (outside the transaction), another admin commits leave for the staff member.
    if (++calls === 1) w.db.tables.staffTimeOff!.push({ id: 'to-race', staffId: 'st-a', kind: 'LEAVE', startDate: new Date(`${DATE}T00:00:00Z`), endDate: new Date(`${DATE}T00:00:00Z`), startTime: null, endTime: null, cancelledAt: null });
    return result;
  };
  await rejects(w.service.create(alice, req(), NOW), 'BOOKING_SLOT_UNAVAILABLE', 409);
  assert.equal(w.db.tables.booking!.length, 0, 'no booking inside the new leave');
  assert.ok(calls >= 2, 'availability re-checked under the staff lock');
});

await check('exception cancellation: refused when the weekly schedule would not cover a booking; allowed when it does', async () => {
  const day = weekdayOf(DATE);
  // Conflict: the exception (09:00-12:00) is what covers the 10:00 booking; the weekly shift is only 12:00-14:00.
  const w = await scheduleWorld(false);
  const exc = await w.schedules.createException(admin, 'st-a', { date: DATE, dayOff: false, startTime: '09:00', endTime: '12:00' } as never);
  await w.schedules.setWeekly(admin, 'st-a', { shifts: [{ weekday: day, startTime: '12:00', endTime: '14:00' }] } as never);
  const booking = await w.service.create(alice, req(), NOW);
  assert.deepEqual(await conflictIds(w.schedules.cancelException(admin, 'st-a', exc.id)), [booking.id]);
  assert.equal(w.db.tables.staffScheduleException!.find((e) => e.id === exc.id)!.cancelledAt, null, 'exception stays active');
  // Once the booking is cancelled, the exception can be cancelled.
  await w.service.cancelOwn(alice, booking.id, undefined, NOW);
  assert.ok((await w.schedules.cancelException(admin, 'st-a', exc.id)).cancelled);
  // No conflict: the weekly shift (10:00-14:00) still covers the booking after the exception is cancelled.
  const x = await scheduleWorld(false);
  const ok = await x.schedules.createException(admin, 'st-a', { date: DATE, dayOff: false, startTime: '09:00', endTime: '12:00' } as never);
  await x.service.create(alice, req(), NOW);
  assert.ok((await x.schedules.cancelException(admin, 'st-a', ok.id)).cancelled);
});

await check('concurrency: a booking and a leave for the same staff and time never both commit', async () => {
  const w = await scheduleWorld(false);
  const [leave, booking] = await Promise.allSettled([
    w.schedules.createTimeOff(admin, 'st-a', { kind: 'LEAVE', startDate: DATE, endDate: DATE } as never),
    w.service.create(alice, req(), NOW),
  ]);
  assert.equal([leave, booking].filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(w.db.tables.booking!.length + w.db.tables.staffTimeOff!.length, 1);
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

// ───────────── Staff: own assigned bookings ─────────────

/** World with linked staff accounts, customer users and the P7 notifier (capturing mail). */
async function staffWorld() {
  const { db } = world(['st-a', 'st-b']);
  db.tables.staff!.find((s) => s.id === 'st-a')!.userId = 'u-staff-a';
  db.tables.staff!.find((s) => s.id === 'st-b')!.userId = 'u-staff-b';
  db.tables.staff!.push({ id: 'st-off', branchId: 'br', active: false, userId: 'u-staff-off' });
  db.tables.user!.push(
    { id: 'cust-alice', name: 'سارة', phone: '+966500000001', email: 'sara@example.test', role: 'CLIENT', active: true, emailVerifiedAt: new Date() },
    { id: 'cust-bob', name: 'منى', phone: null, email: 'mona@example.test', role: 'CLIENT', active: true, emailVerifiedAt: new Date() },
  );
  const sent: string[] = [];
  const mail = { configured: true, send: async () => {}, sendNotification: async (m: { kind: string }) => { sent.push(m.kind); } };
  const notifier = new CustomerNotifier(db as never, new NotificationsService(db as never), mail as never);
  const availability = new AvailabilityService(db as never, new PrismaBookingsBusySource(db as never));
  const service = new BookingsService(db as never, availability, new AuditService(db as never), notifier);
  const a = await service.create(alice, req(), NOW); // assigned to st-a (first free in id order)
  const b = await service.create(bob, req(), NOW); // st-a busy -> st-b
  return { db, service, a, b, sent };
}
const staffA: AuthUser = { id: 'u-staff-a', role: 'STAFF' };
const staffB: AuthUser = { id: 'u-staff-b', role: 'STAFF' };
const AFTER_START = new Date('2026-12-01T08:00:00Z');

await check('staff ownership: list and details show only bookings assigned to the caller; others answer 404', async () => {
  const { service, a, b } = await staffWorld();
  assert.deepEqual((await service.listForStaff('u-staff-a')).map((x) => x.id), [a.id]);
  assert.deepEqual((await service.listForStaff('u-staff-b')).map((x) => x.id), [b.id]);
  assert.equal((await service.getForStaff('u-staff-a', a.id)).id, a.id);
  await rejects(service.getForStaff('u-staff-a', b.id), 'BOOKING_NOT_FOUND', 404);
  await rejects(service.updateStatusAsStaff(staffA, b.id, 'COMPLETED', AFTER_START), 'BOOKING_NOT_FOUND', 404);
  await rejects(service.getForStaff('u-staff-a', 'ghost'), 'BOOKING_NOT_FOUND', 404);
});

await check('inactive or unlinked staff profiles are refused (403 STAFF_PROFILE_NOT_FOUND)', async () => {
  const { service, a } = await staffWorld();
  await rejects(service.listForStaff('u-staff-off'), 'STAFF_PROFILE_NOT_FOUND', 403);
  await rejects(service.listForStaff('u-nobody'), 'STAFF_PROFILE_NOT_FOUND', 403);
  await rejects(service.updateStatusAsStaff({ id: 'u-staff-off', role: 'STAFF' }, a.id, 'COMPLETED', AFTER_START), 'STAFF_PROFILE_NOT_FOUND', 403);
});

await check('customer privacy: staff view has customer name + phone only; no ids, prices, payments or other customers', async () => {
  const { service, a } = await staffWorld();
  const view = await service.getForStaff('u-staff-a', a.id);
  assert.deepEqual(view.customer, { name: 'سارة', phone: '+966500000001' });
  assert.equal(view.serviceNameAr, 'مساج');
  const json = JSON.stringify(await service.listForStaff('u-staff-a'));
  assert.ok(!/customerId|staffId|pricing|totalPayable|price|paymentStatus|paidAmount|cust-alice|منى|sara@example/.test(json), json);
});

await check('admin identity: list/details include customer name, email and phone; missing phone -> null; missing account -> null', async () => {
  const { db, service, a, b } = await staffWorld();
  assert.deepEqual((await service.get(a.id)).customer, { name: 'سارة', email: 'sara@example.test', phone: '+966500000001' });
  const list = await service.list({});
  assert.deepEqual(list.find((x) => x.id === b.id)!.customer, { name: 'منى', email: 'mona@example.test', phone: null });
  db.tables.user = db.tables.user!.filter((u) => u.id !== 'cust-alice');
  const orphan = await service.get(a.id);
  assert.equal(orphan.customer, null);
  assert.equal(orphan.customerId, 'cust-alice');
});

await check('identity privacy: customer and staff booking views never include customer email or the admin contact object', async () => {
  const { service, a } = await staffWorld();
  for (const v of [await service.getOwn(alice.id, a.id), ...(await service.listOwn(alice.id))]) {
    assert.ok(!('customer' in v), 'no customer object in the customer view');
    assert.ok(!/sara@example|mona@example|email/.test(JSON.stringify(v)));
  }
  const staffView = await service.getForStaff('u-staff-a', a.id);
  assert.deepEqual(Object.keys(staffView.customer).sort(), ['name', 'phone']);
  assert.ok(!/email/.test(JSON.stringify(await service.listForStaff('u-staff-a'))));
});

await check('allowed: CONFIRMED -> COMPLETED / NO_SHOW after the start; audited as staff; completion notifies the customer', async () => {
  const { db, service, a, b, sent } = await staffWorld();
  await service.updateStatus(admin, a.id, 'CONFIRMED', undefined, NOW);
  await service.updateStatus(admin, b.id, 'CONFIRMED', undefined, NOW);
  sent.length = 0;
  const before = db.tables.notification!.length;
  assert.equal((await service.updateStatusAsStaff(staffA, a.id, 'COMPLETED', AFTER_START)).status, 'COMPLETED');
  assert.equal((await service.updateStatusAsStaff(staffB, b.id, 'NO_SHOW', AFTER_START)).status, 'NO_SHOW');
  const audit = db.tables.auditLog!.filter((x) => x.action === 'BOOKING_STATUS_CHANGED' && x.after?.byStaff);
  assert.deepEqual(audit.map((x) => [x.actorUserId, x.after.status]), [['u-staff-a', 'COMPLETED'], ['u-staff-b', 'NO_SHOW']]);
  const added = db.tables.notification!.slice(before);
  assert.deepEqual(added.map((n) => [n.userId, n.type]), [['cust-alice', 'CUSTOMER_BOOKING_COMPLETED']], 'NO_SHOW is not notified');
  assert.deepEqual(sent, ['BOOKING_COMPLETED']);
});

await check('rejected: PENDING, before the start, final statuses, and CANCELLED/CONFIRMED targets', async () => {
  const { db, service, a } = await staffWorld();
  await rejects(service.updateStatusAsStaff(staffA, a.id, 'COMPLETED', AFTER_START), 'BOOKING_INVALID_TRANSITION', 409); // PENDING
  await service.updateStatus(admin, a.id, 'CONFIRMED', undefined, NOW);
  await rejects(service.updateStatusAsStaff(staffA, a.id, 'COMPLETED', NOW), 'BOOKING_INVALID_TRANSITION', 409); // not started
  for (const to of ['CANCELLED', 'CONFIRMED', 'PENDING'] as const) {
    await rejects(service.updateStatusAsStaff(staffA, a.id, to, AFTER_START), 'BOOKING_INVALID_TRANSITION', 409);
  }
  await service.updateStatusAsStaff(staffA, a.id, 'COMPLETED', AFTER_START);
  await rejects(service.updateStatusAsStaff(staffA, a.id, 'NO_SHOW', AFTER_START), 'BOOKING_INVALID_TRANSITION', 409); // final
  assert.equal(db.tables.booking!.find((x) => x.id === a.id)!.status, 'COMPLETED');
  const v = appValidationPipe;
  const meta = { type: 'body' as const, metatype: UpdateStaffBookingStatusDto };
  for (const status of ['CANCELLED', 'CONFIRMED', 'PENDING', 'completed']) {
    await assert.rejects(Promise.resolve().then(() => v.transform({ status }, meta)), status);
  }
  await assert.rejects(Promise.resolve().then(() => v.transform({ status: 'COMPLETED', staffId: 'st-b' }, meta)), 'no extra fields');
});

await check('concurrency: admin cancels while staff completes -> exactly one wins; staff never overrides a changed status', async () => {
  const { db, service, a } = await staffWorld();
  await service.updateStatus(admin, a.id, 'CONFIRMED', undefined, NOW);
  const results = await Promise.allSettled([
    service.updateStatusAsStaff(staffA, a.id, 'COMPLETED', AFTER_START),
    service.updateStatus(admin, a.id, 'CANCELLED', 'إغلاق', AFTER_START),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const final = db.tables.booking!.find((x) => x.id === a.id)!.status;
  assert.ok(final === 'COMPLETED' || final === 'CANCELLED');
  assert.equal(db.tables.auditLog!.filter((x) => x.action === 'BOOKING_STATUS_CHANGED' && x.entityId === a.id).length, 2, 'confirm + one winner');
});

await check('routes: staff bookings are STAFF-only and not public; admin and customer booking routes unchanged', () => {
  const r = new Reflector();
  const roles = (cls: { prototype: object }, h: string) =>
    r.getAllAndOverride(ROLES_KEY, [(cls.prototype as unknown as Record<string, () => void>)[h]!, cls as never]);
  for (const h of ['list', 'get', 'updateStatus']) {
    assert.deepEqual(roles(StaffBookingsController, h), ['STAFF']);
    assert.ok(!r.get(IS_PUBLIC_KEY, (StaffBookingsController.prototype as unknown as Record<string, () => void>)[h]!));
  }
  assert.deepEqual(roles(BookingsController, 'create'), ['CLIENT']);
  for (const h of ['list', 'get', 'updateStatus']) assert.deepEqual(roles(BookingsController, h), ['ADMIN']);
  for (const h of ['list', 'get', 'cancel']) assert.deepEqual(roles(MyBookingsController, h), ['CLIENT']);
});

console.log(`\n${passed} checks passed`);
