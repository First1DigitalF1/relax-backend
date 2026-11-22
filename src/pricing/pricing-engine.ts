/**
 * P1 pricing engine: pure, deterministic order pricing (no database, no HTTP, no environment, no clock).
 *
 * Money convention (AGENTS.md, src/common/money.ts): inputs and outputs are JSON numbers in SAR with at most
 * 2 decimals; all arithmetic runs on Prisma.Decimal (decimal.js) and every computed amount is rounded to halalas
 * with ROUND_HALF_UP. Catalog prices are VAT-inclusive.
 *
 * Approved rules enforced here:
 * - Discounts are PERCENTAGE (0 < p <= 100) or FIXED (> 0, capped at the eligible amount).
 * - Exactly one discount per order, never a sum:
 *   1. A manual (admin) discount, when supplied, is the only discount; coupon and automatic discounts are ignored.
 *   2. Otherwise the eligible candidate with the LARGER amount wins.
 *      Ties: coupon beats automatic; among automatic discounts the one listed first wins.
 * - Only `discountableAmount` (eligible services, packages and add-ons, supplied by the caller) is discounted.
 *   The delivery fee is never discounted.
 * - VAT inside a VAT-inclusive gross g at rate r is g × r / (1 + r), rounded to halalas.
 *
 * Deliberately NOT decided here (the caller must say it explicitly):
 * - whether the discountable items and the delivery fee are taxable (`taxable` flags);
 * - whether a discount reduces the taxable base (`discountTaxTreatment`). This is an open tax-policy question.
 *
 * Usage limits: the engine only CHECKS limits against usage counts supplied by the caller. It never increments
 * counters or reserves a coupon, so it cannot prevent two concurrent redemptions; that needs a later transactional
 * slice (row lock / atomic increment when the order is created).
 *
 * Booking status and payment status are outside this module.
 */
import { Prisma } from '../generated/prisma/client.js';

type Decimal = Prisma.Decimal;
const D = (value: number | Decimal): Decimal => new Prisma.Decimal(value);
const round2 = (value: Decimal): Decimal => value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
const toNumber = (value: Decimal): number => Number(round2(value).toFixed(2));

/**
 * Largest single amount the engine accepts (SAR): the existing project maximum for money inputs
 * (`@Max(100000)` on service, add-on and package prices and the city delivery fee DTOs).
 */
export const MAX_MONEY_SAR = 100_000;

/**
 * Largest aggregated order amount (eligible amount, delivery fee total, taxable gross) the engine accepts (SAR):
 * the largest value of the project's money column type, Decimal(12, 2). Individual prices stay at MAX_MONEY_SAR.
 */
export const MAX_ORDER_AMOUNT_SAR = 9_999_999_999.99;
const ORDER = { max: MAX_ORDER_AMOUNT_SAR } as const;

// ───────────── Types ─────────────

export type DiscountKind = 'PERCENTAGE' | 'FIXED';

/** PERCENTAGE: `value` is percent (0 < value <= 100, max 2 decimals). FIXED: `value` is SAR (> 0, max 2 decimals). */
export interface DiscountRule {
  kind: DiscountKind;
  value: number;
}

/** Shared conditions. Absent/null = no restriction. Date window is inclusive at both ends. */
interface DiscountConditions {
  active: boolean;
  startsAt?: Date | null;
  endsAt?: Date | null;
  /** Minimum discountable amount (SAR, inclusive). */
  minEligibleAmount?: number | null;
  /** Cap on the computed discount (SAR). */
  maxDiscountAmount?: number | null;
}

export interface CouponDefinition extends DiscountConditions {
  code: string;
  rule: DiscountRule;
  /** Total redemptions allowed (positive integer); absent/null = unlimited. */
  totalUsageLimit?: number | null;
  /** Redemptions allowed per customer (positive integer); absent/null = unlimited. */
  perCustomerUsageLimit?: number | null;
}

export interface AutomaticDiscountDefinition extends DiscountConditions {
  id: string;
  rule: DiscountRule;
}

/** Redemption counts as read by the caller (non-negative integers). Read-only: never updated here. */
export interface CouponUsage {
  totalRedemptions: number;
  customerRedemptions: number;
}

export interface ManualDiscount {
  rule: DiscountRule;
}

