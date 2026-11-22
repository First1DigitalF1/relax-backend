import { Module } from '@nestjs/common';
import { AvailabilityController, BranchHoursController } from './availability.controller.js';
import { PrismaBookingsBusySource } from '../bookings/bookings-busy.source.js';
import { AvailabilityService, STAFF_BUSY_SOURCE } from './availability.service.js';

/** P3 availability; P4 binds STAFF_BUSY_SOURCE to active bookings so booked staff time is never offered. */
@Module({
  controllers: [AvailabilityController, BranchHoursController],
  providers: [AvailabilityService, { provide: STAFF_BUSY_SOURCE, useClass: PrismaBookingsBusySource }],
  exports: [AvailabilityService],
})
export class AvailabilityModule {}
