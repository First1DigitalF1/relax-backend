import { Body, Controller, Get, Param, Patch } from '@nestjs/common';
import { ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsNumber, Max, Min } from 'class-validator';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators.js';
import { ApiAuthErrors, ApiNotFoundError, ApiValidationError } from '../common/swagger.js';
import { LoyaltyService, type LoyaltySettingsDto, type LoyaltySummaryDto } from './loyalty.service.js';
import { Permissions } from '../rbac/permissions.decorator.js';

/** 0 pauses earning; at most 2 decimals (e.g. 0.5 point per SAR). */
export class UpdateLoyaltySettingsDto {
  @ApiProperty({ example: 1 }) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) pointsPerSar!: number;
}

/** F5: the signed-in customer's points balance and recent ledger entries. */
@ApiTags('loyalty')
@Roles('CLIENT')
@ApiAuthErrors()
@Controller('me/loyalty')
export class MyLoyaltyController {
  constructor(private readonly loyalty: LoyaltyService) {}

  @Get()
  @ApiOkResponse({ description: '{ balance, entries (newest 20) }' })
  get(@CurrentUser() user: AuthUser): Promise<LoyaltySummaryDto> {
    return this.loyalty.summary(user.id);
  }
}

/** F5: ADMIN read of one customer's loyalty (read-only). */
@ApiTags('loyalty')
@Roles('ADMIN')
@ApiAuthErrors()
@Controller('customers/:customerId/loyalty')
export class CustomerLoyaltyController {
  constructor(private readonly loyalty: LoyaltyService) {}

  @Permissions('loyalty:read')
  @Get()
  @ApiOkResponse({ description: '{ balance, entries (newest 20) }' })
  @ApiNotFoundError('CUSTOMER_NOT_FOUND')
  get(@Param('customerId') customerId: string): Promise<LoyaltySummaryDto> {
    return this.loyalty.customerSummary(customerId);
  }
}

/** F5: ADMIN earning rate. Applies to future earnings only. */
@ApiTags('loyalty')
@Roles('ADMIN')
@ApiAuthErrors()
@Controller('loyalty/settings')
export class LoyaltySettingsController {
  constructor(private readonly loyalty: LoyaltyService) {}

  @Permissions('loyalty:read')
  @Get()
  @ApiOkResponse({ description: '{ pointsPerSar, updatedAt }' })
  get(): Promise<LoyaltySettingsDto> {
    return this.loyalty.getSettings();
  }

  @Permissions('loyalty:adjust')
  @Patch()
  @ApiOkResponse({ description: '{ pointsPerSar, updatedAt }' })
  @ApiValidationError()
  update(@CurrentUser() actor: AuthUser, @Body() dto: UpdateLoyaltySettingsDto): Promise<LoyaltySettingsDto> {
    return this.loyalty.updateSettings(actor, dto.pointsPerSar);
  }
}
