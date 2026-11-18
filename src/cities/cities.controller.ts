import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Public, Roles } from '../auth/auth.decorators.js';
import { ApiAuthErrors, ApiNotFoundError, ApiValidationError } from '../common/swagger.js';
import { CitiesService } from './cities.service.js';
import { CityDto, CreateCityDto, UpdateCityDto } from './dto/city.dto.js';

@ApiTags('cities')
@Controller('cities')
export class CitiesController {
  constructor(private readonly cities: CitiesService) {}

  /** Public: storefront and booking flow need the city list. Small table, so not paginated. */
  @Public()
  @Get()
  @ApiOkResponse({ type: [CityDto] })
  list(): Promise<CityDto[]> {
    return this.cities.list();
  }

  @Public()
  @Get(':id')
  @ApiOkResponse({ type: CityDto })
  @ApiNotFoundError('CITY_NOT_FOUND')
  get(@Param('id') id: string): Promise<CityDto> {
    return this.cities.get(id);
  }

  @Roles('ADMIN')
  @Post()
  @ApiCreatedResponse({ type: CityDto })
  @ApiValidationError()
  @ApiAuthErrors()
  create(@Body() dto: CreateCityDto): Promise<CityDto> {
    return this.cities.create(dto);
  }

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
