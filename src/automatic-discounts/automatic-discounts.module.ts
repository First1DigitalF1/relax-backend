import { Module } from '@nestjs/common';
import { AutomaticDiscountsController } from './automatic-discounts.controller.js';
import { AutomaticDiscountsService } from './automatic-discounts.service.js';
import { OffersController } from './offers.controller.js';

@Module({ controllers: [AutomaticDiscountsController, OffersController], providers: [AutomaticDiscountsService] })
export class AutomaticDiscountsModule {}
