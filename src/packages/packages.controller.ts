import { Controller, Get, Param } from '@nestjs/common';
import { ApiExtraModels, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public, type AuthUser } from '../auth/auth.decorators.js';
import { ApiNotFoundError, ApiRateLimitError } from '../common/swagger.js';
import { PackageAdminDto, PackageDto } from './dto/package.dto.js';
import { PackagesService } from './packages.service.js';

/**
 * Service packages (read-only in W1 S5A). Visitors see active packages whose services are all available
 * (service active AND its category active); an admin token returns every package with PackageAdminDto fields.
 * No write or DELETE routes yet.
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
}
