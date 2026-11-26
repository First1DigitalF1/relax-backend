import { Body, Controller, Get, Param, Patch, Post, Put } from '@nestjs/common';
import { ApiConflictResponse, ApiCreatedResponse, ApiExtraModels, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public, Roles, type AuthUser } from '../auth/auth.decorators.js';
import {
  ApiAuthErrors,
  ApiNotFoundError,
  ApiRateLimitError,
  ApiValidationError,
  ErrorResponseDto,
} from '../common/swagger.js';
import { CreatePackageDto, ReorderPackagesDto, UpdatePackageDto } from './dto/package-write.dto.js';
import { PackageAdminDto, PackageDto } from './dto/package.dto.js';
import { PackagesService } from './packages.service.js';
import { Permissions } from '../rbac/permissions.decorator.js';

/**
 * Service packages. Visitors see active packages whose services are all available (service active AND its
 * category active); an admin token returns every package with PackageAdminDto fields.
 * Writes are ADMIN only. There is no DELETE: archive with PATCH `{ active: false }`.
 */
@ApiTags('packages')
@ApiExtraModels(PackageAdminDto)
@Controller('packages')
export class PackagesController {
  constructor(private readonly packages: PackagesService) {}

  /** Small table, not paginated. */
  @Public()
  @Get()
  @ApiOkResponse({ type: [PackageDto], description: 'Admin callers get PackageAdminDto items (all packages)' })
  @ApiRateLimitError()
  list(@CurrentUser() user?: AuthUser): Promise<PackageDto[] | PackageAdminDto[]> {
    return this.packages.list(user);
  }

  /** Accepts the package id or its slug. */
  @Public()
  @Get(':idOrSlug')
  @ApiOkResponse({ type: PackageDto, description: 'PackageAdminDto for admin callers' })
  @ApiNotFoundError('PACKAGE_NOT_FOUND (also for packages hidden from visitors)')
  get(@Param('idOrSlug') idOrSlug: string, @CurrentUser() user?: AuthUser): Promise<PackageDto | PackageAdminDto> {
    return this.packages.get(idOrSlug, user);
  }

  /**
   * Errors (400): PACKAGE_MIN_SERVICES, PACKAGE_SERVICE_NOT_FOUND (details.missingServiceIds),
   * PACKAGE_ORIGINAL_PRICE_INVALID, PACKAGE_HAS_INACTIVE_SERVICES (details.unavailableServiceIds) when created active.
   * 409 PACKAGE_SLUG_TAKEN.
   */
  @Permissions('packages:create')
  @Roles('ADMIN')
  @Post()
  @ApiCreatedResponse({ type: PackageAdminDto })
  @ApiValidationError()
  @ApiConflictResponse({ type: ErrorResponseDto, description: 'PACKAGE_SLUG_TAKEN' })
  @ApiAuthErrors()
  create(@Body() dto: CreatePackageDto): Promise<PackageAdminDto> {
    return this.packages.create(dto);
  }

  /** Full order of all packages; `ids` must be exactly every package id (else 400 PACKAGE_ORDER_MISMATCH). */
  @Permissions('packages:update')
  @Roles('ADMIN')
  @Put('order')
  @ApiOkResponse({ type: [PackageAdminDto] })
  @ApiValidationError()
  @ApiAuthErrors()
  reorder(@Body() dto: ReorderPackagesDto): Promise<PackageAdminDto[]> {
    return this.packages.reorder(dto);
  }

  /**
   * Partial update by id. `serviceIds` replaces the ordered list atomically. Activating (or changing services of a
   * package that ends up active) requires every service to be available. Same 400/409 codes as create, plus 404.
   */
  @Permissions('packages:update')
  @Roles('ADMIN')
  @Patch(':id')
  @ApiOkResponse({ type: PackageAdminDto })
  @ApiValidationError()
  @ApiNotFoundError('PACKAGE_NOT_FOUND')
  @ApiConflictResponse({ type: ErrorResponseDto, description: 'PACKAGE_SLUG_TAKEN' })
  @ApiAuthErrors()
  update(@Param('id') id: string, @Body() dto: UpdatePackageDto): Promise<PackageAdminDto> {
    return this.packages.update(id, dto);
  }
}
