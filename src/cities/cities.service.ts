import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../common/app.exception.js';
import { ErrorCode } from '../common/error-codes.js';
import { moneyFromApi, moneyToApi } from '../common/money.js';
import { optionalText, rejectNullFields } from '../common/validation.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CityDto, CreateCityDto, UpdateCityDto } from './dto/city.dto.js';

const cityInclude = {
  neighborhoods: { orderBy: [{ sortOrder: 'asc' }, { nameAr: 'asc' }] },
  _count: { select: { branches: true } },
} satisfies Prisma.CityInclude;

type CityWithRelations = Prisma.CityGetPayload<{ include: typeof cityInclude }>;

@Injectable()
export class CitiesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<CityDto[]> {
    const cities = await this.prisma.city.findMany({
      include: cityInclude,
      orderBy: [{ sortOrder: 'asc' }, { nameAr: 'asc' }],
    });
    return cities.map(toCityDto);
  }

  async get(id: string): Promise<CityDto> {
    const city = await this.prisma.city.findUnique({ where: { id }, include: cityInclude });
    if (!city) throw new AppException(ErrorCode.CITY_NOT_FOUND, HttpStatus.NOT_FOUND);
    return toCityDto(city);
  }

  async create(dto: CreateCityDto): Promise<CityDto> {
    const city = await this.prisma.city.create({
      data: {
        nameAr: dto.nameAr.trim(),
        nameEn: dto.nameEn?.trim() || null,
        active: dto.active ?? true,
        deliveryFee: moneyFromApi(dto.deliveryFee ?? 0),
        sortOrder: dto.sortOrder ?? 0,
        neighborhoods: dto.neighborhoods
          ? { create: dto.neighborhoods.map((n, i) => ({ nameAr: n.nameAr.trim(), nameEn: n.nameEn?.trim() || null, sortOrder: i })) }
          : undefined,
      },
      include: cityInclude,
    });
    return toCityDto(city);
  }

  async update(id: string, dto: UpdateCityDto): Promise<CityDto> {
    rejectNullFields(dto, ['nameAr', 'active', 'deliveryFee', 'sortOrder', 'neighborhoods']);
    await this.get(id);
    const city = await this.prisma.$transaction(async (tx) => {
      if (dto.neighborhoods) {
        await tx.neighborhood.deleteMany({ where: { cityId: id } });
        await tx.neighborhood.createMany({
          data: dto.neighborhoods.map((n, i) => ({ cityId: id, nameAr: n.nameAr.trim(), nameEn: n.nameEn?.trim() || null, sortOrder: i })),
        });
      }
      return tx.city.update({
        where: { id },
        data: {
          nameAr: dto.nameAr?.trim(),
          nameEn: optionalText(dto.nameEn),
          active: dto.active,
          deliveryFee: dto.deliveryFee === undefined ? undefined : moneyFromApi(dto.deliveryFee),
          sortOrder: dto.sortOrder,
        },
        include: cityInclude,
      });
    });
    return toCityDto(city);
  }
}

function toCityDto(city: CityWithRelations): CityDto {
  return {
    id: city.id,
    nameAr: city.nameAr,
    nameEn: city.nameEn,
    active: city.active,
    deliveryFee: moneyToApi(city.deliveryFee),
    branchesCount: city._count.branches,
    neighborhoods: city.neighborhoods.filter((n) => n.active).map((n) => n.nameAr),
    neighborhoodItems: city.neighborhoods
      .filter((n) => n.active)
      .map((n) => ({ id: n.id, nameAr: n.nameAr, nameEn: n.nameEn })),
  };
}
