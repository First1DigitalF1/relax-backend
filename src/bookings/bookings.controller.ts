import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiConflictResponse, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators.js';
import { ApiAuthErrors, ApiNotFoundError, ApiValidationError, ErrorResponseDto } from '../common/swagger.js';
import { BookingsService } from './bookings.service.js';
import {
  AdminBookingDto,
  AdminBookingQueryDto,
  CancelBookingDto,
  CreateBookingDto,
  CustomerBookingDto,
  UpdateBookingStatusDto,
} from './dto/booking.dto.js';

/** P4: create (verified customers) and admin management. */
@ApiTags('bookings')
@ApiAuthErrors()
@Controller('bookings')
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Roles('CLIENT')
  @Post()
  @ApiCreatedResponse({ type: CustomerBookingDto })
  @ApiValidationError()
  @ApiNotFoundError('SERVICE_NOT_FOUND or BRANCH_NOT_FOUND')
  @ApiConflictResponse({ type: ErrorResponseDto, description: 'BOOKING_SLOT_UNAVAILABLE' })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateBookingDto): Promise<CustomerBookingDto> {
    return this.bookings.create(user, dto);
  }

  @Roles('ADMIN')
  @Get()
  @ApiOkResponse({ type: [AdminBookingDto] })
  list(@Query() query: AdminBookingQueryDto): Promise<AdminBookingDto[]> {
    return this.bookings.list(query);
  }

  @Roles('ADMIN')
  @Get(':id')
  @ApiOkResponse({ type: AdminBookingDto })
  @ApiNotFoundError('BOOKING_NOT_FOUND')
  get(@Param('id') id: string): Promise<AdminBookingDto> {
    return this.bookings.get(id);
  }

  @Roles('ADMIN')
  @Patch(':id/status')
  @ApiOkResponse({ type: AdminBookingDto })
  @ApiValidationError()
  @ApiNotFoundError('BOOKING_NOT_FOUND')
  @ApiConflictResponse({ type: ErrorResponseDto, description: 'BOOKING_INVALID_TRANSITION' })
  updateStatus(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: UpdateBookingStatusDto): Promise<AdminBookingDto> {
    return this.bookings.updateStatus(user, id, dto.status, dto.reason);
  }
}

/** P4: the caller's own bookings only (CLIENT). */
@ApiTags('bookings')
@Roles('CLIENT')
@ApiAuthErrors()
@Controller('me/bookings')
export class MyBookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Get()
  @ApiOkResponse({ type: [CustomerBookingDto] })
  list(@CurrentUser() user: AuthUser): Promise<CustomerBookingDto[]> {
    return this.bookings.listOwn(user.id);
  }

  @Get(':id')
  @ApiOkResponse({ type: CustomerBookingDto })
  @ApiNotFoundError('BOOKING_NOT_FOUND (also for another customer\'s booking)')
  get(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<CustomerBookingDto> {
    return this.bookings.getOwn(user.id, id);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @ApiOkResponse({ type: CustomerBookingDto })
  @ApiNotFoundError('BOOKING_NOT_FOUND')
  @ApiConflictResponse({ type: ErrorResponseDto, description: 'BOOKING_CANNOT_CANCEL' })
  cancel(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: CancelBookingDto): Promise<CustomerBookingDto> {
    return this.bookings.cancelOwn(user, id, dto.reason);
  }
}