export interface TaxableAmount {
  /** VAT-inclusive gross in SAR. */
  amount: number;
  /** Whether VAT is included in this amount. Never assumed by the engine. */
  taxable: boolean;
}

/**
 * REDUCES_TAXABLE_BASE: VAT is extracted from the discounted amount.
 * EXCLUDED_FROM_TAXABLE_BASE: VAT is extracted from the pre-discount amount (the discount does not change VAT).
 */
export type DiscountTaxTreatment = 'REDUCES_TAXABLE_BASE' | 'EXCLUDED_FROM_TAXABLE_BASE';

export interface PricingInput {
  /** Explicit evaluation time for date windows (never the system clock). */
  evaluatedAt: Date;
  /** e.g. 0.15. 0 <= rate <= 1. */
  vatRate: number;
  /** Eligible services + packages + add-ons, VAT-inclusive gross, and whether VAT applies to them. */
  discountable: TaxableAmount;
  /** Never discounted. Omit when there is no delivery fee. */
  deliveryFee?: TaxableAmount | null;
  discountTaxTreatment: DiscountTaxTreatment;
  manualDiscount?: ManualDiscount | null;
  coupon?: { definition: CouponDefinition; usage: CouponUsage } | null;
  automaticDiscounts?: readonly AutomaticDiscountDefinition[];
}

export interface ValidationIssue {
  field: string;
  code: string;
}

export type IneligibleReason =
  | 'INVALID_DEFINITION'
  | 'INACTIVE'
  | 'NOT_STARTED'
  | 'EXPIRED'
  | 'BELOW_MINIMUM'
  | 'USAGE_LIMIT_REACHED'
  | 'CUSTOMER_USAGE_LIMIT_REACHED'
  | 'ZERO_AMOUNT'
  | 'SUPERSEDED_BY_MANUAL'
  | 'NOT_SELECTED';

export type DiscountSource = 'MANUAL' | 'COUPON' | 'AUTOMATIC';

export interface EligibilityOutcome {
  eligible: boolean;
  reason?: IneligibleReason;
  issues?: ValidationIssue[];
}

/** One evaluated candidate, kept in the breakdown for auditing. */
export interface CandidateResult {
  source: DiscountSource;
  /** Coupon code or automatic discount id; absent for manual. */
  reference?: string;
  eligible: boolean;
  reason?: IneligibleReason;
  /** Computed amount when eligible (SAR). */
  amount?: number;
}

export interface SelectedDiscount {
  source: DiscountSource;
  reference?: string;
  kind: DiscountKind;
  value: number;
  amount: number;
}

export interface PricingBreakdown {
  discountableAmount: number;
  discount: SelectedDiscount | null;
  discountAmount: number;
  discountableNetAmount: number;
  deliveryFee: number;
  taxableGrossAmount: number;
  nonTaxableAmount: number;
  discountTaxTreatment: DiscountTaxTreatment;
  vatRate: number;
  /** VAT contained in the VAT-inclusive taxable gross. Informational: already inside the payable total. */
  vatAmount: number;
  totalPayable: number;
  candidates: CandidateResult[];
}

export type PricingResult = { ok: true; breakdown: PricingBreakdown } | { ok: false; issues: ValidationIssue[] };

// ───────────── Validation ─────────────

function decimalPlaces(value: number): number {
  return D(value).decimalPlaces();
}

/**
 * A usable SAR amount: finite, >= 0, at most 2 decimals, and <= `options.max`
 * (default MAX_MONEY_SAR for individual prices; pass MAX_ORDER_AMOUNT_SAR for aggregated order amounts).
 */
export function validateMoney(
  value: unknown,
  field: string,
  options: { positive?: boolean; max?: number } = {},
): ValidationIssue[] {
  if (typeof value !== 'number' || !Number.isFinite(value)) return [{ field, code: 'NOT_A_FINITE_NUMBER' }];
  if (value < 0) return [{ field, code: 'NEGATIVE' }];
  if (options.positive && value === 0) return [{ field, code: 'NOT_POSITIVE' }];
  if (value > (options.max ?? MAX_MONEY_SAR)) return [{ field, code: 'TOO_LARGE' }];
  if (decimalPlaces(value) > 2) return [{ field, code: 'TOO_MANY_DECIMALS' }];
  return [];
}

