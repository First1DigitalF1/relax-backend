import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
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
  ValidateNested,
} from 'class-validator';
import { Trim } from '../../common/validation.js';

export class NeighborhoodInputDto {
  @ApiProperty({ example: 'النرجس' })
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  nameAr!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Al Narjis' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  nameEn?: string | null;
}

export class NeighborhoodDto {
  @ApiProperty() id!: string;
  @ApiProperty() nameAr!: string;
  @ApiProperty({ type: String, nullable: true }) nameEn!: string | null;
}

export class CreateCityDto {
  @ApiProperty({ example: 'الرياض' })
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  nameAr!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'Riyadh' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  nameEn?: string | null;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @ApiPropertyOptional({ description: 'SAR, max 2 decimals', example: 25 })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100000)
  deliveryFee?: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  sortOrder?: number;

  @ApiPropertyOptional({ type: [NeighborhoodInputDto], description: 'Replaces the full list when provided' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => NeighborhoodInputDto)
  neighborhoods?: NeighborhoodInputDto[];
}

export class UpdateCityDto extends PartialType(CreateCityDto) {}

/** Response shape. Matches the frontend `City` type; `nameEn` may be null (UI falls back to Arabic). */
export class CityDto {
  @ApiProperty() id!: string;
  @ApiProperty() nameAr!: string;
  @ApiProperty({ type: String, nullable: true }) nameEn!: string | null;
  @ApiProperty() active!: boolean;
  @ApiProperty({ description: 'SAR' }) deliveryFee!: number;
  @ApiProperty() branchesCount!: number;
  @ApiProperty({ type: [String], description: 'Neighborhood names (Arabic)' }) neighborhoods!: string[];
  @ApiProperty({ type: [NeighborhoodDto], description: 'Bilingual neighborhoods, in display order' })
  neighborhoodItems!: NeighborhoodDto[];
}
