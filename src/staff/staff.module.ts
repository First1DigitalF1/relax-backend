import { Module } from '@nestjs/common';
import { MeStaffController } from './me-staff.controller.js';
import { StaffScheduleService } from './staff-schedule.service.js';
import { StaffController } from './staff.controller.js';
import { StaffService } from './staff.service.js';

@Module({
  controllers: [StaffController, MeStaffController],
  providers: [StaffService, StaffScheduleService],
  exports: [StaffService],
})
export class StaffModule {}
