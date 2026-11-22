import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiConflictResponse, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators.js';
import { ApiAuthErrors, ApiNotFoundError, ApiValidationError, ErrorResponseDto } from '../common/swagger.js';
import {
  CreateScheduleExceptionDto,
  CreateStaffAccountDto,
  CreateStaffDto,
  CreateTimeOffDto,
  LinkStaffAccountDto,
  ResetStaffPasswordDto,
  ScheduleQueryDto,
  SetStaffServicesDto,
  SetWeeklyScheduleDto,
  StaffListQueryDto,
  UpdateStaffDto,
} from './dto/staff.dto.js';
import {
  StaffScheduleService,
  type ScheduleExceptionDto,
  type ShiftDto,
  type StaffScheduleDto,
  type TimeOffDto,
} from './staff-schedule.service.js';
import { StaffService, type StaffAdminDto } from './staff.service.js';

/**
 * W2 staff management: ADMIN only. There is deliberately no public staff listing (no public staff picker/directory).
 * Staff are never deleted (deactivate); schedule records are cancelled, never deleted.
 */
@ApiTags('staff')
@Roles('ADMIN')
@ApiAuthErrors()
@Controller('staff')
export class StaffController {
  constructor(
    private readonly staff: StaffService,
    private readonly schedules: StaffScheduleService,
  ) {}

  // ── Profiles and status ──

  @Get()
  @ApiOkResponse({ description: 'All staff (admin view, includes private contact details and commission)' })
  @ApiValidationError()
  list(@Query() q: StaffListQueryDto): Promise<StaffAdminDto[]> {
    return this.staff.list(q);
  }

  @Get(':id')
  @ApiNotFoundError('STAFF_NOT_FOUND')
  get(@Param('id') id: string): Promise<StaffAdminDto> {
    return this.staff.get(id);
  }

  /** Errors: BRANCH_NOT_FOUND / BRANCH_INACTIVE (400), SERVICE_NOT_FOUND (400). */
  @Post()
  @ApiCreatedResponse({ description: 'The created staff profile (admin view)' })
  @ApiValidationError()
  create(@CurrentUser() actor: AuthUser, @Body() dto: CreateStaffDto): Promise<StaffAdminDto> {
    return this.staff.create(actor, dto);
  }

  /** Profile fields, branch (null = unassign) and commission rate. Services: PUT /staff/:id/services. */
  @Patch(':id')
  @ApiValidationError()
  @ApiNotFoundError('STAFF_NOT_FOUND')
  update(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body() dto: UpdateStaffDto): Promise<StaffAdminDto> {
    return this.staff.update(actor, id, dto);
  }

  /** Also disables the linked login account immediately. */
  @Post(':id/deactivate')
  @HttpCode(200)
  @ApiNotFoundError('STAFF_NOT_FOUND')
  deactivate(@CurrentUser() actor: AuthUser, @Param('id') id: string): Promise<StaffAdminDto> {
    return this.staff.deactivate(actor, id);
  }

  @Post(':id/reactivate')
  @HttpCode(200)
  @ApiNotFoundError('STAFF_NOT_FOUND')
  reactivate(@CurrentUser() actor: AuthUser, @Param('id') id: string): Promise<StaffAdminDto> {
    return this.staff.reactivate(actor, id);
  }

  @Put(':id/services')
  @ApiValidationError()
  @ApiNotFoundError('STAFF_NOT_FOUND')
  setServices(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body() dto: SetStaffServicesDto): Promise<StaffAdminDto> {
    return this.staff.setServices(actor, id, dto);
  }

  // ── Login account ──

  /** New STAFF account with a temporary password. Errors: STAFF_INACTIVE, STAFF_ACCOUNT_ALREADY_LINKED, EMAIL_TAKEN (409). */
  @Post(':id/account')
  @ApiValidationError()
  @ApiNotFoundError('STAFF_NOT_FOUND')
  @ApiConflictResponse({ type: ErrorResponseDto, description: 'STAFF_INACTIVE, STAFF_ACCOUNT_ALREADY_LINKED, EMAIL_TAKEN' })
  createAccount(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body() dto: CreateStaffAccountDto): Promise<StaffAdminDto> {
    return this.staff.createAccount(actor, id, dto);
  }

