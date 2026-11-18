import { Module } from '@nestjs/common';
import { ServiceCategoriesController } from './service-categories.controller.js';
import { ServiceHighlightsController } from './service-highlights.controller.js';
import { ServiceHighlightsService } from './service-highlights.service.js';
import { ServicesController } from './services.controller.js';
import { ServicesService } from './services.service.js';

@Module({
  controllers: [ServicesController, ServiceCategoriesController, ServiceHighlightsController],
  providers: [ServicesService, ServiceHighlightsService],
})
export class ServicesModule {}
