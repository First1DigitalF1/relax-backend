import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsNumber, IsOptional, IsString, Matches, MaxLength, Min, MinLength } from 'class-validator';
import { Trim } from '../../common/validation.js';
import { BookingStatus, PaymentMethod, PaymentStatus } from '../../generated/prisma/enums.js';
import { CustomerContactDto } from '../../bookings/dto/booking.dto.js';

export class SubmitPaymentDto {
  @ApiProperty({ enum: PaymentMethod }) @IsEnum(PaymentMethod) method!: PaymentMethod;
  @ApiProperty({ description: 'SAR, max 2 decimals; at most the booking outstanding amount', example: 400.5 })
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false })
  @Min(0.01)
  amount!: number;
  @ApiPropertyOptional({ description: 'Bank transfer reference (required for BANK_TRANSFER)', maxLength: 100 })
  @IsOptional()
  @Trim()
  @IsString()
  @MinLength(4)
  @MaxLength(100)
  @Matches(/^[\p{L}\p{N} ._\-/#]+$/u)
  reference?: string;
}

export class RejectPaymentDto {
  @ApiProperty({ maxLength: 500 }) @Trim() @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}

export class AdminPaymentQueryDto {
  @ApiPropertyOptional({ enum: PaymentStatus }) @IsOptional() @IsEnum(PaymentStatus) status?: PaymentStatus;
  @ApiPropertyOptional({ enum: PaymentMethod }) @IsOptional() @IsEnum(PaymentMethod) method?: PaymentMethod;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) bookingId?: string;
}

export class PaymentDto {
  @ApiProperty() id!: string;
  @ApiProperty() bookingId!: string;
  @ApiProperty({ enum: PaymentMethod }) method!: PaymentMethod;
  @ApiProperty() amount!: number;
  @ApiProperty({ type: String, nullable: true }) reference!: string | null;
  @ApiProperty({ enum: PaymentStatus }) status!: PaymentStatus;
  @ApiProperty({ type: String, nullable: true }) rejectionReason!: string | null;
  @ApiProperty() submittedAt!: string;
  @ApiProperty({ type: String, nullable: true }) reviewedAt!: string | null;
}

export class AdminPaymentDto extends PaymentDto {
  @ApiProperty() customerId!: string;
  @ApiProperty({ type: String, nullable: true }) reviewedByUserId!: string | null;
  @ApiProperty({ description: 'Booking total (SAR)' }) bookingTotal!: number;
  @ApiProperty({ description: 'Confirmed so far on the booking (SAR)' }) bookingPaidAmount!: number;
  @ApiProperty({ enum: BookingStatus, description: 'Status of the booking (payments of cancelled / no-show bookings cannot be confirmed)' })
  bookingStatus!: BookingStatus;
  @ApiProperty({ type: () => CustomerContactDto, nullable: true, description: 'Admin only. Null if the account no longer exists.' })
  customer!: CustomerContactDto | null;
}
