import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public, Roles, type AuthUser } from '../auth/auth.decorators.js';
import { ApiAuthErrors, ApiNotFoundError, ApiValidationError } from '../common/swagger.js';
import { BranchesService } from './branches.service.js';
import { BranchDto, CreateBranchDto, UpdateBranchDto } from './dto/branch.dto.js';
import { Permissions } from '../rbac/permissions.decorator.js';

@ApiTags('branches')
@Controller('branches')
export class BranchesController {
  constructor(private readonly branches: BranchesService) {}

  /**
   * Public: storefront and booking flow need branches. Small table, so not paginated.
   * Visitors (anonymous, CLIENT, STAFF) get active branches of active cities only; an admin token gets all.
   */
  @Public()
  @Get()
  @ApiQuery({ name: 'cityId', required: false })
  @ApiOkResponse({ type: [BranchDto] })
  list(@Query('cityId') cityId?: string, @CurrentUser() user?: AuthUser): Promise<BranchDto[]> {
    return this.branches.list(cityId, user);
  }

  @Public()
  @Get(':id')
  @ApiOkResponse({ type: BranchDto })
  @ApiNotFoundError('BRANCH_NOT_FOUND (also for branches hidden from visitors)')
  get(@Param('id') id: string, @CurrentUser() user?: AuthUser): Promise<BranchDto> {
    return this.branches.get(id, user);
  }

  /** Errors: CITY_NOT_FOUND (400) when cityId does not exist. */
  @Permissions('branches:create')
  @Roles('ADMIN')
  @Post()
  @ApiCreatedResponse({ type: BranchDto })
  @ApiValidationError()
  @ApiAuthErrors()
  create(@Body() dto: CreateBranchDto): Promise<BranchDto> {
    return this.branches.create(dto);
  }

  /** Partial update; the admin "toggle active" switch sends `{ active }`. */
  @Permissions('branches:update')
  @Roles('ADMIN')
  @Patch(':id')
  @ApiOkResponse({ type: BranchDto })
  @ApiValidationError()
  @ApiNotFoundError('BRANCH_NOT_FOUND')
  @ApiAuthErrors()
  update(@Param('id') id: string, @Body() dto: UpdateBranchDto): Promise<BranchDto> {
    return this.branches.update(id, dto);
  }
}
