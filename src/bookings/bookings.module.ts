import { Module } from '@nestjs/common';
import { AvailabilityModule } from '../availability/availability.module.js';
import { CustomerNotificationsModule } from '../notifications/customer-notifications.module.js';
import { BookingsController, MyBookingsController, StaffBookingsController } from './bookings.controller.js';
import { BookingsService } from './bookings.service.js';

/** P4: bookings (payments are P5). */
@Module({
  imports: [AvailabilityModule, CustomerNotificationsModule],
  controllers: [BookingsController, MyBookingsController, StaffBookingsController],
  providers: [BookingsService],
})
export class BookingsModule {}
