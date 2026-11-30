import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsEnum, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { Trim } from '../../common/validation.js';
import { COUPON_CODE } from '../../coupons/dto/coupon.dto.js';
import { BookingPaymentStatus, BookingStatus } from '../../generated/prisma/enums.js';

/** Slice 3: new local date and start time (a start offered by GET /availability/slots). */
export class RescheduleBookingDto {
  @ApiProperty({ example: '2026-12-02' }) @Matches(/^\d{4}-\d{2}-\d{2}$/) date!: string;
  @ApiProperty({ example: '11:00' }) @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) startTime!: string;
}

export class CreateBookingDto {
  /** Exactly one of serviceId / packageId. */
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(1) @MaxLength(100) serviceId?: string;
  /** Slice 2: book a package (one visit at its own price and duration; no add-ons, coupons or automatic discounts). */
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(1) @MaxLength(100) packageId?: string;
  /** Slice 2: client-generated key (8-64 chars); retrying with the same key returns the same booking. */
  @ApiPropertyOptional({ example: '5b0e6c1e-0a3b-4c0e-9d3e-1f2a3b4c5d6e' })
  @IsOptional() @Matches(/^[A-Za-z0-9-]{8,64}$/) requestId?: string;
  @ApiProperty() @IsString() @MinLength(1) @MaxLength(100) branchId!: string;
  @ApiProperty({ example: '2026-12-01', description: 'Local date (Asia/Riyadh)' }) @Matches(/^\d{4}-\d{2}-\d{2}$/) date!: string;
  @ApiProperty({ example: '10:00', description: 'A start time offered by GET /availability/slots' })
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/)
  startTime!: string;
  @ApiPropertyOptional({ type: [String] })
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ArrayUnique() @IsString({ each: true }) @MaxLength(100, { each: true })
  addonIds?: string[];
  @ApiPropertyOptional({ maxLength: 500 }) @IsOptional() @Trim() @IsString() @MaxLength(500) notes?: string;
  /** F2: optional coupon. Trimmed and uppercased; empty = none. The server validates and prices it (never the client). */
  @ApiPropertyOptional({ example: 'RAMADAN15' })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() || undefined : value))
  @IsString()
  @Matches(COUPON_CODE)
  couponCode?: string;
}

export class CancelBookingDto {
  @ApiPropertyOptional({ maxLength: 500 }) @IsOptional() @Trim() @IsString() @MaxLength(500) reason?: string;
}

export class UpdateBookingStatusDto {
  @ApiProperty({ enum: ['CONFIRMED', 'COMPLETED', 'NO_SHOW', 'CANCELLED'] })
  @IsEnum(BookingStatus)
  status!: BookingStatus;
  @ApiPropertyOptional({ maxLength: 500 }) @IsOptional() @Trim() @IsString() @MaxLength(500) reason?: string;
}

/** Staff may only mark their own CONFIRMED bookings as completed or no-show. */
export class UpdateStaffBookingStatusDto {
  @ApiProperty({ enum: ['COMPLETED', 'NO_SHOW'] })
  @IsIn(['COMPLETED', 'NO_SHOW'])
  status!: 'COMPLETED' | 'NO_SHOW';
}

/** Staff view of an assigned booking: what is needed for the visit. No prices, payments or customer/staff ids. */
export class StaffBookingDto {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: BookingStatus }) status!: BookingStatus;
  @ApiProperty() date!: string;
  @ApiProperty() startTime!: string;
  @ApiProperty() endTime!: string;
  @ApiProperty() startsAt!: string;
  @ApiProperty() endsAt!: string;
  @ApiProperty() durationMinutes!: number;
  @ApiProperty() serviceNameAr!: string;
  @ApiProperty() branchId!: string;
  @ApiProperty({ description: 'Add-on names and minutes (no prices)' }) addons!: { nameAr: string; durationMinutes: number }[];
  @ApiProperty({ type: String, nullable: true }) customerNotes!: string | null;
  @ApiProperty({ description: 'Customer name and phone only' }) customer!: { name: string; phone: string | null };
}