export function validateVatRate(value: unknown, field = 'vatRate'): ValidationIssue[] {
  if (typeof value !== 'number' || !Number.isFinite(value)) return [{ field, code: 'NOT_A_FINITE_NUMBER' }];
  if (value < 0 || value > 1) return [{ field, code: 'OUT_OF_RANGE' }];
  return [];
}

export function validateDiscountRule(rule: DiscountRule, field: string): ValidationIssue[] {
  if (rule.kind === 'PERCENTAGE') {
    const v = rule.value;
    if (typeof v !== 'number' || !Number.isFinite(v)) return [{ field: `${field}.value`, code: 'NOT_A_FINITE_NUMBER' }];
    if (v <= 0) return [{ field: `${field}.value`, code: 'NOT_POSITIVE' }];
    if (v > 100) return [{ field: `${field}.value`, code: 'PERCENT_ABOVE_100' }];
    if (decimalPlaces(v) > 2) return [{ field: `${field}.value`, code: 'TOO_MANY_DECIMALS' }];
    return [];
  }
  if (rule.kind === 'FIXED') return validateMoney(rule.value, `${field}.value`, { positive: true });
  return [{ field: `${field}.kind`, code: 'UNKNOWN_KIND' }];
}

const isValidDate = (d: unknown): d is Date => d instanceof Date && !Number.isNaN(d.getTime());
const isPositiveInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0;
const isNonNegativeInt = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0;

function validateConditions(def: DiscountConditions, field: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (typeof def.active !== 'boolean') issues.push({ field: `${field}.active`, code: 'NOT_A_BOOLEAN' });
  if (def.startsAt != null && !isValidDate(def.startsAt)) issues.push({ field: `${field}.startsAt`, code: 'INVALID_DATE' });
  if (def.endsAt != null && !isValidDate(def.endsAt)) issues.push({ field: `${field}.endsAt`, code: 'INVALID_DATE' });
  if (isValidDate(def.startsAt) && isValidDate(def.endsAt) && def.startsAt.getTime() > def.endsAt.getTime()) {
    issues.push({ field: `${field}.endsAt`, code: 'BEFORE_START' });
  }
  if (def.minEligibleAmount != null) issues.push(...validateMoney(def.minEligibleAmount, `${field}.minEligibleAmount`));
  if (def.maxDiscountAmount != null) {
    issues.push(...validateMoney(def.maxDiscountAmount, `${field}.maxDiscountAmount`, { positive: true }));
  }
  return issues;
}

export function validateCouponDefinition(def: CouponDefinition, field = 'coupon'): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (typeof def.code !== 'string' || def.code.trim() === '') issues.push({ field: `${field}.code`, code: 'REQUIRED' });
  issues.push(...validateDiscountRule(def.rule, `${field}.rule`), ...validateConditions(def, field));
  if (def.totalUsageLimit != null && !isPositiveInt(def.totalUsageLimit)) {
    issues.push({ field: `${field}.totalUsageLimit`, code: 'NOT_A_POSITIVE_INTEGER' });
  }
  if (def.perCustomerUsageLimit != null && !isPositiveInt(def.perCustomerUsageLimit)) {
    issues.push({ field: `${field}.perCustomerUsageLimit`, code: 'NOT_A_POSITIVE_INTEGER' });
  }
  return issues;
}

export function validateAutomaticDiscount(def: AutomaticDiscountDefinition, field = 'automaticDiscount'): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (typeof def.id !== 'string' || def.id.trim() === '') issues.push({ field: `${field}.id`, code: 'REQUIRED' });
  issues.push(...validateDiscountRule(def.rule, `${field}.rule`), ...validateConditions(def, field));
  return issues;
}

function validateUsage(usage: CouponUsage, field: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!isNonNegativeInt(usage.totalRedemptions)) issues.push({ field: `${field}.totalRedemptions`, code: 'NOT_A_NON_NEGATIVE_INTEGER' });
  if (!isNonNegativeInt(usage.customerRedemptions)) {
    issues.push({ field: `${field}.customerRedemptions`, code: 'NOT_A_NON_NEGATIVE_INTEGER' });
  }
  return issues;
}

// ───────────── Discount amounts ─────────────

function assertValid(issues: ValidationIssue[]): void {
  if (issues.length > 0) throw new RangeError(issues.map((i) => `${i.field}: ${i.code}`).join('; '));
}

