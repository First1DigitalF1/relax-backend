import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { Trim } from '../../common/validation.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const END_TIME = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;

/** Local Riyadh date + time on both ends; the period may span several days. */
export class CreateBlockedPeriodDto {
  @ApiPropertyOptional({ type: String, nullable: true, description: 'null / absent = all branches' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  branchId?: string | null;
  @ApiProperty({ example: '2026-12-04' }) @Matches(DATE) startDate!: string;
  @ApiProperty({ example: '13:00' }) @Matches(TIME) startTime!: string;
  @ApiProperty({ example: '2026-12-04' }) @Matches(DATE) endDate!: string;
  @ApiProperty({ example: '15:00', description: '"24:00" = end of that day' }) @Matches(END_TIME) endTime!: string;
  @ApiPropertyOptional({ maxLength: 200 }) @IsOptional() @Trim() @IsString() @MaxLength(200) reason?: string;
}

export class BlockedPeriodListQueryDto {
  @ApiPropertyOptional({ example: '2026-12-01', description: 'Periods ending on/after this local date' }) @IsOptional() @Matches(DATE) from?: string;
  @ApiPropertyOptional({ example: '2026-12-31', description: 'Periods starting on/before this local date' }) @IsOptional() @Matches(DATE) to?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) branchId?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => value === true || value === 'true') @IsBoolean() includeCancelled?: boolean;
}

export class BlockedPeriodDto {
  @ApiProperty() id!: string;
  @ApiProperty({ type: String, nullable: true }) branchId!: string | null;
  @ApiProperty({ type: String, nullable: true }) branchName!: string | null;
  @ApiProperty({ description: 'Instant with the business offset' }) startsAt!: string;
  @ApiProperty() endsAt!: string;
  @ApiProperty({ type: String, nullable: true }) reason!: string | null;
  @ApiProperty() createdByUserId!: string;
  @ApiProperty({ type: String, nullable: true }) cancelledAt!: string | null;
  @ApiProperty() createdAt!: string;
}

export class AffectedBookingDto {
  @ApiProperty() id!: string;
  @ApiProperty() startsAt!: string;
  @ApiProperty() branchId!: string;
  @ApiProperty() status!: string;
  @ApiProperty() serviceNameAr!: string;
}

export class CreatedBlockedPeriodDto {
  @ApiProperty({ type: BlockedPeriodDto }) period!: BlockedPeriodDto;
  @ApiProperty({ type: [AffectedBookingDto], description: 'Existing active bookings inside the period: not cancelled, shown for follow-up' })
  affectedBookings!: AffectedBookingDto[];
}