export class AdminBookingQueryDto {
  @ApiPropertyOptional({ enum: BookingStatus }) @IsOptional() @IsEnum(BookingStatus) status?: BookingStatus;
  @ApiPropertyOptional({ example: '2026-12-01' }) @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) date?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) branchId?: string;
}

export class BookingAddonDto {
  @ApiProperty() id!: string;
  @ApiProperty() nameAr!: string;
  @ApiProperty({ description: 'SAR, VAT-inclusive' }) price!: number;
  @ApiProperty() durationMinutes!: number;
}

export class BookingPricingDto {
  @ApiProperty() discountableAmount!: number;
  @ApiProperty() discountAmount!: number;
  @ApiProperty({ type: String, nullable: true }) discountSource!: string | null;
  @ApiProperty({ type: String, nullable: true, description: 'F2: the coupon applied, if any' }) couponCode!: string | null;
  @ApiProperty() deliveryFee!: number;
  @ApiProperty({ example: 0.15 }) vatRate!: number;
  @ApiProperty({ description: 'VAT included in the total' }) vatAmount!: number;
  @ApiProperty() totalPayable!: number;
}

/** F2: POST /bookings/quote. A price preview only: nothing is written and no coupon use is reserved. */
export class BookingQuoteDto {
  @ApiProperty() endTime!: string;
  @ApiProperty() durationMinutes!: number;
  @ApiProperty({ type: BookingPricingDto }) pricing!: BookingPricingDto;
}

/** Customer view: no staff identity, no internal pricing breakdown. */
export class CustomerBookingDto {
  @ApiProperty() id!: string;
  /** Slice 2: set for a package booking (serviceNameAr / servicePrice then hold the package). */
  @ApiProperty({ type: String, nullable: true }) packageId!: string | null;
  @ApiProperty({ enum: BookingStatus }) status!: BookingStatus;
  @ApiProperty() date!: string;
  @ApiProperty() startTime!: string;
  @ApiProperty() endTime!: string;
  @ApiProperty() startsAt!: string;
  @ApiProperty() endsAt!: string;
  @ApiProperty() durationMinutes!: number;
  @ApiProperty() serviceId!: string;
  @ApiProperty() serviceNameAr!: string;
  @ApiProperty() branchId!: string;
  @ApiProperty({ type: [BookingAddonDto] }) addons!: BookingAddonDto[];
  @ApiProperty({ type: BookingPricingDto }) pricing!: BookingPricingDto;
  @ApiProperty({ type: String, nullable: true }) customerNotes!: string | null;
  @ApiProperty({ type: String, nullable: true }) cancelledAt!: string | null;
  @ApiProperty({ type: Number, nullable: true }) cancellationFeePercent!: number | null;
  @ApiProperty({ enum: BookingPaymentStatus, description: 'P5: from CONFIRMED manual payments; separate from status' })
  paymentStatus!: BookingPaymentStatus;
  @ApiProperty({ description: 'P5: sum of CONFIRMED payments (SAR)' }) paidAmount!: number;
  @ApiProperty() createdAt!: string;
}

/** Admin-only customer contact details on bookings and payments (never in customer or staff responses). */
export class CustomerContactDto {
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) email!: string | null;
  @ApiProperty({ type: String, nullable: true }) phone!: string | null;
}

export class AdminBookingDto extends CustomerBookingDto {
  @ApiProperty() customerId!: string;
  @ApiProperty() staffId!: string;
  @ApiProperty({ type: String, nullable: true }) cancelledByUserId!: string | null;
  @ApiProperty({ type: String, nullable: true }) cancellationReason!: string | null;
  @ApiProperty({ description: 'P1 engine breakdown' }) pricingBreakdown!: unknown;
  @ApiProperty({ type: () => CustomerContactDto, nullable: true, description: 'Admin only. Null if the account no longer exists.' })
  customer!: CustomerContactDto | null;
}