/** round2(eligible × percent / 100), never above the eligible amount. Throws RangeError on invalid input. */
export function calculatePercentageDiscount(eligibleAmount: number, percent: number): number {
  assertValid([...validateMoney(eligibleAmount, 'eligibleAmount', ORDER), ...validateDiscountRule({ kind: 'PERCENTAGE', value: percent }, 'rule')]);
  return toNumber(Prisma.Decimal.min(round2(D(eligibleAmount).mul(percent).div(100)), D(eligibleAmount)));
}

/** min(fixed, eligible). Throws RangeError on invalid input. */
export function calculateFixedDiscount(eligibleAmount: number, amount: number): number {
  assertValid([...validateMoney(eligibleAmount, 'eligibleAmount', ORDER), ...validateDiscountRule({ kind: 'FIXED', value: amount }, 'rule')]);
  return toNumber(Prisma.Decimal.min(D(amount), D(eligibleAmount)));
}

/** Amount of one rule on the eligible amount, then capped by `maxDiscountAmount` (if any) and the eligible amount. */
export function calculateDiscountAmount(rule: DiscountRule, eligibleAmount: number, maxDiscountAmount?: number | null): number {
  const raw = rule.kind === 'PERCENTAGE'
    ? calculatePercentageDiscount(eligibleAmount, rule.value)
    : calculateFixedDiscount(eligibleAmount, rule.value);
  if (maxDiscountAmount == null) return raw;
  assertValid(validateMoney(maxDiscountAmount, 'maxDiscountAmount', { positive: true }));
  return toNumber(Prisma.Decimal.min(D(raw), D(maxDiscountAmount)));
}

// ───────────── Eligibility ─────────────

function conditionsOutcome(def: DiscountConditions, evaluatedAt: Date, eligibleAmount: number): EligibilityOutcome {
  if (!def.active) return { eligible: false, reason: 'INACTIVE' };
  const at = evaluatedAt.getTime();
  if (def.startsAt && at < def.startsAt.getTime()) return { eligible: false, reason: 'NOT_STARTED' };
  if (def.endsAt && at > def.endsAt.getTime()) return { eligible: false, reason: 'EXPIRED' };
  if (def.minEligibleAmount != null && D(eligibleAmount).lt(D(def.minEligibleAmount))) {
    return { eligible: false, reason: 'BELOW_MINIMUM' };
  }
  return { eligible: true };
}

function contextIssues(evaluatedAt: Date, eligibleAmount: number): ValidationIssue[] {
  return [
    ...(isValidDate(evaluatedAt) ? [] : [{ field: 'evaluatedAt', code: 'INVALID_DATE' }]),
    ...validateMoney(eligibleAmount, 'eligibleAmount', ORDER),
  ];
}

/**
 * Coupon eligibility at `evaluatedAt` for `eligibleAmount`, given usage counts read by the caller.
 * Limits are reached when the count is >= the limit. Window is inclusive (startsAt <= evaluatedAt <= endsAt).
 */
export function evaluateCouponEligibility(
  coupon: CouponDefinition,
  context: { evaluatedAt: Date; eligibleAmount: number; usage: CouponUsage },
): EligibilityOutcome {
  const issues = [
    ...validateCouponDefinition(coupon),
    ...validateUsage(context.usage, 'coupon.usage'),
    ...contextIssues(context.evaluatedAt, context.eligibleAmount),
  ];
  if (issues.length > 0) return { eligible: false, reason: 'INVALID_DEFINITION', issues };
  const base = conditionsOutcome(coupon, context.evaluatedAt, context.eligibleAmount);
  if (!base.eligible) return base;
  if (coupon.totalUsageLimit != null && context.usage.totalRedemptions >= coupon.totalUsageLimit) {
    return { eligible: false, reason: 'USAGE_LIMIT_REACHED' };
  }
  if (coupon.perCustomerUsageLimit != null && context.usage.customerRedemptions >= coupon.perCustomerUsageLimit) {
    return { eligible: false, reason: 'CUSTOMER_USAGE_LIMIT_REACHED' };
  }
  return { eligible: true };
}

export function evaluateAutomaticDiscountEligibility(
  discount: AutomaticDiscountDefinition,
  context: { evaluatedAt: Date; eligibleAmount: number },
): EligibilityOutcome {
  const issues = [...validateAutomaticDiscount(discount), ...contextIssues(context.evaluatedAt, context.eligibleAmount)];
  if (issues.length > 0) return { eligible: false, reason: 'INVALID_DEFINITION', issues };
  return conditionsOutcome(discount, context.evaluatedAt, context.eligibleAmount);
}

