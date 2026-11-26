import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiConflictResponse, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators.js';
import { ApiAuthErrors, ApiNotFoundError, ApiValidationError, ErrorResponseDto } from '../common/swagger.js';
import { CreateHolidayDto, HolidayListQueryDto, UpdateHolidayDto, type HolidayDto } from './dto/holiday.dto.js';
import { HolidaysService } from './holidays.service.js';
import { Permissions } from '../rbac/permissions.decorator.js';

/**
 * W2 holidays: ADMIN only (staff see the holidays that apply to them via GET /me/schedule). No DELETE: deactivate
 * with PATCH { active: false }.
 */
@ApiTags('holidays')
@Roles('ADMIN')
@ApiAuthErrors()
@Controller('holidays')
export class HolidaysController {
  constructor(private readonly holidays: HolidaysService) {}

  @Permissions('holidays:read')
  @Get()
  @ApiOkResponse({ description: 'Active holidays (optionally inactive too), oldest first' })
  @ApiValidationError()
  list(@Query() q: HolidayListQueryDto): Promise<HolidayDto[]> {
    return this.holidays.list(q);
  }

  /** Errors: INVALID_DATE_RANGE (400), BRANCH_NOT_FOUND (400), HOLIDAY_OVERLAP (409). */
  @Permissions('holidays:create')
  @Post()
  @ApiCreatedResponse({ description: 'The created holiday' })
  @ApiValidationError()
  @ApiConflictResponse({ type: ErrorResponseDto, description: 'HOLIDAY_OVERLAP' })
  create(@CurrentUser() actor: AuthUser, @Body() dto: CreateHolidayDto): Promise<HolidayDto> {
    return this.holidays.create(actor, dto);
  }

  @Permissions('holidays:update')
  @Patch(':id')
  @ApiValidationError()
  @ApiNotFoundError('HOLIDAY_NOT_FOUND')
  @ApiConflictResponse({ type: ErrorResponseDto, description: 'HOLIDAY_OVERLAP' })
  update(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body() dto: UpdateHolidayDto): Promise<HolidayDto> {
    return this.holidays.update(actor, id, dto);
  }
}
