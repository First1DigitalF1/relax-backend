import { Body, Controller, Param, Patch, Post, Put } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Roles } from '../auth/auth.decorators.js';
import { ApiAuthErrors, ApiNotFoundError, ApiValidationError } from '../common/swagger.js';
import {
  CreateServiceHighlightDto,
  ReorderServiceHighlightsDto,
  ServiceHighlightDto,
  UpdateServiceHighlightDto,
} from './dto/service-highlight.dto.js';
import { ServiceHighlightsService } from './service-highlights.service.js';

/**
 * Admin management of a service's benefits (BENEFIT) and home-kit includes (INCLUDE).
 * No DELETE: deactivate with PATCH `{ active: false }`. Public reads stay on GET /services.
 */
@ApiTags('service-highlights')
@Roles('ADMIN')
@ApiAuthErrors()
@Controller('services/:serviceId/highlights')
export class ServiceHighlightsController {
  constructor(private readonly highlights: ServiceHighlightsService) {}

  @Post()
  @ApiCreatedResponse({ type: ServiceHighlightDto })
  @ApiValidationError()
  @ApiNotFoundError('SERVICE_NOT_FOUND')
  create(@Param('serviceId') serviceId: string, @Body() dto: CreateServiceHighlightDto): Promise<ServiceHighlightDto> {
    return this.highlights.create(serviceId, dto);
  }

  /** Edit text/order/active. Deactivate = `{ active: false }`. */
  @Patch(':id')
  @ApiOkResponse({ type: ServiceHighlightDto })
  @ApiValidationError()
  @ApiNotFoundError('SERVICE_NOT_FOUND or HIGHLIGHT_NOT_FOUND (also when the highlight belongs to another service)')
  update(
    @Param('serviceId') serviceId: string,
    @Param('id') id: string,
    @Body() dto: UpdateServiceHighlightDto,
  ): Promise<ServiceHighlightDto> {
    return this.highlights.update(serviceId, id, dto);
  }

  /** Full order for one kind; `ids` must be exactly that kind's highlights (else 400 HIGHLIGHT_ORDER_MISMATCH). */
  @Put('order')
  @ApiOkResponse({ type: [ServiceHighlightDto] })
  @ApiValidationError()
  @ApiNotFoundError('SERVICE_NOT_FOUND')
  reorder(@Param('serviceId') serviceId: string, @Body() dto: ReorderServiceHighlightsDto): Promise<ServiceHighlightDto[]> {
    return this.highlights.reorder(serviceId, dto);
  }
}
