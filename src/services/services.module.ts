import { Module } from '@nestjs/common';
import { ServiceCategoriesController } from './service-categories.controller.js';
import { ServicesController } from './services.controller.js';
import { ServicesService } from './services.service.js';

@Module({ controllers: [ServicesController, ServiceCategoriesController], providers: [ServicesService] })
export class ServicesModule {}
