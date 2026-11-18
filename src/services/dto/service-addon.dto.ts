import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Trim } from '../../common/validation.js';

export class CreateServiceAddonDto {
  @ApiProperty({ example: 'قناع الذهب للوجه' })
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  nameAr!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Gold face mask' })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  nameEn?: string | null;

  @ApiProperty({ example: 'ترطيب وإشراقة فورية بالذهب عيار 24.' })
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  descriptionAr!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  descriptionEn?: string | null;

  @ApiProperty({ description: 'SAR, VAT-inclusive, max 2 decimals', example: 75 })
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100000)
  price!: number;

  @ApiProperty({ description: 'Extra minutes added to the session', example: 15 })
  @IsInt()
  @Min(0)
  @Max(600)
  durationMinutes!: number;

  @ApiPropertyOptional({ description: 'Default: after the last add-on of the service' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  sortOrder?: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

/** Partial update. Deactivate / reactivate with `{ active }` (never deleted). */
export class UpdateServiceAddonDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  nameAr?: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(150)
  nameEn?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  descriptionAr?: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  descriptionEn?: string | null;

  @ApiPropertyOptional({ description: 'SAR, VAT-inclusive, max 2 decimals' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100000)
  price?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(600)
  durationMinutes?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  sortOrder?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  active?: boolean;
}

/** Full display order: every add-on id of the service (active and inactive), first to last. */
export class ReorderServiceAddonsDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsString({ each: true })
  ids!: string[];
}

/** Admin view of an add-on (all fields). The public service response keeps the smaller mock shape. */
export class ServiceAddonAdminDto {
  @ApiProperty() id!: string;
  @ApiProperty() serviceId!: string;
  @ApiProperty() nameAr!: string;
  @ApiProperty({ type: String, nullable: true }) nameEn!: string | null;
  @ApiProperty() descriptionAr!: string;
  @ApiProperty({ type: String, nullable: true }) descriptionEn!: string | null;
  @ApiProperty({ description: 'SAR, VAT-inclusive' }) price!: number;
  @ApiProperty() durationMinutes!: number;
  @ApiProperty() sortOrder!: number;
  @ApiProperty() active!: boolean;
}
