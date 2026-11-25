import { HttpStatus } from '@nestjs/common';
import { AppException } from '../common/app.exception.js';
import { ErrorCode } from '../common/error-codes.js';
import { validateCouponDefinition } from '../pricing/pricing-engine.js';
import type { CouponKind } from './dto/coupon.dto.js';

/** The full state of a coupon after a create or an update, as validated before writing. */
export interface CouponState {
  code: string;
  kind: CouponKind;
  value: number;
  active: boolean;
  startDate: string | null;
  endDate: string | null;
  minEligibleAmount: number | null;
  maxDiscountAmount: number | null;
  totalUsageLimit: number | null;
  perCustomerUsageLimit: number | null;
}

const ENGINE_FIELD: Record<string, string> = {
  'coupon.rule.value': 'value',
  'coupon.rule.kind': 'kind',
  'coupon.startsAt': 'startDate',
  'coupon.endsAt': 'endDate',
};

/**
 * F1: cross-field checks, using the pricing engine's own coupon validation so a stored coupon is always one the
 * engine accepts (F2). Throws 400 INVALID_DATE_RANGE (end before start) or 400 VALIDATION_FAILED with field details.
 */
export function assertValidCoupon(c: CouponState): void {
  if (c.startDate && c.endDate && c.endDate < c.startDate) {
    throw new AppException(ErrorCode.INVALID_DATE_RANGE, HttpStatus.BAD_REQUEST);
  }
  const issues = validateCouponDefinition({
    code: c.code,
    rule: { kind: c.kind, value: c.value },
    active: c.active,
    startsAt: c.startDate ? new Date(`${c.startDate}T00:00:00Z`) : null,
    endsAt: c.endDate ? new Date(`${c.endDate}T00:00:00Z`) : null,
    minEligibleAmount: c.minEligibleAmount,
    maxDiscountAmount: c.maxDiscountAmount,
    totalUsageLimit: c.totalUsageLimit,
    perCustomerUsageLimit: c.perCustomerUsageLimit,
  });
  const fields = issues.map((i) => ({ field: ENGINE_FIELD[i.field] ?? i.field.replace(/^coupon\./, ''), errors: [i.code] }));
  if (c.totalUsageLimit != null && c.perCustomerUsageLimit != null && c.perCustomerUsageLimit > c.totalUsageLimit) {
    fields.push({ field: 'perCustomerUsageLimit', errors: ['EXCEEDS_TOTAL_USAGE_LIMIT'] });
  }
  if (fields.length > 0) throw new AppException(ErrorCode.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, { fields });
}