  /** Link an existing STAFF account. Errors: USER_NOT_FOUND (404), USER_NOT_STAFF_ROLE / USER_ALREADY_LINKED / STAFF_ACCOUNT_ALREADY_LINKED (409). */
  @Post(':id/account/link')
  @HttpCode(200)
  @ApiValidationError()
  @ApiNotFoundError('STAFF_NOT_FOUND, USER_NOT_FOUND')
  linkAccount(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body() dto: LinkStaffAccountDto): Promise<StaffAdminDto> {
    return this.staff.linkAccount(actor, id, dto);
  }

  /** Unlink and disable the account (no hard delete). Error: STAFF_ACCOUNT_NOT_LINKED (409). */
  @Delete(':id/account')
  @ApiNotFoundError('STAFF_NOT_FOUND')
  unlinkAccount(@CurrentUser() actor: AuthUser, @Param('id') id: string): Promise<StaffAdminDto> {
    return this.staff.unlinkAccount(actor, id);
  }

  /** Issue a new temporary password (must be changed at next login). Error: STAFF_ACCOUNT_NOT_LINKED (409). */
  @Post(':id/account/reset-password')
  @HttpCode(200)
  @ApiValidationError()
  @ApiNotFoundError('STAFF_NOT_FOUND')
  resetPassword(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body() dto: ResetStaffPasswordDto): Promise<StaffAdminDto> {
    return this.staff.resetPassword(actor, id, dto);
  }

  // ── Schedule ──

  @Get(':id/schedule')
  @ApiValidationError()
  @ApiNotFoundError('STAFF_NOT_FOUND')
  getSchedule(@Param('id') id: string, @Query() q: ScheduleQueryDto): Promise<StaffScheduleDto> {
    return this.schedules.getSchedule(id, q.from);
  }

  /** Replace the weekly shifts. Errors: SCHEDULE_INVALID_TIME_RANGE / SCHEDULE_SHIFT_OVERLAP (400). */
  @Put(':id/schedule/weekly')
  @ApiValidationError()
  @ApiNotFoundError('STAFF_NOT_FOUND')
  setWeekly(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body() dto: SetWeeklyScheduleDto): Promise<ShiftDto[]> {
    return this.schedules.setWeekly(actor, id, dto);
  }

  /** Errors: INVALID_DATE_RANGE / SCHEDULE_INVALID_TIME_RANGE (400), SCHEDULE_EXCEPTION_DATE_TAKEN (409). */
  @Post(':id/schedule/exceptions')
  @ApiValidationError()
  @ApiNotFoundError('STAFF_NOT_FOUND')
  createException(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Body() dto: CreateScheduleExceptionDto,
  ): Promise<ScheduleExceptionDto> {
    return this.schedules.createException(actor, id, dto);
  }

  @Post(':id/schedule/exceptions/:exceptionId/cancel')
  @HttpCode(200)
  @ApiNotFoundError('STAFF_NOT_FOUND, SCHEDULE_EXCEPTION_NOT_FOUND')
  cancelException(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Param('exceptionId') exceptionId: string,
  ): Promise<ScheduleExceptionDto> {
    return this.schedules.cancelException(actor, id, exceptionId);
  }

  /** Errors: INVALID_DATE_RANGE / SCHEDULE_INVALID_TIME_RANGE (400), TIME_OFF_OVERLAP (409). */
  @Post(':id/time-off')
  @ApiValidationError()
  @ApiNotFoundError('STAFF_NOT_FOUND')
  createTimeOff(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body() dto: CreateTimeOffDto): Promise<TimeOffDto> {
    return this.schedules.createTimeOff(actor, id, dto);
  }

  @Post(':id/time-off/:timeOffId/cancel')
  @HttpCode(200)
  @ApiNotFoundError('STAFF_NOT_FOUND, TIME_OFF_NOT_FOUND')
  cancelTimeOff(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Param('timeOffId') timeOffId: string): Promise<TimeOffDto> {
    return this.schedules.cancelTimeOff(actor, id, timeOffId);
  }
}
