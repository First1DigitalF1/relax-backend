/**
 * Unit checks for the P1 pricing engine (src/pricing/pricing-engine.ts): pure functions only.
 * No database, no Prisma client connection, no network, no file writes.
 *   npx tsx scripts/pricing-engine.test.ts
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  calculateDiscountAmount,
  calculateFixedDiscount,
  calculateOrderPricing,
  calculatePercentageDiscount,
  evaluateAutomaticDiscountEligibility,
  MAX_MONEY_SAR,
  MAX_ORDER_AMOUNT_SAR,
  evaluateCouponEligibility,
  selectDiscount,
  validateAutomaticDiscount,
  validateCouponDefinition,
  validateDiscountRule,
  validateMoney,
  validateVatRate,
  vatFromInclusiveGross,
  type AutomaticDiscountDefinition,
  type CouponDefinition,
  type PricingBreakdown,
  type PricingInput,
} from '../src/pricing/pricing-engine.js';

let passed = 0;
function check(name: string, fn: () => void): void {
  fn();
  passed++;
  console.log(`  ok  ${name}`);
}

const AT = new Date('2026-12-01T12:00:00.000Z');
const noUsage = { totalRedemptions: 0, customerRedemptions: 0 };
const coupon = (over: Partial<CouponDefinition> = {}): CouponDefinition => ({
  code: 'RELAX20', rule: { kind: 'PERCENTAGE', value: 20 }, active: true, ...over,
});
const auto = (over: Partial<AutomaticDiscountDefinition> = {}): AutomaticDiscountDefinition => ({
  id: 'auto-1', rule: { kind: 'FIXED', value: 30 }, active: true, ...over,
});
const baseInput = (over: Partial<PricingInput> = {}): PricingInput => ({
  evaluatedAt: AT,
  vatRate: 0.15,
  discountable: { amount: 460, taxable: true },
  discountTaxTreatment: 'REDUCES_TAXABLE_BASE',
  ...over,
});
function priced(input: PricingInput): PricingBreakdown {
  const r = calculateOrderPricing(input);
  assert.ok(r.ok, `expected ok, got ${JSON.stringify(!r.ok && r.issues)}`);
  return r.breakdown;
}
const codes = (issues: { code: string }[]) => issues.map((i) => i.code);

// ───────────── Money and rounding ─────────────

check('money: integers and 2-decimal SAR amounts are valid', () => {
  for (const v of [0, 1, 250, 99.99, 0.01, 172.5, 100_000, 99_999.99]) assert.deepEqual(validateMoney(v, 'm'), [], String(v));
});
check('individual price limit: exactly 100,000 SAR accepted; 100,000.01 rejected (prices and discount definitions)', () => {
  assert.equal(MAX_MONEY_SAR, 100_000);
  assert.deepEqual(validateMoney(100_000, 'm'), []);
  assert.deepEqual(codes(validateMoney(100_000.01, 'm')), ['TOO_LARGE']);
  assert.deepEqual(validateDiscountRule({ kind: 'FIXED', value: 100_000 }, 'r'), []);
  assert.deepEqual(codes(validateDiscountRule({ kind: 'FIXED', value: 100_000.01 }, 'r')), ['TOO_LARGE']);
  assert.deepEqual(codes(validateCouponDefinition(coupon({ maxDiscountAmount: 100_000.01 }))), ['TOO_LARGE']);
  assert.throws(() => calculateFixedDiscount(500_000, 100_000.01), RangeError);
});
check('aggregated order amounts may exceed 100,000 SAR (finite, 2 decimals, up to the Decimal(12,2) maximum)', () => {
  assert.equal(MAX_ORDER_AMOUNT_SAR, 9_999_999_999.99);
  assert.deepEqual(validateMoney(250_000.5, 'm', { max: MAX_ORDER_AMOUNT_SAR }), []);
  assert.deepEqual(codes(validateMoney(10_000_000_000, 'm', { max: MAX_ORDER_AMOUNT_SAR })), ['TOO_LARGE']);
  assert.deepEqual(codes(validateMoney(250_000.555, 'm', { max: MAX_ORDER_AMOUNT_SAR })), ['TOO_MANY_DECIMALS']);
  const big = priced(baseInput({ discountable: { amount: 230_000, taxable: true }, deliveryFee: { amount: 115_000, taxable: true } }));
  assert.equal(big.discountableAmount, 230_000);
  assert.equal(big.taxableGrossAmount, 345_000);
  assert.equal(big.vatAmount, 45_000); // 345,000 × 0.15 / 1.15
  assert.equal(big.totalPayable, 345_000);
  assert.equal(calculatePercentageDiscount(250_000, 10), 25_000);
  assert.equal(vatFromInclusiveGross(1_150_000, 0.15), 150_000);
  const tooBig = calculateOrderPricing(baseInput({ discountable: { amount: Number.POSITIVE_INFINITY, taxable: true } }));
  assert.ok(!tooBig.ok && tooBig.issues.some((i) => i.code === 'NOT_A_FINITE_NUMBER'));
});
check('above 100,000: fixed discount stays capped at the eligible amount; VAT and total stay correct', () => {
  const capped = priced(baseInput({ discountable: { amount: 150_000, taxable: true }, manualDiscount: { rule: { kind: 'FIXED', value: 100_000 } } }));
  assert.equal(capped.discountAmount, 100_000);
  assert.equal(capped.discountableNetAmount, 50_000);
  assert.equal(calculateFixedDiscount(99_999.99, 100_000), 99_999.99);
  const withCoupon = priced(baseInput({
    discountable: { amount: 200_000, taxable: true },
    deliveryFee: { amount: 50, taxable: false },
    coupon: { definition: coupon({ rule: { kind: 'PERCENTAGE', value: 20 }, maxDiscountAmount: 30_000 }), usage: noUsage },
  }));
  assert.equal(withCoupon.discountAmount, 30_000, '20% = 40,000, capped at maxDiscountAmount 30,000');
  assert.equal(withCoupon.discountableNetAmount, 170_000);
  assert.equal(withCoupon.taxableGrossAmount, 170_000);
  assert.equal(withCoupon.vatAmount, 22_173.91); // 170,000 × 0.15 / 1.15 = 22,173.913...
  assert.equal(withCoupon.nonTaxableAmount, 50);
  assert.equal(withCoupon.totalPayable, 170_050);
});
check('money: negative, non-finite, non-number, too many decimals and excessive amounts are rejected', () => {
  assert.deepEqual(codes(validateMoney(-0.01, 'm')), ['NEGATIVE']);
  assert.deepEqual(codes(validateMoney(Number.NaN, 'm')), ['NOT_A_FINITE_NUMBER']);
  assert.deepEqual(codes(validateMoney(Number.POSITIVE_INFINITY, 'm')), ['NOT_A_FINITE_NUMBER']);
  assert.deepEqual(codes(validateMoney('10', 'm')), ['NOT_A_FINITE_NUMBER']);
  assert.deepEqual(codes(validateMoney(1.005, 'm')), ['TOO_MANY_DECIMALS']);
  assert.deepEqual(codes(validateMoney(100_000.01, 'm')), ['TOO_LARGE']);
  assert.deepEqual(codes(validateMoney(0, 'm', { positive: true })), ['NOT_POSITIVE']);
});
check('rounding: half-up to halalas at the 0.005 boundary', () => {
  assert.equal(calculatePercentageDiscount(0.1, 5), 0.01); // 0.005 -> 0.01
  assert.equal(calculatePercentageDiscount(0.09, 5), 0); // 0.0045 -> 0.00
  assert.equal(calculatePercentageDiscount(99.99, 15), 15); // 14.9985 -> 15.00
  assert.equal(calculatePercentageDiscount(33.33, 33.33), 11.11); // 11.108889 -> 11.11
});
check('floating point: 0.1 + 0.2 style sums are exact (Decimal), no 0.30000000000000004', () => {
  const b = priced(baseInput({ discountable: { amount: 0.1, taxable: false }, deliveryFee: { amount: 0.2, taxable: false } }));
  assert.equal(b.totalPayable, 0.3);
  assert.equal(calculateFixedDiscount(0.3, 0.1), 0.1);
  assert.equal(priced(baseInput({ discountable: { amount: 0.3, taxable: true }, manualDiscount: { rule: { kind: 'FIXED', value: 0.1 } } })).discountableNetAmount, 0.2);
});

// ───────────── Discounts ─────────────

check('percentage discount: 20% of 460 = 92', () => {
  assert.equal(calculatePercentageDiscount(460, 20), 92);
  assert.equal(calculateDiscountAmount({ kind: 'PERCENTAGE', value: 12.5 }, 199.99), 25); // 24.99875 -> 25.00
});
check('fixed discount: exact amount, capped at the eligible amount', () => {
  assert.equal(calculateFixedDiscount(460, 50), 50);
  assert.equal(calculateFixedDiscount(40, 50), 40);
  assert.equal(calculateFixedDiscount(0, 50), 0);
});
check('100% discount equals the eligible amount', () => {
  assert.equal(calculatePercentageDiscount(460.55, 100), 460.55);
  const b = priced(baseInput({ discountable: { amount: 460.55, taxable: true }, manualDiscount: { rule: { kind: 'PERCENTAGE', value: 100 } } }));
  assert.equal(b.discountableNetAmount, 0);
  assert.equal(b.vatAmount, 0);
});
check('maxDiscountAmount caps the computed discount', () => {
  assert.equal(calculateDiscountAmount({ kind: 'PERCENTAGE', value: 50 }, 1000, 100), 100);
  assert.equal(calculateDiscountAmount({ kind: 'PERCENTAGE', value: 5 }, 1000, 100), 50);
});
check('rules: percent > 100, zero, negative, non-finite and > 2 decimals are rejected', () => {
  assert.deepEqual(codes(validateDiscountRule({ kind: 'PERCENTAGE', value: 100.01 }, 'r')), ['PERCENT_ABOVE_100']);
  assert.deepEqual(codes(validateDiscountRule({ kind: 'PERCENTAGE', value: 0 }, 'r')), ['NOT_POSITIVE']);
  assert.deepEqual(codes(validateDiscountRule({ kind: 'PERCENTAGE', value: -5 }, 'r')), ['NOT_POSITIVE']);
  assert.deepEqual(codes(validateDiscountRule({ kind: 'PERCENTAGE', value: Number.NaN }, 'r')), ['NOT_A_FINITE_NUMBER']);
  assert.deepEqual(codes(validateDiscountRule({ kind: 'PERCENTAGE', value: 10.555 }, 'r')), ['TOO_MANY_DECIMALS']);
  assert.deepEqual(codes(validateDiscountRule({ kind: 'FIXED', value: 0 }, 'r')), ['NOT_POSITIVE']);
  assert.deepEqual(codes(validateDiscountRule({ kind: 'FIXED', value: -10 }, 'r')), ['NEGATIVE']);
  assert.deepEqual(codes(validateDiscountRule({ kind: 'BOGUS' as never, value: 10 }, 'r')), ['UNKNOWN_KIND']);
  assert.throws(() => calculatePercentageDiscount(100, 101), RangeError);
  assert.throws(() => calculateFixedDiscount(100, 0), RangeError);
  const r = calculateOrderPricing(baseInput({ manualDiscount: { rule: { kind: 'PERCENTAGE', value: 150 } } }));
  assert.equal(r.ok, false);
  assert.ok(!r.ok && r.issues.some((i) => i.field === 'manualDiscount.rule.value' && i.code === 'PERCENT_ABOVE_100'));
});
check('no discount: nothing supplied -> discount null, amount 0, total = discountable + delivery', () => {
  const b = priced(baseInput({ deliveryFee: { amount: 25, taxable: true } }));
  assert.equal(b.discount, null);
  assert.equal(b.discountAmount, 0);
  assert.equal(b.totalPayable, 485);
  assert.deepEqual(b.candidates, []);
});

// ───────────── Selection and precedence ─────────────

check('automatic only', () => {
  const b = priced(baseInput({ automaticDiscounts: [auto()] }));
  assert.equal(b.discount?.source, 'AUTOMATIC');
  assert.equal(b.discountAmount, 30);
});
check('coupon only', () => {
  const b = priced(baseInput({ coupon: { definition: coupon(), usage: noUsage } }));
  assert.equal(b.discount?.source, 'COUPON');
  assert.equal(b.discount?.reference, 'RELAX20');
  assert.equal(b.discountAmount, 92);
});
check('coupon and automatic both eligible: larger amount only (either direction), never summed', () => {
  const couponWins = priced(baseInput({ coupon: { definition: coupon(), usage: noUsage }, automaticDiscounts: [auto()] }));
  assert.equal(couponWins.discount?.source, 'COUPON');
  assert.equal(couponWins.discountAmount, 92);
  const autoWins = priced(baseInput({ coupon: { definition: coupon({ rule: { kind: 'FIXED', value: 10 } }), usage: noUsage }, automaticDiscounts: [auto({ rule: { kind: 'PERCENTAGE', value: 25 } })] }));
  assert.equal(autoWins.discount?.source, 'AUTOMATIC');
  assert.equal(autoWins.discountAmount, 115);
  for (const b of [couponWins, autoWins]) {
    assert.equal(b.candidates.filter((c) => c.eligible).length, 1);
    assert.equal(b.candidates.find((c) => !c.eligible)?.reason, 'NOT_SELECTED');
    assert.equal(b.totalPayable, 460 - b.discountAmount);
  }
});
check('tie: coupon beats automatic; among automatic discounts the first listed wins', () => {
  const tie = priced(baseInput({ coupon: { definition: coupon({ rule: { kind: 'FIXED', value: 30 } }), usage: noUsage }, automaticDiscounts: [auto()] }));
  assert.equal(tie.discount?.source, 'COUPON');
  assert.equal(tie.discountAmount, 30);
  const autos = priced(baseInput({ automaticDiscounts: [auto({ id: 'a' }), auto({ id: 'b' })] }));
  assert.equal(autos.discount?.reference, 'a');
  const larger = priced(baseInput({ automaticDiscounts: [auto({ id: 'a' }), auto({ id: 'b', rule: { kind: 'FIXED', value: 31 } })] }));
  assert.equal(larger.discount?.reference, 'b');
});
check('ineligible coupon does not defeat an eligible automatic discount', () => {
  const b = priced(baseInput({ coupon: { definition: coupon({ active: false }), usage: noUsage }, automaticDiscounts: [auto()] }));
  assert.equal(b.discount?.source, 'AUTOMATIC');
  assert.equal(b.candidates[0]?.reason, 'INACTIVE');
});
check('ineligible automatic discount does not defeat an eligible coupon', () => {
  const b = priced(baseInput({ coupon: { definition: coupon(), usage: noUsage }, automaticDiscounts: [auto({ endsAt: new Date('2026-11-01T00:00:00Z') })] }));
  assert.equal(b.discount?.source, 'COUPON');
  assert.equal(b.candidates.find((c) => c.source === 'AUTOMATIC')?.reason, 'EXPIRED');
});
check('manual discount is exclusive: coupon and automatic are superseded even when larger', () => {
  const b = priced(baseInput({
    manualDiscount: { rule: { kind: 'FIXED', value: 10 } },
    coupon: { definition: coupon(), usage: noUsage },
    automaticDiscounts: [auto({ rule: { kind: 'PERCENTAGE', value: 50 } })],
  }));
  assert.equal(b.discount?.source, 'MANUAL');
  assert.equal(b.discountAmount, 10);
  assert.deepEqual(b.candidates.filter((c) => c.source !== 'MANUAL').map((c) => c.reason), ['SUPERSEDED_BY_MANUAL', 'SUPERSEDED_BY_MANUAL']);
});
check('never sums: discount always equals exactly one candidate amount', () => {
  const sel = selectDiscount({
    evaluatedAt: AT, eligibleAmount: 1000,
    coupon: { definition: coupon({ rule: { kind: 'FIXED', value: 100 } }), usage: noUsage },
    automaticDiscounts: [auto({ id: 'x', rule: { kind: 'FIXED', value: 80 } }), auto({ id: 'y', rule: { kind: 'FIXED', value: 90 } })],
  });
  assert.equal(sel.selected?.amount, 100);
  assert.notEqual(sel.selected?.amount, 270);
  assert.equal(sel.candidates.filter((c) => c.eligible).length, 1);
});
check('zero eligible amount: no discount selected (ZERO_AMOUNT)', () => {
  const b = priced(baseInput({ discountable: { amount: 0, taxable: true }, coupon: { definition: coupon(), usage: noUsage } }));
  assert.equal(b.discount, null);
  assert.equal(b.candidates[0]?.reason, 'ZERO_AMOUNT');
});

// ───────────── Coupon eligibility ─────────────

const window = { startsAt: new Date('2026-12-01T00:00:00.000Z'), endsAt: new Date('2026-12-31T23:59:59.999Z') };
const evalAt = (at: Date, over: Partial<CouponDefinition> = {}, amount = 500, usage = noUsage) =>
  evaluateCouponEligibility(coupon({ ...window, ...over }), { evaluatedAt: at, eligibleAmount: amount, usage });

check('dates: before start -> NOT_STARTED; exactly at start and end -> eligible (inclusive); after end -> EXPIRED', () => {
  assert.deepEqual(evalAt(new Date('2026-11-30T23:59:59.999Z')), { eligible: false, reason: 'NOT_STARTED' });
  assert.deepEqual(evalAt(window.startsAt), { eligible: true });
  assert.deepEqual(evalAt(window.endsAt), { eligible: true });
  assert.deepEqual(evalAt(new Date('2027-01-01T00:00:00.000Z')), { eligible: false, reason: 'EXPIRED' });
});
check('minimum order value: below -> BELOW_MINIMUM; exactly at minimum -> eligible', () => {
  assert.deepEqual(evalAt(AT, { minEligibleAmount: 200 }, 199.99), { eligible: false, reason: 'BELOW_MINIMUM' });
  assert.deepEqual(evalAt(AT, { minEligibleAmount: 200 }, 200), { eligible: true });
});
check('usage limits: total and per-customer reached; unlimited when absent', () => {
  assert.deepEqual(evalAt(AT, { totalUsageLimit: 100 }, 500, { totalRedemptions: 100, customerRedemptions: 0 }), { eligible: false, reason: 'USAGE_LIMIT_REACHED' });
  assert.deepEqual(evalAt(AT, { totalUsageLimit: 100 }, 500, { totalRedemptions: 99, customerRedemptions: 0 }), { eligible: true });
  assert.deepEqual(evalAt(AT, { perCustomerUsageLimit: 1 }, 500, { totalRedemptions: 5, customerRedemptions: 1 }), { eligible: false, reason: 'CUSTOMER_USAGE_LIMIT_REACHED' });
  assert.deepEqual(evalAt(AT, {}, 500, { totalRedemptions: 1_000_000, customerRedemptions: 500 }), { eligible: true });
});
check('invalid coupon definitions and contexts -> INVALID_DEFINITION with issues', () => {
  assert.deepEqual(codes(validateCouponDefinition(coupon({ startsAt: new Date('2026-12-02'), endsAt: new Date('2026-12-01') }))), ['BEFORE_START']);
  assert.deepEqual(codes(validateCouponDefinition(coupon({ startsAt: new Date('nope') }))), ['INVALID_DATE']);
  assert.deepEqual(codes(validateCouponDefinition(coupon({ totalUsageLimit: 0, perCustomerUsageLimit: 1.5 }))), ['NOT_A_POSITIVE_INTEGER', 'NOT_A_POSITIVE_INTEGER']);
  assert.deepEqual(codes(validateCouponDefinition(coupon({ code: '  ', minEligibleAmount: -1, maxDiscountAmount: 0 }))), ['REQUIRED', 'NEGATIVE', 'NOT_POSITIVE']);
  const badUsage = evaluateCouponEligibility(coupon(), { evaluatedAt: AT, eligibleAmount: 100, usage: { totalRedemptions: -1, customerRedemptions: 0 } });
  assert.equal(badUsage.reason, 'INVALID_DEFINITION');
  const badDate = evaluateCouponEligibility(coupon(), { evaluatedAt: new Date('x'), eligibleAmount: 100, usage: noUsage });
  assert.equal(badDate.reason, 'INVALID_DEFINITION');
  const b = priced(baseInput({ coupon: { definition: coupon({ totalUsageLimit: -3 }), usage: noUsage }, automaticDiscounts: [auto()] }));
  assert.equal(b.discount?.source, 'AUTOMATIC', 'a broken coupon never blocks a valid automatic discount');
  assert.equal(b.candidates[0]?.reason, 'INVALID_DEFINITION');
});
check('automatic discounts: inactive, window, minimum and invalid definitions', () => {
  const ctx = { evaluatedAt: AT, eligibleAmount: 100 };
  assert.deepEqual(evaluateAutomaticDiscountEligibility(auto({ active: false }), ctx), { eligible: false, reason: 'INACTIVE' });
  assert.deepEqual(evaluateAutomaticDiscountEligibility(auto({ startsAt: new Date('2026-12-02') }), ctx), { eligible: false, reason: 'NOT_STARTED' });
  assert.deepEqual(evaluateAutomaticDiscountEligibility(auto({ minEligibleAmount: 100 }), ctx), { eligible: true });
  assert.deepEqual(codes(validateAutomaticDiscount(auto({ id: '' }))), ['REQUIRED']);
});

// ───────────── VAT ─────────────

check('VAT: gross × r / (1 + r), rounded to halalas', () => {
  assert.equal(vatFromInclusiveGross(115, 0.15), 15);
  assert.equal(vatFromInclusiveGross(460, 0.15), 60); // 60.0000
  assert.equal(vatFromInclusiveGross(100, 0.15), 13.04); // 13.0434...
  assert.equal(vatFromInclusiveGross(0.08, 0.15), 0.01); // 0.010434...
  assert.equal(vatFromInclusiveGross(0.03, 0.15), 0); // 0.003913...
  assert.notEqual(vatFromInclusiveGross(100, 0.15), 15, 'not the old ×0.15 formula');
});
check('VAT: zero rate -> 0; invalid rates rejected', () => {
  assert.equal(vatFromInclusiveGross(500, 0), 0);
  assert.deepEqual(codes(validateVatRate(-0.01)), ['OUT_OF_RANGE']);
  assert.deepEqual(codes(validateVatRate(1.5)), ['OUT_OF_RANGE']);
  assert.deepEqual(codes(validateVatRate(Number.NaN)), ['NOT_A_FINITE_NUMBER']);
  assert.throws(() => vatFromInclusiveGross(100, 2), RangeError);
  const r = calculateOrderPricing(baseInput({ vatRate: 15 }));
  assert.ok(!r.ok && r.issues.some((i) => i.field === 'vatRate'));
});
check('explicit taxable / non-taxable amounts; delivery fee never discounted and never double-counted', () => {
  const b = priced(baseInput({
    discountable: { amount: 460, taxable: true },
    deliveryFee: { amount: 25, taxable: false },
    manualDiscount: { rule: { kind: 'PERCENTAGE', value: 100 } },
  }));
  assert.equal(b.discountAmount, 460, '100% discounts the services only');
  assert.equal(b.deliveryFee, 25);
  assert.equal(b.totalPayable, 25);
  assert.equal(b.taxableGrossAmount, 0);
  assert.equal(b.nonTaxableAmount, 25);
  const taxedFee = priced(baseInput({ deliveryFee: { amount: 23, taxable: true } }));
  assert.equal(taxedFee.taxableGrossAmount, 483);
  assert.equal(taxedFee.vatAmount, 63); // 483 × 0.15 / 1.15
  assert.equal(taxedFee.totalPayable, 483, 'VAT is inside the gross, not added on top');
  const fixedBig = priced(baseInput({ discountable: { amount: 40, taxable: true }, deliveryFee: { amount: 25, taxable: true }, manualDiscount: { rule: { kind: 'FIXED', value: 100 } } }));
  assert.equal(fixedBig.discountAmount, 40, 'fixed discount capped at the discountable amount, fee untouched');
  assert.equal(fixedBig.totalPayable, 25);
});
check('discount tax treatment is explicit: reduces vs excluded from the taxable base', () => {
  const common = { discountable: { amount: 460, taxable: true }, coupon: { definition: coupon(), usage: noUsage } } as const;
  const reduces = priced(baseInput({ ...common, discountTaxTreatment: 'REDUCES_TAXABLE_BASE' }));
  assert.equal(reduces.taxableGrossAmount, 368);
  assert.equal(reduces.vatAmount, 48);
  const excluded = priced(baseInput({ ...common, discountTaxTreatment: 'EXCLUDED_FROM_TAXABLE_BASE' }));
  assert.equal(excluded.taxableGrossAmount, 460);
  assert.equal(excluded.vatAmount, 60);
  assert.equal(reduces.totalPayable, excluded.totalPayable);
  const bad = calculateOrderPricing(baseInput({ discountTaxTreatment: 'GUESS' as never }));
  assert.ok(!bad.ok && bad.issues.some((i) => i.code === 'UNKNOWN_TREATMENT'));
  const nonTaxableItems = priced(baseInput({ discountable: { amount: 100, taxable: false } }));
  assert.equal(nonTaxableItems.vatAmount, 0);
  assert.equal(nonTaxableItems.nonTaxableAmount, 100);
});
check('invalid order inputs are reported, not coerced', () => {
  const r = calculateOrderPricing(baseInput({ evaluatedAt: new Date('bad'), discountable: { amount: -5, taxable: true }, deliveryFee: { amount: 1.234, taxable: true } }));
  assert.ok(!r.ok);
  assert.deepEqual(!r.ok && r.issues.map((i) => `${i.field}:${i.code}`), ['evaluatedAt:INVALID_DATE', 'discountable.amount:NEGATIVE', 'deliveryFee.amount:TOO_MANY_DECIMALS']);
});

// ───────────── Integrity ─────────────

check('inputs are not mutated and results are deterministic for the same inputs and timestamp', () => {
  const input = baseInput({
    deliveryFee: { amount: 25, taxable: true },
    coupon: { definition: coupon({ ...window, totalUsageLimit: 10 }), usage: { totalRedemptions: 3, customerRedemptions: 0 } },
    automaticDiscounts: [auto(), auto({ id: 'auto-2', rule: { kind: 'PERCENTAGE', value: 10 } })],
  });
  const snapshot = structuredClone(input);
  const first = calculateOrderPricing(input);
  const second = calculateOrderPricing(input);
  assert.deepEqual(input, snapshot);
  assert.deepEqual(first, second);
  assert.ok(first.ok);
  assert.equal(first.breakdown.discount?.reference, 'RELAX20');
});
check('module is pure: no database, HTTP, environment or clock dependency in its source', () => {
  const src = readFileSync(new URL('../src/pricing/pricing-engine.ts', import.meta.url), 'utf8');
  assert.ok(!/PrismaService|PrismaClient|@nestjs|process\.env|Date\.now|new Date\(\)/.test(src));
});

console.log(`\n${passed} checks passed`);
