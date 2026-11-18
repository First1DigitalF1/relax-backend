import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Public, Roles } from '../auth/auth.decorators.js';
import { BranchesService } from './branches.service.js';
import { BranchDto, CreateBranchDto, UpdateBranchDto } from './dto/branch.dto.js';

@ApiTags('branches')
@Controller('branches')
export class BranchesController {
  constructor(private readonly branches: BranchesService) {}

  /** Public: storefront and booking flow need branches. Small table, so not paginated. */
  @Public()
  @Get()
  @ApiQuery({ name: 'cityId', required: false })
  @ApiOkResponse({ type: [BranchDto] })
  list(@Query('cityId') cityId?: string): Promise<BranchDto[]> {
    return this.branches.list(cityId);
  }

  @Public()
  @Get(':id')
  @ApiOkResponse({ type: BranchDto })
  get(@Param('id') id: string): Promise<BranchDto> {
    return this.branches.get(id);
  }

  @ApiBearerAuth()
  @Roles('ADMIN')
  @Post()
  @ApiOkResponse({ type: BranchDto })
  create(@Body() dto: CreateBranchDto): Promise<BranchDto> {
    return this.branches.create(dto);
  }

  /** Partial update; the admin "toggle active" button sends `{ active }`. */
  @ApiBearerAuth()
  @Roles('ADMIN')
  @Patch(':id')
  @ApiOkResponse({ type: BranchDto })
  update(@Param('id') id: string, @Body() dto: UpdateBranchDto): Promise<BranchDto> {
    return this.branches.update(id, dto);
  }
}
