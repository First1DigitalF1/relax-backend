import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import { NormalizeEmail } from '../../common/validation.js';

export class LoginDto {
  @ApiProperty({ example: 'admin@relax.sa' })
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ example: '********' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  password!: string;
}