// ───────────── Selection ─────────────

export interface DiscountSelection {
  selected: SelectedDiscount | null;
  candidates: CandidateResult[];
}

/**
 * Picks at most ONE discount (amounts are never added):
 * manual (exclusive) > otherwise the largest eligible amount; ties: coupon over automatic, then automatic input order.
 * A candidate whose amount is 0 is not applied. Inputs must already be valid (calculateOrderPricing validates them).
 */
export function selectDiscount(input: {
  evaluatedAt: Date;
  eligibleAmount: number;
  manualDiscount?: ManualDiscount | null;
  coupon?: { definition: CouponDefinition; usage: CouponUsage } | null;
  automaticDiscounts?: readonly AutomaticDiscountDefinition[];
}): DiscountSelection {
  const candidates: CandidateResult[] = [];
  const automatic = input.automaticDiscounts ?? [];

  if (input.manualDiscount) {
    const amount = calculateDiscountAmount(input.manualDiscount.rule, input.eligibleAmount);
    candidates.push(amount > 0
      ? { source: 'MANUAL', eligible: true, amount }
      : { source: 'MANUAL', eligible: false, reason: 'ZERO_AMOUNT' });
    if (input.coupon) {
      candidates.push({ source: 'COUPON', reference: input.coupon.definition.code, eligible: false, reason: 'SUPERSEDED_BY_MANUAL' });
    }
    for (const a of automatic) candidates.push({ source: 'AUTOMATIC', reference: a.id, eligible: false, reason: 'SUPERSEDED_BY_MANUAL' });
    const selected: SelectedDiscount | null = amount > 0
      ? { source: 'MANUAL', kind: input.manualDiscount.rule.kind, value: input.manualDiscount.rule.value, amount }
      : null;
    return { selected, candidates };
  }

  let best: { selected: SelectedDiscount; index: number } | null = null;
  const consider = (selected: SelectedDiscount, index: number): void => {
    // Strictly larger wins, so on a tie the earlier candidate (coupon is evaluated first) stays selected.
    if (!best || D(selected.amount).gt(D(best.selected.amount))) best = { selected, index };
  };

  if (input.coupon) {
    const { definition, usage } = input.coupon;
    const outcome = evaluateCouponEligibility(definition, { evaluatedAt: input.evaluatedAt, eligibleAmount: input.eligibleAmount, usage });
    if (!outcome.eligible) {
      candidates.push({ source: 'COUPON', reference: definition.code, eligible: false, ...(outcome.reason ? { reason: outcome.reason } : {}) });
    } else {
      const amount = calculateDiscountAmount(definition.rule, input.eligibleAmount, definition.maxDiscountAmount);
      if (amount > 0) {
        candidates.push({ source: 'COUPON', reference: definition.code, eligible: true, amount });
        consider({ source: 'COUPON', reference: definition.code, kind: definition.rule.kind, value: definition.rule.value, amount }, candidates.length - 1);
      } else {
        candidates.push({ source: 'COUPON', reference: definition.code, eligible: false, reason: 'ZERO_AMOUNT' });
      }
    }
  }

  for (const a of automatic) {
    const outcome = evaluateAutomaticDiscountEligibility(a, { evaluatedAt: input.evaluatedAt, eligibleAmount: input.eligibleAmount });
    if (!outcome.eligible) {
      candidates.push({ source: 'AUTOMATIC', reference: a.id, eligible: false, ...(outcome.reason ? { reason: outcome.reason } : {}) });
      continue;
    }
    const amount = calculateDiscountAmount(a.rule, input.eligibleAmount, a.maxDiscountAmount);
    if (amount > 0) {
      candidates.push({ source: 'AUTOMATIC', reference: a.id, eligible: true, amount });
      consider({ source: 'AUTOMATIC', reference: a.id, kind: a.rule.kind, value: a.rule.value, amount }, candidates.length - 1);
    } else {
      candidates.push({ source: 'AUTOMATIC', reference: a.id, eligible: false, reason: 'ZERO_AMOUNT' });
    }
  }

  const winner = best as { selected: SelectedDiscount; index: number } | null;
  if (winner) {
    candidates.forEach((c, i) => {
      if (c.eligible && i !== winner.index) {
        delete c.amount;
        c.eligible = false;
        c.reason = 'NOT_SELECTED';
      }
    });
  }
  return { selected: winner?.selected ?? null, candidates };
}

