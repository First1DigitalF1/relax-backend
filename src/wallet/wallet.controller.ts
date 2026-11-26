import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsNumber, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators.js';
import { ApiAuthErrors, ApiNotFoundError, ApiValidationError } from '../common/swagger.js';
import { Trim } from '../common/validation.js';
import { MAX_MONEY_SAR } from '../pricing/pricing-engine.js';
import { WalletService, type WalletSummaryDto } from './wallet.service.js';
import { Permissions } from '../rbac/permissions.decorator.js';

export class WalletCreditDto {
  @ApiProperty({ example: 50, description: 'SAR, > 0, at most 2 decimals' })
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false }) @Min(0.01) @Max(MAX_MONEY_SAR) amount!: number;
  @ApiProperty({ example: 'تعويض عن تأخير الموعد', minLength: 3, maxLength: 500 })
  @Trim() @IsString() @MinLength(3) @MaxLength(500) reason!: string;
}

/** F6: the signed-in customer's wallet balance and recent entries. */
@ApiTags('wallet')
@Roles('CLIENT')
@ApiAuthErrors()
@Controller('me/wallet')
export class MyWalletController {
  constructor(private readonly wallet: WalletService) {}

  @Get()
  @ApiOkResponse({ description: '{ balance, entries (newest 20) }' })
  get(@CurrentUser() user: AuthUser): Promise<WalletSummaryDto> {
    return this.wallet.summary(user.id);
  }
}

/** F6: ADMIN read of a customer's wallet and manual credits (the only wallet funding in the Beta). */
@ApiTags('wallet')
@Roles('ADMIN')
@ApiAuthErrors()
@Controller('customers/:customerId/wallet')
export class CustomerWalletController {
  constructor(private readonly wallet: WalletService) {}

  @Permissions('wallet:read')
  @Get()
  @ApiOkResponse({ description: '{ balance, entries (newest 20) }' })
  @ApiNotFoundError('CUSTOMER_NOT_FOUND')
  get(@Param('customerId') customerId: string): Promise<WalletSummaryDto> {
    return this.wallet.customerSummary(customerId);
  }

  /** Errors: VALIDATION_FAILED (400), CUSTOMER_NOT_FOUND (404). Audited as WALLET_CREDITED. */
  @Permissions('wallet:credit')
  @Post('credits')
  @ApiCreatedResponse({ description: 'The wallet after the credit: { balance, entries }' })
  @ApiValidationError()
  @ApiNotFoundError('CUSTOMER_NOT_FOUND')
  credit(@CurrentUser() actor: AuthUser, @Param('customerId') customerId: string, @Body() dto: WalletCreditDto): Promise<WalletSummaryDto> {
    return this.wallet.credit(actor, customerId, dto.amount, dto.reason);
  }
}
