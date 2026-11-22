import { Module } from '@nestjs/common';
import { MailModule } from '../mail/mail.module.js';
import { CustomerNotificationsController } from './customer-notifications.controller.js';
import { CustomerNotifier } from './customer-notifier.service.js';

/** P7: customer notifications (routes + notifier used by bookings and payments). NotificationsService is global. */
@Module({
  imports: [MailModule],
  controllers: [CustomerNotificationsController],
  providers: [CustomerNotifier],
  exports: [CustomerNotifier],
})
export class CustomerNotificationsModule {}
