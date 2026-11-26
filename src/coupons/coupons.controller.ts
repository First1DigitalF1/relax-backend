import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiConflictResponse, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators.js';
import { ApiAuthErrors, ApiNotFoundError, ApiValidationError, ErrorResponseDto } from '../common/swagger.js';
import { CouponListQueryDto, CreateCouponDto, UpdateCouponDto, type CouponDto } from './dto/coupon.dto.js';
import { CouponsService } from './coupons.service.js';
import { Permissions } from '../rbac/permissions.decorator.js';

/** F1: coupons, ADMIN only. No DELETE: deactivate with PATCH { active: false }. Applying a coupon is F2. */
@ApiTags('coupons')
@Roles('ADMIN')
@ApiAuthErrors()
@Controller('coupons')
export class CouponsController {
  constructor(private readonly coupons: CouponsService) {}

  @Permissions('coupons:read')
  @Get()
  @ApiOkResponse({ description: 'Newest first (at most 200); optional filters: active, q (part of the code)' })
  @ApiValidationError()
  list(@Query() q: CouponListQueryDto): Promise<CouponDto[]> {
    return this.coupons.list(q);
  }

  /** Errors: VALIDATION_FAILED (400), INVALID_DATE_RANGE (400), COUPON_CODE_TAKEN (409). */
  @Permissions('coupons:create')
  @Post()
  @ApiCreatedResponse({ description: 'The created coupon' })
  @ApiValidationError()
  @ApiConflictResponse({ type: ErrorResponseDto, description: 'COUPON_CODE_TAKEN' })
  create(@CurrentUser() actor: AuthUser, @Body() dto: CreateCouponDto): Promise<CouponDto> {
    return this.coupons.create(actor, dto);
  }

  /** Edit, deactivate or reactivate. The code cannot be changed. Errors: as create, plus COUPON_NOT_FOUND (404). */
  @Permissions('coupons:update')
  @Patch(':id')
  @ApiOkResponse({ description: 'The updated coupon' })
  @ApiValidationError()
  @ApiNotFoundError('COUPON_NOT_FOUND')
  update(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body() dto: UpdateCouponDto): Promise<CouponDto> {
    return this.coupons.update(actor, id, dto);
  }
}
