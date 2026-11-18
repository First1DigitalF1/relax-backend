import { HttpStatus, Injectable } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.decorators.js';
import { AppException } from '../common/app.exception.js';
import { ErrorCode } from '../common/error-codes.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { PackageAdminDto, PackageDto } from './dto/package.dto.js';
import { isPackagePublic, toPackageAdminDto, toPackageDto } from './package-mapper.js';

const packageInclude = {
  items: {
    orderBy: { sortOrder: 'asc' },
    include: {
      service: {
        select: {
          id: true,
          nameAr: true,
          nameEn: true,
          price: true,
          durationMinutes: true,
          active: true,
          category: { select: { active: true } },
        },
      },
    },
  },
} satisfies Prisma.ServicePackageInclude;

const isAdmin = (user?: AuthUser) => user?.role === 'ADMIN';

/** Read-only in W1 S5A (writes come in S5B). */
@Injectable()
export class PackagesService {
  constructor(private readonly prisma: PrismaService) {}

  /** Visitors: active packages whose services are all available (D1). Admin token: every package + admin fields. */
  async list(user?: AuthUser): Promise<PackageDto[] | PackageAdminDto[]> {
    const rows = await this.prisma.servicePackage.findMany({
      where: isAdmin(user) ? undefined : { active: true },
      include: packageInclude,
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    if (isAdmin(user)) return rows.map(toPackageAdminDto);
    return rows.filter(isPackagePublic).map(toPackageDto);
  }

  /** By id or slug (the storefront detail route uses the slug). Hidden packages are 404 for visitors. */
  async get(idOrSlug: string, user?: AuthUser): Promise<PackageDto | PackageAdminDto> {
    const row = await this.prisma.servicePackage.findFirst({
      where: { OR: [{ id: idOrSlug }, { slug: idOrSlug }] },
      include: packageInclude,
    });
    if (!row || (!isAdmin(user) && !isPackagePublic(row))) {
      throw new AppException(ErrorCode.PACKAGE_NOT_FOUND, HttpStatus.NOT_FOUND);
    }
    return isAdmin(user) ? toPackageAdminDto(row) : toPackageDto(row);
  }
}
