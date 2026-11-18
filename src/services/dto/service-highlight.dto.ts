import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Trim } from '../../common/validation.js';

export const HIGHLIGHT_KINDS = ['BENEFIT', 'INCLUDE'] as const;
export type HighlightKind = (typeof HIGHLIGHT_KINDS)[number];

export class CreateServiceHighlightDto {
  @ApiProperty({ enum: HIGHLIGHT_KINDS, description: 'BENEFIT = الفوائد والمزايا, INCLUDE = محتويات التجهيز المنزلي' })
  @IsIn(HIGHLIGHT_KINDS)
  kind!: HighlightKind;

  @ApiProperty({ example: 'تنشيط الدورة الدموية ومنح إشراقة فورية' })
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  textAr!: string;

  @ApiPropertyOptional({ type: String, nullable: true, description: 'null or empty = no English (UI falls back to Arabic)' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  textEn?: string | null;

  @ApiPropertyOptional({ description: 'Default: after the last item of the same kind' })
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

/** Partial update. `kind` cannot change (create a new item instead). Deactivate with `{ active: false }`. */
export class UpdateServiceHighlightDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(300)
  textAr?: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  textEn?: string | null;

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

/** Full display order for one kind: every highlight id of that kind (active and inactive), first to last. */
export class ReorderServiceHighlightsDto {
  @ApiProperty({ enum: HIGHLIGHT_KINDS })
  @IsIn(HIGHLIGHT_KINDS)
  kind!: HighlightKind;

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsString({ each: true })
  @Type(() => String)
  ids!: string[];
}

export class ServiceHighlightDto {
  @ApiProperty() id!: string;
  @ApiProperty() serviceId!: string;
  @ApiProperty({ enum: HIGHLIGHT_KINDS }) kind!: HighlightKind;
  @ApiProperty() textAr!: string;
  @ApiProperty({ type: String, nullable: true }) textEn!: string | null;
  @ApiProperty() sortOrder!: number;
  @ApiProperty() active!: boolean;
}
