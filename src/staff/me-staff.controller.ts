import { Controller, Get, Query } from '@nestjs/common';
import { ApiForbiddenResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators.js';
import { ApiAuthErrors, ApiValidationError, ErrorResponseDto } from '../common/swagger.js';
import { ScheduleQueryDto } from './dto/staff.dto.js';
import { StaffScheduleService, type StaffScheduleDto } from './staff-schedule.service.js';
import { StaffService, type StaffSelfDto } from './staff.service.js';

/**
 * W2 staff self-service (STAFF only): always the caller's own linked, active profile — the staff id comes from the
 * token's user, never from the request, so another staff member's data cannot be addressed. Read-only.
 */
@ApiTags('me')
@Roles('STAFF')
@ApiAuthErrors()
@ApiForbiddenResponse({ type: ErrorResponseDto, description: 'STAFF_PROFILE_NOT_FOUND, PASSWORD_CHANGE_REQUIRED' })
@Controller('me')
export class MeStaffController {
  constructor(
    private readonly staff: StaffService,
    private readonly schedules: StaffScheduleService,
  ) {}

  /** Own profile, including the read-only commission rate. */
  @Get('staff')
  @ApiOkResponse({ description: 'Own staff profile' })
  getOwn(@CurrentUser() user: AuthUser): Promise<StaffSelfDto> {
    return this.staff.getOwn(user.id);
  }

  /** Own weekly shifts, upcoming exceptions, time off and applicable holidays (Asia/Riyadh). */
  @Get('schedule')
  @ApiOkResponse({ description: 'Own schedule' })
  @ApiValidationError()
  getSchedule(@CurrentUser() user: AuthUser, @Query() q: ScheduleQueryDto): Promise<StaffScheduleDto> {
    return this.schedules.getOwnSchedule(user.id, q.from);
  }
}
