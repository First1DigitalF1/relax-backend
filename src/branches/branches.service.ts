import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../common/app.exception.js';
import { ErrorCode } from '../common/error-codes.js';
import { optionalText, rejectNullFields } from '../common/validation.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { BranchDto, CreateBranchDto, UpdateBranchDto } from './dto/branch.dto.js';

const branchInclude = { city: true } satisfies Prisma.BranchInclude;
type BranchWithCity = Prisma.BranchGetPayload<{ include: typeof branchInclude }>;

@Injectable()
export class BranchesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(cityId?: string): Promise<BranchDto[]> {
    const branches = await this.prisma.branch.findMany({
      where: cityId ? { cityId } : undefined,
      include: branchInclude,
      orderBy: [{ city: { sortOrder: 'asc' } }, { nameAr: 'asc' }],
    });
    return branches.map(toBranchDto);
  }

  async get(id: string): Promise<BranchDto> {
    const branch = await this.prisma.branch.findUnique({ where: { id }, include: branchInclude });
    if (!branch) throw new AppException(ErrorCode.BRANCH_NOT_FOUND, HttpStatus.NOT_FOUND);
    return toBranchDto(branch);
  }

  async create(dto: CreateBranchDto): Promise<BranchDto> {
    await this.assertCity(dto.cityId);
    const branch = await this.prisma.branch.create({
      data: {
        cityId: dto.cityId,
        nameAr: dto.nameAr.trim(),
        nameEn: dto.nameEn?.trim() || null,
        phone: dto.phone,
        addressAr: dto.addressAr.trim(),
        addressEn: dto.addressEn?.trim() || null,
        workingHoursSummaryAr: dto.workingHoursSummaryAr?.trim() || null,
        workingHoursSummaryEn: dto.workingHoursSummaryEn?.trim() || null,
        active: dto.active ?? true,
      },
      include: branchInclude,
    });
    return toBranchDto(branch);
  }

  async update(id: string, dto: UpdateBranchDto): Promise<BranchDto> {
    rejectNullFields(dto, ['cityId', 'nameAr', 'phone', 'addressAr', 'active']);
    await this.get(id);
    if (dto.cityId) await this.assertCity(dto.cityId);
    const branch = await this.prisma.branch.update({
      where: { id },
      data: {
        cityId: dto.cityId,
        nameAr: dto.nameAr?.trim(),
        nameEn: optionalText(dto.nameEn),
        phone: dto.phone,
        addressAr: dto.addressAr?.trim(),
        addressEn: optionalText(dto.addressEn),
        workingHoursSummaryAr: optionalText(dto.workingHoursSummaryAr),
        workingHoursSummaryEn: optionalText(dto.workingHoursSummaryEn),
        active: dto.active,
      },
      include: branchInclude,
    });
    return toBranchDto(branch);
  }

  private async assertCity(cityId: string): Promise<void> {
    const exists = await this.prisma.city.count({ where: { id: cityId } });
    if (!exists) throw new AppException(ErrorCode.CITY_NOT_FOUND, HttpStatus.BAD_REQUEST);
  }
}

function toBranchDto(b: BranchWithCity): BranchDto {
  return {
    id: b.id,
    nameAr: b.nameAr,
    nameEn: b.nameEn,
    cityId: b.cityId,
    cityName: b.city.nameAr,
    cityNameEn: b.city.nameEn,
    phone: b.phone,
    address: b.addressAr,
    addressEn: b.addressEn,
    active: b.active,
    workingHoursSummary: b.workingHoursSummaryAr ?? '',
    workingHoursSummaryEn: b.workingHoursSummaryEn,
    staffCount: 0,
  };
}
