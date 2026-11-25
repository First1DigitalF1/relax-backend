/**
 * W2-F2 reviews on the in-memory FakePrisma: eligibility (COMPLETED + PAID, own booking, one per booking), 7-day edit
 * window, moderation with rating-cache recompute, audit, public first-name-only list, concurrency and validation.
 * No database, no network, no file writes.
 *   npx tsx scripts/reviews.test.ts
 *
 * Only fully verified on real PostgreSQL (not here): the reviews_rating_range / reviews_comment_length CHECK
 * constraints, the unique booking_id index (P2002 path) and the SELECT ... FOR UPDATE row locks. This fake serializes
 * transactions to model the row locks.
 */
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { Reflector } from '@nestjs/core';
import { AuditService } from '../src/audit/audit.service.js';
import { IS_PUBLIC_KEY, ROLES_KEY, type AuthUser } from '../src/auth/auth.decorators.js';
import { appValidationPipe } from '../src/common/validation.js';
import { Prisma } from '../src/generated/prisma/client.js';
import { CreateReviewDto, ModerateReviewDto, UpdateReviewDto } from '../src/reviews/dto/review.dto.js';
import { publicFirstName, ratingSummary } from '../src/reviews/review-rules.js';
import { MyReviewsController, PublicReviewsController, ReviewsController } from '../src/reviews/reviews.controller.js';
import { ReviewsService } from '../src/reviews/reviews.service.js';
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
/** FakePrisma + bookings/reviews; booking and service row locks; transactions serialized like PostgreSQL row locks. */
class ReviewsFake extends FakePrisma {
  override booking: Model;
  review: Model;
  locks: string[] = [];
  private queue: Promise<unknown> = Promise.resolve();
  constructor() {
    super();
    const model = (t: string, p: string) => (this as unknown as { model: (t: string, p: string) => Model }).model(t, p);
    Object.assign(this.tables, { booking: [], review: [] });
    this.booking = model('booking', 'bk');
    this.review = model('review', 'rev');
  }
  override async $queryRaw(strings: TemplateStringsArray, ...values: unknown[]) {
    const sql = strings.join('?');
    const m = /FROM (bookings|services) WHERE id = \? FOR UPDATE/.exec(sql);
    if (m) {
      this.locks.push(`${m[1]}:${String(values[0])}`);
      const table = m[1] === 'bookings' ? 'booking' : 'service';
      return this.tables[table]!.some((r) => r.id === values[0]) ? [{ id: values[0] }] : [];
    }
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
const alice: AuthUser = { id: 'cust-alice', role: 'CLIENT' };
const bob: AuthUser = { id: 'cust-bob', role: 'CLIENT' };
const admin: AuthUser = { id: 'adm', role: 'ADMIN' };
const admin2: AuthUser = { id: 'adm-2', role: 'ADMIN' };
/** The fake stamps createdAt with the real clock (like the database default), so "now" is the real time too. */
const NOW = new Date();
const DAY = 24 * 60 * 60 * 1000;

function world() {
  const db = new ReviewsFake();
  db.tables.user!.push(
    { id: 'cust-alice', name: 'نورة عبدالله القحطاني', email: 'noura@example.test', phone: '+966500000001', role: 'CLIENT', active: true },
    { id: 'cust-bob', name: 'سارة', email: 'sara@example.test', phone: null, role: 'CLIENT', active: true },
  );
  db.tables.service!.push(
    { id: 'srv', nameAr: 'مساج', rating: D(4.9), reviewsCount: 920 }, // mock-seeded values
    { id: 'srv-2', nameAr: 'حمام مغربي', rating: D(0), reviewsCount: 0 },
  );
  const booking = (id: string, over: Record<string, unknown> = {}) => ({
    id, customerId: 'cust-alice', serviceId: 'srv', staffId: 'st-a', status: 'COMPLETED', paymentStatus: 'PAID',
    totalPayable: D(400.5), paidAmount: D(400.5), createdAt: new Date(), updatedAt: new Date(), ...over,
  });
  db.tables.booking!.push(
    booking('bk-1'),
    booking('bk-2'),
    booking('bk-3', { serviceId: 'srv-2' }),
    booking('bk-unpaid', { paymentStatus: 'UNPAID', paidAmount: D(0) }),
    booking('bk-partial', { paymentStatus: 'PARTIALLY_PAID', paidAmount: D(100) }),
    booking('bk-confirmed', { status: 'CONFIRMED' }),
    booking('bk-pending', { status: 'PENDING', paymentStatus: 'UNPAID' }),
    booking('bk-cancelled', { status: 'CANCELLED' }),
    booking('bk-bob', { customerId: 'cust-bob' }),
    booking('bk-bob-2', { customerId: 'cust-bob' }),
  );
  const reviews = new ReviewsService(db as never, new AuditService(db as never));
  return { db, reviews };
}
const create = (rating: number, comment?: string) => Object.assign(new CreateReviewDto(), { rating, comment });
const edit = (over: Partial<UpdateReviewDto>) => Object.assign(new UpdateReviewDto(), over);
const svc = (w: ReturnType<typeof world>, id = 'srv') => w.db.tables.service!.find((s) => s.id === id)!;
const audits = (w: ReturnType<typeof world>) => w.db.tables.auditLog!.filter((a) => String(a.action).startsWith('REVIEW_'));

// ───────────── Create (a–d) ─────────────

await check('a. create on a COMPLETED + PAID own booking: PENDING, service from the booking, cache untouched', async () => {
  const w = world();
  const r = await w.reviews.create(alice, 'bk-1', create(5, '  تجربة رائعة  '), NOW);
  assert.equal(r.status, 'PENDING');
  assert.equal(r.rating, 5);
  assert.equal(r.comment, 'تجربة رائعة');
  assert.equal(r.serviceId, 'srv');
  assert.equal(r.editable, true);
  assert.ok(w.db.locks.includes('bookings:bk-1'), 'booking row locked');
  assert.equal(svc(w).reviewsCount, 920, 'creating a PENDING review never touches the cache');
  assert.equal(audits(w).length, 0, 'only moderation is audited');
  const noComment = await w.reviews.create(alice, 'bk-2', create(4, '   '), NOW);
  assert.equal(noComment.comment, null, 'comment optional; blank stored as null');
});

await check('b. create on an unpaid / partially paid booking fails (REVIEW_BOOKING_NOT_PAID, 409)', async () => {
  const w = world();
  await rejects(w.reviews.create(alice, 'bk-unpaid', create(5), NOW), 'REVIEW_BOOKING_NOT_PAID', 409);
  await rejects(w.reviews.create(alice, 'bk-partial', create(5), NOW), 'REVIEW_BOOKING_NOT_PAID', 409);
  assert.equal(w.db.tables.review!.length, 0);
});

await check('c. create on a non-completed booking fails (REVIEW_BOOKING_NOT_COMPLETED); another customer\'s or missing booking is 404', async () => {
  const w = world();
  for (const id of ['bk-confirmed', 'bk-pending', 'bk-cancelled']) {
    await rejects(w.reviews.create(alice, id, create(5), NOW), 'REVIEW_BOOKING_NOT_COMPLETED', 409);
  }
  await rejects(w.reviews.create(alice, 'bk-bob', create(5), NOW), 'BOOKING_NOT_FOUND', 404);
  await rejects(w.reviews.create(alice, 'bk-missing', create(5), NOW), 'BOOKING_NOT_FOUND', 404);
  assert.equal(w.db.tables.review!.length, 0);
});

await check('d. second review on the same booking fails, also when both are sent at once (REVIEW_ALREADY_EXISTS)', async () => {
  const w = world();
  await w.reviews.create(alice, 'bk-1', create(5), NOW);
  await rejects(w.reviews.create(alice, 'bk-1', create(1), NOW), 'REVIEW_ALREADY_EXISTS', 409);
  const both = await Promise.allSettled([w.reviews.create(bob, 'bk-bob', create(5), NOW), w.reviews.create(bob, 'bk-bob', create(3), NOW)]);
  assert.equal(both.filter((s) => s.status === 'fulfilled').length, 1);
  assert.equal(w.db.tables.review!.filter((r) => r.bookingId === 'bk-bob').length, 1);
});

// ───────────── Edit (e–g) ─────────────

await check('e. edit within 7 days: rating and comment change, status stays PENDING, cache untouched', async () => {
  const w = world();
  const r = await w.reviews.create(alice, 'bk-1', create(3, 'جيد'), NOW);
  w.db.tables.review!.find((x) => x.id === r.id)!.createdAt = new Date(NOW.getTime() - 6 * DAY);
  const e1 = await w.reviews.update(alice, r.id, edit({ rating: 4 }), NOW);
  assert.equal(e1.rating, 4);
  assert.equal(e1.comment, 'جيد', 'comment kept when not sent');
  const e2 = await w.reviews.update(alice, r.id, edit({ comment: '' }), NOW);
  assert.equal(e2.comment, null, 'empty comment clears it');
  assert.equal(e2.status, 'PENDING');
  assert.equal(svc(w).reviewsCount, 920);
  await rejects(w.reviews.update(alice, r.id, edit({}), NOW), 'VALIDATION_FAILED', 400);
  await rejects(w.reviews.update(bob, r.id, edit({ rating: 1 }), NOW), 'REVIEW_NOT_FOUND', 404);
  await rejects(w.reviews.update(alice, 'rev-missing', edit({ rating: 1 }), NOW), 'REVIEW_NOT_FOUND', 404);
});

await check('f. edit after 7 days fails (REVIEW_EDIT_WINDOW_CLOSED); editable flag turns false', async () => {
  const w = world();
  const created = new Date(NOW.getTime() - 7 * DAY - 1000);
  const r = await w.reviews.create(alice, 'bk-1', create(3), NOW);
  w.db.tables.review!.find((x) => x.id === r.id)!.createdAt = created;
  await rejects(w.reviews.update(alice, r.id, edit({ rating: 5 }), NOW), 'REVIEW_EDIT_WINDOW_CLOSED', 409);
  assert.equal(w.db.tables.review!.find((x) => x.id === r.id)!.rating, 3);
  assert.equal((await w.reviews.listMine(alice, NOW))[0]!.editable, false);
});

await check('g. edit of a PUBLISHED review fails (REVIEW_NOT_EDITABLE)', async () => {
  const w = world();
  const r = await w.reviews.create(alice, 'bk-1', create(4), NOW);
  await w.reviews.moderate(admin, r.id, 'PUBLISHED', NOW);
  await rejects(w.reviews.update(alice, r.id, edit({ rating: 1 }), NOW), 'REVIEW_NOT_EDITABLE', 409);
  assert.equal(w.db.tables.review!.find((x) => x.id === r.id)!.rating, 4);
  assert.equal((await w.reviews.listMine(alice, NOW))[0]!.editable, false);
});

await check('g2. editing a HIDDEN review within 7 days sends it back to PENDING (moderation cleared); cache unchanged', async () => {
  const w = world();
  const kept = await w.reviews.create(bob, 'bk-bob', create(5), NOW);
  await w.reviews.moderate(admin, kept.id, 'PUBLISHED', NOW);
  const h = await w.reviews.create(alice, 'bk-1', create(1, 'سيئة'), NOW);
  await w.reviews.moderate(admin, h.id, 'HIDDEN', NOW);
  const hidden = w.db.tables.review!.find((x) => x.id === h.id)!;
  assert.equal(hidden.status, 'HIDDEN');
  assert.ok(hidden.moderatedAt instanceof Date && hidden.moderatedByUserId === 'adm');
  const cacheBefore = { rating: svc(w).rating.toString(), reviewsCount: svc(w).reviewsCount };
  const auditsBefore = audits(w).length;
  const e = await w.reviews.update(alice, h.id, edit({ rating: 3, comment: 'تم التوضيح' }), NOW);
  assert.equal(e.status, 'PENDING');
  assert.equal(e.rating, 3);
  assert.equal(e.editable, true);
  const row = w.db.tables.review!.find((x) => x.id === h.id)!;
  assert.equal(row.moderatedAt, null);
  assert.equal(row.moderatedByUserId, null);
  assert.deepEqual({ rating: svc(w).rating.toString(), reviewsCount: svc(w).reviewsCount }, cacheBefore, 'cache unchanged');
  assert.deepEqual(cacheBefore, { rating: '5', reviewsCount: 1 });
  assert.equal(audits(w).length, auditsBefore, 'a customer edit is not a moderation event');
  // Re-moderation works from PENDING again; a PENDING edit keeps it PENDING.
  await w.reviews.update(alice, h.id, edit({ rating: 4 }), NOW);
  assert.equal(w.db.tables.review!.find((x) => x.id === h.id)!.status, 'PENDING');
  await w.reviews.moderate(admin, h.id, 'PUBLISHED', NOW);
  assert.equal(svc(w).reviewsCount, 2);
  assert.equal(svc(w).rating.toString(), '4.5');
  // Still owner-only and 7 days only for hidden reviews.
  const h2 = await w.reviews.create(alice, 'bk-2', create(2), NOW);
  await w.reviews.moderate(admin, h2.id, 'HIDDEN', NOW);
  await rejects(w.reviews.update(bob, h2.id, edit({ rating: 5 }), NOW), 'REVIEW_NOT_FOUND', 404);
  w.db.tables.review!.find((x) => x.id === h2.id)!.createdAt = new Date(NOW.getTime() - 8 * DAY);
  await rejects(w.reviews.update(alice, h2.id, edit({ rating: 5 }), NOW), 'REVIEW_EDIT_WINDOW_CLOSED', 409);
  assert.equal(w.db.tables.review!.find((x) => x.id === h2.id)!.status, 'HIDDEN');
});

// ───────────── Moderation and cache (h–i) ─────────────

await check('h. admin publish recomputes service rating and count from PUBLISHED reviews (seeded mock values replaced); audited', async () => {
  const w = world();
  const r1 = await w.reviews.create(alice, 'bk-1', create(5), NOW);
  const r2 = await w.reviews.create(alice, 'bk-2', create(4), NOW);
  const r3 = await w.reviews.create(bob, 'bk-bob', create(4), NOW);
  const p1 = await w.reviews.moderate(admin, r1.id, 'PUBLISHED', NOW);
  assert.equal(p1.status, 'PUBLISHED');
  assert.equal(p1.moderatedByUserId, 'adm');
  assert.equal(p1.customerName, 'نورة عبدالله القحطاني', 'admin sees the full name');
  assert.equal(svc(w).rating.toString(), '5');
  assert.equal(svc(w).reviewsCount, 1);
  await w.reviews.moderate(admin, r2.id, 'PUBLISHED', NOW);
  await w.reviews.moderate(admin, r3.id, 'PUBLISHED', NOW);
  assert.equal(svc(w).rating.toString(), '4.33', '13/3 rounded half-up to 2 decimals');
  assert.equal(svc(w).reviewsCount, 3);
  assert.ok(w.db.locks.includes('services:srv'), 'service row locked');
  assert.equal(svc(w, 'srv-2').reviewsCount, 0, 'other services untouched');
  const a = audits(w);
  assert.equal(a.length, 3);
  assert.ok(a.every((x) => x.action === 'REVIEW_PUBLISHED' && x.entityType === 'REVIEW' && x.actorUserId === 'adm'));
  assert.deepEqual((a[0]!.before as { status: string }), { status: 'PENDING' });
  assert.ok(!JSON.stringify(a).includes('noura@example.test'));
});

await check('i. admin hide recomputes and reduces the count; republish restores it; same-status change conflicts', async () => {
  const w = world();
  const r1 = await w.reviews.create(alice, 'bk-1', create(5), NOW);
  const r2 = await w.reviews.create(alice, 'bk-2', create(2), NOW);
  await w.reviews.moderate(admin, r1.id, 'PUBLISHED', NOW);
  await w.reviews.moderate(admin, r2.id, 'PUBLISHED', NOW);
  assert.equal(svc(w).rating.toString(), '3.5');
  await w.reviews.moderate(admin, r2.id, 'HIDDEN', NOW);
  assert.equal(svc(w).rating.toString(), '5');
  assert.equal(svc(w).reviewsCount, 1);
  await w.reviews.moderate(admin, r1.id, 'HIDDEN', NOW);
  assert.equal(svc(w).rating.toString(), '0');
  assert.equal(svc(w).reviewsCount, 0);
  await rejects(w.reviews.moderate(admin, r1.id, 'HIDDEN', NOW), 'REVIEW_INVALID_TRANSITION', 409);
  await w.reviews.moderate(admin, r1.id, 'PUBLISHED', NOW);
  assert.equal(svc(w).reviewsCount, 1);
  await rejects(w.reviews.moderate(admin, 'rev-missing', 'PUBLISHED', NOW), 'REVIEW_NOT_FOUND', 404);
  assert.deepEqual(audits(w).map((a) => a.action), ['REVIEW_PUBLISHED', 'REVIEW_PUBLISHED', 'REVIEW_HIDDEN', 'REVIEW_HIDDEN', 'REVIEW_PUBLISHED']);
  // Hiding a PENDING review is allowed and leaves the cache as computed from the published ones.
  const r3 = await w.reviews.create(bob, 'bk-bob', create(1), NOW);
  await w.reviews.moderate(admin, r3.id, 'HIDDEN', NOW);
  assert.equal(svc(w).reviewsCount, 1);
});

// ───────────── Public (j) ─────────────

await check('j. public list: PUBLISHED only, first name only, no customer/booking ids; filter by service', async () => {
  const w = world();
  const r1 = await w.reviews.create(alice, 'bk-1', create(5, 'ممتازة'), NOW);
  await w.reviews.create(alice, 'bk-2', create(1, 'pending text'), NOW);
  const r3 = await w.reviews.create(bob, 'bk-bob', create(3, 'hidden text'), NOW);
  const r4 = await w.reviews.create(alice, 'bk-3', create(4), NOW);
  await w.reviews.moderate(admin, r1.id, 'PUBLISHED', NOW);
  await w.reviews.moderate(admin, r3.id, 'HIDDEN', NOW);
  await w.reviews.moderate(admin, r4.id, 'PUBLISHED', NOW);
  const all = await w.reviews.listPublic({});
  assert.deepEqual(all.map((r) => r.id).sort(), [r1.id, r4.id].sort());
  const json = JSON.stringify(all);
  for (const leak of ['pending text', 'hidden text', 'عبدالله', 'القحطاني', 'cust-alice', 'bk-1', 'noura@', '+9665']) assert.ok(!json.includes(leak), leak);
  assert.ok(all.every((r) => r.customerFirstName === 'نورة'));
  assert.deepEqual(Object.keys(all[0]!).sort(), ['comment', 'createdAt', 'customerFirstName', 'id', 'rating', 'serviceId', 'serviceNameAr']);
  const onlySrv2 = await w.reviews.listPublic({ serviceId: 'srv-2' });
  assert.deepEqual(onlySrv2.map((r) => r.id), [r4.id]);
  assert.equal(onlySrv2[0]!.serviceNameAr, 'حمام مغربي');
  assert.equal(publicFirstName('  '), 'عميلة');
  assert.equal(publicFirstName(null), 'عميلة');
});

// ───────────── Concurrency (k) ─────────────

await check('k. two admins publish the same review at once: one wins, the other conflicts; cache and audit consistent', async () => {
  const w = world();
  const r = await w.reviews.create(alice, 'bk-1', create(5), NOW);
  const both = await Promise.allSettled([w.reviews.moderate(admin, r.id, 'PUBLISHED', NOW), w.reviews.moderate(admin2, r.id, 'PUBLISHED', NOW)]);
  assert.equal(both.filter((s) => s.status === 'fulfilled').length, 1);
  const failed = both.find((s) => s.status === 'rejected') as PromiseRejectedResult;
  assert.equal((failed.reason as { getResponse: () => { error: { code: string } } }).getResponse().error.code, 'REVIEW_INVALID_TRANSITION');
  assert.equal(svc(w).reviewsCount, 1);
  assert.equal(svc(w).rating.toString(), '5');
  assert.equal(audits(w).length, 1);
});

await check('k2. publishing different reviews of one service concurrently: the recomputed cache counts all of them', async () => {
  const w = world();
  const ids = [
    (await w.reviews.create(alice, 'bk-1', create(5), NOW)).id,
    (await w.reviews.create(alice, 'bk-2', create(3), NOW)).id,
    (await w.reviews.create(bob, 'bk-bob', create(4), NOW)).id,
    (await w.reviews.create(bob, 'bk-bob-2', create(1), NOW)).id,
  ];
  await Promise.all(ids.map((id, i) => w.reviews.moderate(i % 2 ? admin : admin2, id, 'PUBLISHED', NOW)));
  assert.equal(svc(w).reviewsCount, 4);
  assert.equal(svc(w).rating.toString(), '3.25');
});

// ───────────── Rules, validation, routes ─────────────

await check('cache rule: average rounded half-up to 2 decimals; empty set is 0 / 0', () => {
  assert.equal(ratingSummary([]).rating.toString(), '0');
  assert.equal(ratingSummary([]).reviewsCount, 0);
  assert.equal(ratingSummary([5, 4, 4]).rating.toString(), '4.33');
  assert.equal(ratingSummary([5, 5, 4]).rating.toString(), '4.67');
  assert.equal(ratingSummary([1, 2]).rating.toString(), '1.5');
});

await check('request validation: rating integer 1..5 required, comment <= 1000, moderation only PUBLISHED / HIDDEN, no extra fields', async () => {
  const run = (metatype: unknown, v: unknown) => Promise.resolve().then(() => appValidationPipe.transform(v, { type: 'body', metatype: metatype as never }));
  for (const bad of [{}, { rating: 0 }, { rating: 6 }, { rating: 4.5 }, { rating: '5' }, { rating: 5, comment: 'x'.repeat(1001) }, { rating: 5, serviceId: 'srv' }, { rating: 5, status: 'PUBLISHED' }]) {
    await assert.rejects(run(CreateReviewDto, bad), JSON.stringify(bad).slice(0, 60));
  }
  await run(CreateReviewDto, { rating: 1 });
  await run(CreateReviewDto, { rating: 5, comment: 'x'.repeat(1000) });
  for (const bad of [{ rating: 0 }, { comment: 'x'.repeat(1001) }, { status: 'PUBLISHED' }]) await assert.rejects(run(UpdateReviewDto, bad));
  for (const bad of [{}, { status: 'PENDING' }, { status: 'DELETED' }]) await assert.rejects(run(ModerateReviewDto, bad));
  await run(ModerateReviewDto, { status: 'HIDDEN' });
});

await check('routes: customer routes CLIENT-only, moderation ADMIN-only, public list is @Public', () => {
  const r = new Reflector();
  const meta = (cls: { prototype: object }, h: string, key: string) =>
    r.getAllAndOverride(key, [(cls.prototype as unknown as Record<string, () => void>)[h]!, cls as never]);
  for (const h of ['create', 'update', 'listMine']) {
    assert.deepEqual(meta(MyReviewsController, h, ROLES_KEY), ['CLIENT']);
    assert.ok(!meta(MyReviewsController, h, IS_PUBLIC_KEY));
  }
  for (const h of ['list', 'moderate']) {
    assert.deepEqual(meta(ReviewsController, h, ROLES_KEY), ['ADMIN']);
    assert.ok(!meta(ReviewsController, h, IS_PUBLIC_KEY));
  }
  assert.equal(meta(PublicReviewsController, 'list', IS_PUBLIC_KEY), true);
});

console.log(`\n${passed} checks passed`);
