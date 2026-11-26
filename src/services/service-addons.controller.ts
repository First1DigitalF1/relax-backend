import { Body, Controller, Get, Param, Patch, Post, Put } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Roles } from '../auth/auth.decorators.js';
import { ApiAuthErrors, ApiNotFoundError, ApiValidationError } from '../common/swagger.js';
import {
  CreateServiceAddonDto,
  ReorderServiceAddonsDto,
  ServiceAddonAdminDto,
  UpdateServiceAddonDto,
} from './dto/service-addon.dto.js';
import { ServiceAddonsService } from './service-addons.service.js';
import { Permissions } from '../rbac/permissions.decorator.js';

/**
 * Admin management of a service's add-ons. No DELETE: deactivate with PATCH `{ active: false }`.
 * The public catalog keeps reading active add-ons through GET /services.
 */
@ApiTags('service-addons')
@Roles('ADMIN')
@ApiAuthErrors()
@Controller('services/:serviceId/addons')
export class ServiceAddonsController {
  constructor(private readonly addons: ServiceAddonsService) {}

  /** All add-ons of the service, inactive included, in display order. */
  @Permissions('add-ons:read')
  @Get()
  @ApiOkResponse({ type: [ServiceAddonAdminDto] })
  @ApiNotFoundError('SERVICE_NOT_FOUND')
  list(@Param('serviceId') serviceId: string): Promise<ServiceAddonAdminDto[]> {
    return this.addons.list(serviceId);
  }

  @Permissions('add-ons:create')
  @Post()
  @ApiCreatedResponse({ type: ServiceAddonAdminDto })
  @ApiValidationError()
  @ApiNotFoundError('SERVICE_NOT_FOUND')
  create(@Param('serviceId') serviceId: string, @Body() dto: CreateServiceAddonDto): Promise<ServiceAddonAdminDto> {
    return this.addons.create(serviceId, dto);
  }

  /** Edit names, descriptions, price, duration, order, active. */
  @Permissions('add-ons:update')
  @Patch(':id')
  @ApiOkResponse({ type: ServiceAddonAdminDto })
  @ApiValidationError()
  @ApiNotFoundError('SERVICE_NOT_FOUND or ADDON_NOT_FOUND (also when the add-on belongs to another service)')
  update(
    @Param('serviceId') serviceId: string,
    @Param('id') id: string,
    @Body() dto: UpdateServiceAddonDto,
  ): Promise<ServiceAddonAdminDto> {
    return this.addons.update(serviceId, id, dto);
  }

  /** Full order; `ids` must be exactly the service's add-ons (else 400 ADDON_ORDER_MISMATCH). */
  @Permissions('add-ons:update')
  @Put('order')
  @ApiOkResponse({ type: [ServiceAddonAdminDto] })
  @ApiValidationError()
  @ApiNotFoundError('SERVICE_NOT_FOUND')
  reorder(@Param('serviceId') serviceId: string, @Body() dto: ReorderServiceAddonsDto): Promise<ServiceAddonAdminDto[]> {
    return this.addons.reorder(serviceId, dto);
  }
}
