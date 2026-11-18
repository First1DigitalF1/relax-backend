import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiProperty, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public, type AuthUser } from '../auth/auth.decorators.js';
import { ApiRateLimitError } from '../common/swagger.js';
import { PrismaService } from '../prisma/prisma.service.js';

export class ServiceCategoryDto {
  @ApiProperty() id!: string;
  @ApiProperty() slug!: string;
  @ApiProperty() nameAr!: string;
  @ApiProperty({ type: String, nullable: true }) nameEn!: string | null;
  @ApiProperty() sortOrder!: number;
  @ApiProperty() active!: boolean;
}

/** Read-only this slice (category management is W1 S5). */
@ApiTags('service-categories')
@Controller('service-categories')
export class ServiceCategoriesController {
  constructor(private readonly prisma: PrismaService) {}

  /** Public: active categories only; an admin token also returns inactive ones. Small table, not paginated. */
  @Public()
  @Get()
  @ApiOkResponse({ type: [ServiceCategoryDto] })
  @ApiRateLimitError()
  list(@CurrentUser() user?: AuthUser): Promise<ServiceCategoryDto[]> {
    return this.prisma.serviceCategory.findMany({
      where: user?.role === 'ADMIN' ? undefined : { active: true },
      select: { id: true, slug: true, nameAr: true, nameEn: true, sortOrder: true, active: true },
      orderBy: [{ sortOrder: 'asc' }, { nameAr: 'asc' }],
    });
  }
}
