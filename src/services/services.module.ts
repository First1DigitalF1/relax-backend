import { Module } from '@nestjs/common';
import { ServiceAddonsController } from './service-addons.controller.js';
import { ServiceAddonsService } from './service-addons.service.js';
import { ServiceCategoriesController } from './service-categories.controller.js';
import { ServiceCategoriesService } from './service-categories.service.js';
import { ServiceHighlightsController } from './service-highlights.controller.js';
import { ServiceHighlightsService } from './service-highlights.service.js';
import { ServicesController } from './services.controller.js';
import { ServicesService } from './services.service.js';

@Module({
  controllers: [ServicesController, ServiceCategoriesController, ServiceHighlightsController, ServiceAddonsController],
  providers: [ServicesService, ServiceHighlightsService, ServiceAddonsService, ServiceCategoriesService],
})
export class ServicesModule {}
