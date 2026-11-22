import { Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, type AuthUser } from '../auth/auth.decorators.js';
import { ApiAuthErrors, ApiNotFoundError, ApiValidationError } from '../common/swagger.js';
import { NotificationQueryDto } from './notifications.controller.js';
import { NotificationsService, type NotificationDto } from './notifications.service.js';

/**
 * P7: a customer's own in-app notifications. Same NotificationsService as the staff routes (every query is scoped to
 * the caller's user id; another user's notification is 404); only the role differs (staff keep /me/notifications).
 */
@ApiTags('me')
@Roles('CLIENT')
@ApiAuthErrors()
@Controller('me/customer-notifications')
export class CustomerNotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ApiOkResponse({ description: 'Own notifications, newest first' })
  @ApiValidationError()
  list(@CurrentUser() user: AuthUser, @Query() q: NotificationQueryDto): Promise<NotificationDto[]> {
    return this.notifications.list(user.id, q);
  }

  @Get('unread-count')
  unreadCount(@CurrentUser() user: AuthUser): Promise<{ unread: number }> {
    return this.notifications.unreadCount(user.id);
  }

  @Post('read-all')
  @HttpCode(200)
  markAllRead(@CurrentUser() user: AuthUser): Promise<{ updated: number }> {
    return this.notifications.markAllRead(user.id);
  }

  @Post(':id/read')
  @HttpCode(200)
  @ApiNotFoundError('NOTIFICATION_NOT_FOUND (also for another user’s notification)')
  markRead(@CurrentUser() user: AuthUser, @Param('id') id: string): Promise<NotificationDto> {
    return this.notifications.markRead(user.id, id);
  }
}
