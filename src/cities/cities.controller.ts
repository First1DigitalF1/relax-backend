import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Public, Roles } from '../auth/auth.decorators.js';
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
  get(@Param('id') id: string): Promise<CityDto> {
    return this.cities.get(id);
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Post()
  @ApiOkResponse({ type: CityDto })
  create(@Body() dto: CreateCityDto): Promise<CityDto> {
    return this.cities.create(dto);
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Patch(':id')
  @ApiOkResponse({ type: CityDto })
  update(@Param('id') id: string, @Body() dto: UpdateCityDto): Promise<CityDto> {
    return this.cities.update(id, dto);
  }
}
