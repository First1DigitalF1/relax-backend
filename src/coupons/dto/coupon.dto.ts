import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { Trim } from '../../common/validation.js';
import { MAX_MONEY_SAR } from '../../pricing/pricing-engine.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** 3-32 characters: Latin letters, digits, "-" and "_". Stored uppercase. */
export const COUPON_CODE = /^[A-Z0-9_-]{3,32}$/;
export const MAX_USAGE_LIMIT = 1_000_000;
export const COUPON_KINDS = ['PERCENTAGE', 'FIXED'] as const;
export type CouponKind = (typeof COUPON_KINDS)[number];

const upper = () => Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value));

/**
 * F1: create a coupon (ADMIN). Money is SAR (VAT-inclusive, at most 2 decimals). Dates are inclusive local dates
 * (Asia/Riyadh); null/absent = no limit. Usage limits: null/absent = unlimited.
 */
export class CreateCouponDto {
  @ApiProperty({ example: 'RAMADAN15', description: '3-32 chars A-Z 0-9 - _ (stored uppercase, unique)' })
  @upper() @IsString() @Matches(COUPON_CODE) code!: string;

  @ApiProperty({ enum: COUPON_KINDS }) @IsIn(COUPON_KINDS) kind!: CouponKind;

  @ApiProperty({ example: 15, description: 'PERCENTAGE: 0 < value <= 100. FIXED: SAR > 0' })
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(MAX_MONEY_SAR) value!: number;

  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean() active?: boolean;

  @ApiPropertyOptional({ type: String, nullable: true, example: '2026-12-01' }) @IsOptional() @Matches(DATE) startDate?: string | null;
  @ApiPropertyOptional({ type: String, nullable: true, example: '2026-12-31' }) @IsOptional() @Matches(DATE) endDate?: string | null;

  @ApiPropertyOptional({ type: Number, nullable: true, description: 'Minimum discountable amount (SAR, inclusive)' })
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(MAX_MONEY_SAR) minEligibleAmount?: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true, description: 'Cap on the discount (SAR)' })
  @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(MAX_MONEY_SAR) maxDiscountAmount?: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true }) @IsOptional() @IsInt() @Min(1) @Max(MAX_USAGE_LIMIT) totalUsageLimit?: number | null;
  @ApiPropertyOptional({ type: Number, nullable: true }) @IsOptional() @IsInt() @Min(1) @Max(MAX_USAGE_LIMIT) perCustomerUsageLimit?: number | null;
}

/** Partial update; the code cannot be changed. `active: false` deactivates (coupons are never deleted). */
export class UpdateCouponDto extends PartialType(OmitType(CreateCouponDto, ['code'] as const)) {}

export class CouponListQueryDto {
  @IsOptional() @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value)) @IsBoolean() active?: boolean;
  /** Part of the code (case-insensitive). */
  @IsOptional() @Trim() @IsString() @MaxLength(32) q?: string;
}

export interface CouponDto {
  id: string;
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
  /** Redemptions that still count (not released). Always 0 until F2 records redemptions. */
  redemptionsCount: number;
  createdAt: string;
  updatedAt: string;
}
