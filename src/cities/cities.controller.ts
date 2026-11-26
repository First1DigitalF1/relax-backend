import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public, Roles, type AuthUser } from '../auth/auth.decorators.js';
import { ApiAuthErrors, ApiNotFoundError, ApiValidationError } from '../common/swagger.js';
import { CitiesService } from './cities.service.js';
import { CityDto, CreateCityDto, UpdateCityDto } from './dto/city.dto.js';
import { Permissions } from '../rbac/permissions.decorator.js';

@ApiTags('cities')
@Controller('cities')
export class CitiesController {
  constructor(private readonly cities: CitiesService) {}

  /**
   * Public: storefront and booking flow need the city list. Small table, so not paginated.
   * Visitors (anonymous, CLIENT, STAFF) get active cities only, with branchesCount = active branches; an admin token gets all.
   */
  @Public()
  @Get()
  @ApiOkResponse({ type: [CityDto] })
  list(@CurrentUser() user?: AuthUser): Promise<CityDto[]> {
    return this.cities.list(user);
  }

  @Public()
  @Get(':id')
  @ApiOkResponse({ type: CityDto })
  @ApiNotFoundError('CITY_NOT_FOUND (also for cities hidden from visitors)')
  get(@Param('id') id: string, @CurrentUser() user?: AuthUser): Promise<CityDto> {
    return this.cities.get(id, user);
  }

  @Permissions('cities:create')
  @Roles('ADMIN')
  @Post()
  @ApiCreatedResponse({ type: CityDto })
  @ApiValidationError()
  @ApiAuthErrors()
  create(@Body() dto: CreateCityDto): Promise<CityDto> {
    return this.cities.create(dto);
  }

  @Permissions('cities:update')
  @Roles('ADMIN')
  @Patch(':id')
  @ApiOkResponse({ type: CityDto })
  @ApiValidationError()
  @ApiNotFoundError('CITY_NOT_FOUND')
  @ApiAuthErrors()
  update(@Param('id') id: string, @Body() dto: UpdateCityDto): Promise<CityDto> {
    return this.cities.update(id, dto);
  }
}
