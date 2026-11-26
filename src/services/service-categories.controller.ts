import { Body, Controller, Get, Param, Patch, Post, Put } from '@nestjs/common';
import { ApiConflictResponse, ApiCreatedResponse, ApiExtraModels, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public, Roles, type AuthUser } from '../auth/auth.decorators.js';
import { ApiAuthErrors, ApiNotFoundError, ApiRateLimitError, ApiValidationError, ErrorResponseDto } from '../common/swagger.js';
import {
  CreateServiceCategoryDto,
  ReorderServiceCategoriesDto,
  ServiceCategoryAdminDto,
  ServiceCategoryDto,
  UpdateServiceCategoryDto,
} from './dto/service-category.dto.js';
import { ServiceCategoriesService } from './service-categories.service.js';
import { Permissions } from '../rbac/permissions.decorator.js';

/**
 * Service categories. Never deleted (no DELETE route); archive with PATCH `{ active: false }`,
 * which is refused while the category still has active services.
 */
@ApiTags('service-categories')
@ApiExtraModels(ServiceCategoryAdminDto)
@Controller('service-categories')
export class ServiceCategoriesController {
  constructor(private readonly categories: ServiceCategoriesService) {}

  /**
   * Public: active categories only, public shape. Admin token: all categories (inactive included)
   * plus `servicesCount` / `activeServicesCount`. Small table, not paginated.
   */
  @Public()
  @Get()
  @ApiOkResponse({ type: [ServiceCategoryDto], description: 'Admin callers get ServiceCategoryAdminDto items' })
  @ApiRateLimitError()
  list(@CurrentUser() user?: AuthUser): Promise<ServiceCategoryDto[] | ServiceCategoryAdminDto[]> {
    return this.categories.list(user);
  }

  /** Errors: CATEGORY_SLUG_TAKEN (409). */
  @Permissions('categories:create')
  @Roles('ADMIN')
  @Post()
  @ApiCreatedResponse({ type: ServiceCategoryAdminDto })
  @ApiValidationError()
  @ApiConflictResponse({ type: ErrorResponseDto, description: 'CATEGORY_SLUG_TAKEN' })
  @ApiAuthErrors()
  create(@Body() dto: CreateServiceCategoryDto): Promise<ServiceCategoryAdminDto> {
    return this.categories.create(dto);
  }

  /** Full order of all categories; `ids` must be exactly every category id (else 400 CATEGORY_ORDER_MISMATCH). */
  @Permissions('categories:update')
  @Roles('ADMIN')
  @Put('order')
  @ApiOkResponse({ type: [ServiceCategoryAdminDto] })
  @ApiValidationError()
  @ApiAuthErrors()
  reorder(@Body() dto: ReorderServiceCategoriesDto): Promise<ServiceCategoryAdminDto[]> {
    return this.categories.reorder(dto);
  }

  /** Partial update. Errors: CATEGORY_NOT_FOUND (404), CATEGORY_SLUG_TAKEN / CATEGORY_HAS_ACTIVE_SERVICES (409). */
  @Roles('ADMIN')
  @Patch(':id')
  @ApiOkResponse({ type: ServiceCategoryAdminDto })
  @ApiValidationError()
  @ApiNotFoundError('CATEGORY_NOT_FOUND')
  @ApiConflictResponse({
    type: ErrorResponseDto,
    description: 'CATEGORY_SLUG_TAKEN, or CATEGORY_HAS_ACTIVE_SERVICES (details: activeServiceCount, activeServiceIds)',
  })
  @Permissions('categories:update')
  @ApiAuthErrors()
  update(@Param('id') id: string, @Body() dto: UpdateServiceCategoryDto): Promise<ServiceCategoryAdminDto> {
    return this.categories.update(id, dto);
  }
}
