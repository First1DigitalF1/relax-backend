import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators.js';
import { ApiAuthErrors, ApiNotFoundError, ApiValidationError } from '../common/swagger.js';
import { AutomaticDiscountsService } from './automatic-discounts.service.js';
import {
  AutomaticDiscountListQueryDto,
  CreateAutomaticDiscountDto,
  UpdateAutomaticDiscountDto,
  type AutomaticDiscountDto,
} from './dto/automatic-discount.dto.js';
import { Permissions } from '../rbac/permissions.decorator.js';

/** F4: automatic discounts (offers without a code), ADMIN only. No DELETE: deactivate with PATCH { active: false }. */
@ApiTags('automatic-discounts')
@Roles('ADMIN')
@ApiAuthErrors()
@Controller('automatic-discounts')
export class AutomaticDiscountsController {
  constructor(private readonly discounts: AutomaticDiscountsService) {}

  @Permissions('offers:read')
  @Get()
  @ApiOkResponse({ description: 'Newest first (at most 200); optional filter: active' })
  @ApiValidationError()
  list(@Query() q: AutomaticDiscountListQueryDto): Promise<AutomaticDiscountDto[]> {
    return this.discounts.list(q);
  }

  /** Errors: VALIDATION_FAILED (400), INVALID_DATE_RANGE (400). */
  @Permissions('offers:create')
  @Post()
  @ApiCreatedResponse({ description: 'The created automatic discount' })
  @ApiValidationError()
  create(@CurrentUser() actor: AuthUser, @Body() dto: CreateAutomaticDiscountDto): Promise<AutomaticDiscountDto> {
    return this.discounts.create(actor, dto);
  }

  /** Edit, deactivate or reactivate. Errors: as create, plus AUTOMATIC_DISCOUNT_NOT_FOUND (404). */
  @Permissions('offers:update')
  @Patch(':id')
  @ApiOkResponse({ description: 'The updated automatic discount' })
  @ApiValidationError()
  @ApiNotFoundError('AUTOMATIC_DISCOUNT_NOT_FOUND')
  update(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body() dto: UpdateAutomaticDiscountDto): Promise<AutomaticDiscountDto> {
    return this.discounts.update(actor, id, dto);
  }
}
