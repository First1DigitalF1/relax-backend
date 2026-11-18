import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiForbiddenResponse, ApiOkResponse, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { LoginRateLimit } from '../common/rate-limit.js';
import { ApiAuthErrors, ApiRateLimitError, ApiValidationError, ErrorResponseDto } from '../common/swagger.js';
import { CurrentUser, Public, type AuthUser } from './auth.decorators.js';
import { AuthService } from './auth.service.js';
import { AuthUserDto, LoginResponseDto } from './dto/auth-user.dto.js';
import { LoginDto } from './dto/login.dto.js';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /** Email + password login (admin/staff). Limited to 5 attempts per minute per IP + email. */
  @Public()
  @LoginRateLimit()
  @Post('login')
  @HttpCode(200)
  @ApiOkResponse({ type: LoginResponseDto })
  @ApiValidationError()
  @ApiUnauthorizedResponse({ type: ErrorResponseDto, description: 'AUTH_INVALID_CREDENTIALS' })
  @ApiForbiddenResponse({ type: ErrorResponseDto, description: 'AUTH_ACCOUNT_DISABLED' })
  @ApiRateLimitError()
  login(@Body() dto: LoginDto): Promise<LoginResponseDto> {
    return this.auth.login(dto.email, dto.password);
  }

  @Get('me')
  @ApiOkResponse({ type: AuthUserDto })
  @ApiAuthErrors()
  me(@CurrentUser() user: AuthUser): Promise<AuthUserDto> {
    return this.auth.me(user.id);
  }
}
