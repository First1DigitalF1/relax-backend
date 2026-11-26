import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiConflictResponse, ApiForbiddenResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators.js';
import { ApiAuthErrors, ApiNotFoundError, ApiValidationError, ErrorResponseDto } from '../common/swagger.js';
import {
  AdminCommissionDto,
  AdminCommissionPageDto,
  AdminCommissionQueryDto,
  CommissionRangeQueryDto,
  CommissionSummaryDto,
  MyCommissionDto,
} from './dto/commission.dto.js';
import { CommissionsService } from './commissions.service.js';
import { Permissions } from '../rbac/permissions.decorator.js';

/** W2-F3: admin commission ledger and payouts. */
@ApiTags('commissions')
@Roles('ADMIN')
@ApiAuthErrors()
@Controller('commissions')
export class CommissionsController {
  constructor(private readonly commissions: CommissionsService) {}

  @Permissions('commissions:read')
  @Get()
  @ApiOkResponse({ type: AdminCommissionPageDto })
  @ApiValidationError()
  list(@Query() query: AdminCommissionQueryDto): Promise<AdminCommissionPageDto> {
    return this.commissions.list(query);
  }

  @Permissions('commissions:read')
  @Get('summary')
  @ApiOkResponse({ type: [CommissionSummaryDto] })
  @ApiValidationError()
  summary(@Query() query: CommissionRangeQueryDto): Promise<CommissionSummaryDto[]> {
    return this.commissions.summary(query);
  }

  @Permissions('commissions:pay')
  @Post(':id/pay')
  @HttpCode(200)
  @ApiOkResponse({ type: AdminCommissionDto })
  @ApiNotFoundError('COMMISSION_NOT_FOUND')
  @ApiConflictResponse({ type: ErrorResponseDto, description: 'COMMISSION_ALREADY_PAID' })
  pay(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<AdminCommissionDto> {
    return this.commissions.pay(user, id);
  }
}

/** W2-F3: the signed-in staff member's own commissions. */
@ApiTags('commissions')
@Roles('STAFF')
@ApiAuthErrors()
@Controller('me/commissions')
export class MyCommissionsController {
  constructor(private readonly commissions: CommissionsService) {}

  @Get()
  @ApiOkResponse({ type: [MyCommissionDto] })
  @ApiValidationError()
  @ApiForbiddenResponse({ type: ErrorResponseDto, description: 'STAFF_PROFILE_NOT_FOUND' })
  listMine(@CurrentUser() user: AuthUser, @Query() query: CommissionRangeQueryDto): Promise<MyCommissionDto[]> {
    return this.commissions.listMine(user.id, query);
  }
}
