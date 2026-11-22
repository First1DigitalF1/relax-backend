import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { Trim } from '../../common/validation.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Full-day closure over a local date range (Asia/Riyadh); branchId null/absent = all branches. */
export class CreateHolidayDto {
  @ApiProperty({ example: 'اليوم الوطني' }) @Trim() @IsString() @MinLength(1) @MaxLength(150) nameAr!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) @IsOptional() @IsString() @MaxLength(150) nameEn?: string | null;
  @ApiProperty({ example: '2026-09-23' }) @Matches(DATE) startDate!: string;
  @ApiProperty({ example: '2026-09-23' }) @Matches(DATE) endDate!: string;
  @ApiPropertyOptional({ type: String, nullable: true, description: 'null = all branches' })
  @IsOptional() @IsString() @MaxLength(64) branchId?: string | null;
}

/** Partial update; `active: false` deactivates (holidays are never deleted). */
export class UpdateHolidayDto extends PartialType(CreateHolidayDto) {
  @ApiPropertyOptional() @IsOptional() @IsBoolean() active?: boolean;
}

export class HolidayListQueryDto {
  @IsOptional() @IsString() @MaxLength(64) branchId?: string;
  @IsOptional() @Matches(DATE) from?: string;
  @IsOptional() @Transform(({ value }) => value === true || value === 'true') @IsBoolean() includeInactive?: boolean;
}

export interface HolidayDto {
  id: string;
  nameAr: string;
  nameEn: string | null;
  branchId: string | null;
  branchName: string | null;
  startDate: string;
  endDate: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}
