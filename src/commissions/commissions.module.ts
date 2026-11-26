import { Module } from '@nestjs/common';
import { CommissionsController, MyCommissionsController } from './commissions.controller.js';
import { CommissionsService } from './commissions.service.js';

/** W2-F3: staff commissions (earned in the booking/payment transactions; read and paid out here). */
@Module({
  controllers: [CommissionsController, MyCommissionsController],
  providers: [CommissionsService],
})
export class CommissionsModule {}