// ───────────── VAT ─────────────

/** VAT contained in a VAT-inclusive gross: round2(gross × rate / (1 + rate)). Throws RangeError on invalid input. */
export function vatFromInclusiveGross(gross: number, vatRate: number): number {
  assertValid([...validateMoney(gross, 'gross', ORDER), ...validateVatRate(vatRate)]);
  if (vatRate === 0) return 0;
  return toNumber(D(gross).mul(vatRate).div(D(1).add(vatRate)));
}

// ───────────── Order pricing ─────────────

/** Validates every input, selects one discount and returns the full breakdown. Never mutates its input. */
export function calculateOrderPricing(input: PricingInput): PricingResult {
  const issues: ValidationIssue[] = [];
  if (!isValidDate(input.evaluatedAt)) issues.push({ field: 'evaluatedAt', code: 'INVALID_DATE' });
  issues.push(...validateVatRate(input.vatRate));
  issues.push(...validateMoney(input.discountable.amount, 'discountable.amount', ORDER));
  if (typeof input.discountable.taxable !== 'boolean') issues.push({ field: 'discountable.taxable', code: 'NOT_A_BOOLEAN' });
  if (input.deliveryFee) {
    issues.push(...validateMoney(input.deliveryFee.amount, 'deliveryFee.amount', ORDER));
    if (typeof input.deliveryFee.taxable !== 'boolean') issues.push({ field: 'deliveryFee.taxable', code: 'NOT_A_BOOLEAN' });
  }
  if (input.discountTaxTreatment !== 'REDUCES_TAXABLE_BASE' && input.discountTaxTreatment !== 'EXCLUDED_FROM_TAXABLE_BASE') {
    issues.push({ field: 'discountTaxTreatment', code: 'UNKNOWN_TREATMENT' });
  }
  if (input.manualDiscount) issues.push(...validateDiscountRule(input.manualDiscount.rule, 'manualDiscount.rule'));
  // Coupon/automatic definitions are validated during eligibility and reported as INVALID_DEFINITION candidates,
  // so a broken definition never blocks pricing with a valid alternative; the manual discount is caller input and must be valid.
  if (issues.length > 0) return { ok: false, issues };

  const eligibleAmount = input.discountable.amount;
  const { selected, candidates } = selectDiscount({
    evaluatedAt: input.evaluatedAt,
    eligibleAmount,
    manualDiscount: input.manualDiscount ?? null,
    coupon: input.coupon ?? null,
    automaticDiscounts: input.automaticDiscounts ?? [],
  });

  const discountable = D(eligibleAmount);
  const discountAmount = D(selected?.amount ?? 0);
  const discountableNet = round2(discountable.sub(discountAmount));
  const delivery = D(input.deliveryFee?.amount ?? 0);

  const discountableTaxBase = input.discountTaxTreatment === 'REDUCES_TAXABLE_BASE' ? discountableNet : discountable;
  let taxableGross = D(0);
  let nonTaxable = D(0);
  if (input.discountable.taxable) taxableGross = taxableGross.add(discountableTaxBase);
  else nonTaxable = nonTaxable.add(discountableNet);
  if (input.deliveryFee?.taxable) taxableGross = taxableGross.add(delivery);
  else nonTaxable = nonTaxable.add(delivery);

  return {
    ok: true,
    breakdown: {
      discountableAmount: toNumber(discountable),
      discount: selected,
      discountAmount: toNumber(discountAmount),
      discountableNetAmount: toNumber(discountableNet),
      deliveryFee: toNumber(delivery),
      taxableGrossAmount: toNumber(taxableGross),
      nonTaxableAmount: toNumber(nonTaxable),
      discountTaxTreatment: input.discountTaxTreatment,
      vatRate: input.vatRate,
      vatAmount: input.vatRate === 0 ? 0 : toNumber(taxableGross.mul(input.vatRate).div(D(1).add(input.vatRate))),
      totalPayable: toNumber(discountableNet.add(delivery)),
      candidates,
    },
  };
}
