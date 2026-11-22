import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { Trim } from '../../common/validation.js';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, PASSWORD_PATTERN } from '../password-policy.js';

const normalizeEmail = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value);
const PASSWORD_DESCRIPTION = `${PASSWORD_MIN_LENGTH}-${PASSWORD_MAX_LENGTH} characters, at least one letter and one digit`;

export class RegisterCustomerDto {
  @ApiProperty({ example: 'سارة أحمد' })
  @Trim()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name!: string;

  @ApiProperty({ example: 'sara@example.com' })
  @Transform(normalizeEmail)
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({ description: PASSWORD_DESCRIPTION })
  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH)
  @MaxLength(PASSWORD_MAX_LENGTH)
  @Matches(PASSWORD_PATTERN)
  password!: string;
}

export class EmailOnlyDto {
  @ApiProperty({ example: 'sara@example.com' })
  @Transform(normalizeEmail)
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

/** Raw tokens are 43-character base64url strings (32 random bytes). */
export class TokenDto {
  @ApiProperty()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  token!: string;
}

export class ResetPasswordDto extends TokenDto {
  @ApiProperty({ description: PASSWORD_DESCRIPTION })
  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH)
  @MaxLength(PASSWORD_MAX_LENGTH)
  @Matches(PASSWORD_PATTERN)
  newPassword!: string;
}

/** Same body for every outcome, so responses never reveal whether an account exists. */
export class AcceptedResponseDto {
  @ApiProperty({ example: true }) accepted!: true;
}
