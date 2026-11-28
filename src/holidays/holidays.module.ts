import { Module } from '@nestjs/common';
import { BlockedPeriodsController } from './blocked-periods.controller.js';
import { BlockedPeriodsService } from './blocked-periods.service.js';
import { HolidaysController } from './holidays.controller.js';
import { HolidaysService } from './holidays.service.js';

@Module({ controllers: [HolidaysController, BlockedPeriodsController], providers: [HolidaysService, BlockedPeriodsService] })
export class HolidaysModule {}
