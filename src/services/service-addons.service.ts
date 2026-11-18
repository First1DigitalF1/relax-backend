import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../common/app.exception.js';
import { ErrorCode } from '../common/error-codes.js';
import { moneyFromApi, moneyToApi } from '../common/money.js';
import { optionalText, rejectNullFields } from '../common/validation.js';
import type { ServiceAddon } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CreateServiceAddonDto,
  ReorderServiceAddonsDto,
  ServiceAddonAdminDto,
  UpdateServiceAddonDto,
} from './dto/service-addon.dto.js';

const ORDER = [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }];

/** Add-ons of a service. Never hard-deleted: deactivate with `active = false`. */
@Injectable()
export class ServiceAddonsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Admin read path: all add-ons of the service, including inactive ones. */
  async list(serviceId: string): Promise<ServiceAddonAdminDto[]> {
    await this.assertService(serviceId);
    const addons = await this.prisma.serviceAddon.findMany({ where: { serviceId }, orderBy: ORDER });
    return addons.map(toAddonAdminDto);
  }

  async create(serviceId: string, dto: CreateServiceAddonDto): Promise<ServiceAddonAdminDto> {
    await this.assertService(serviceId);
    let sortOrder = dto.sortOrder;
    if (sortOrder === undefined) {
      const last = await this.prisma.serviceAddon.aggregate({ where: { serviceId }, _max: { sortOrder: true } });
      sortOrder = (last._max.sortOrder ?? 0) + 1;
    }
    const created = await this.prisma.serviceAddon.create({
      data: {
        serviceId,
        nameAr: dto.nameAr,
        nameEn: optionalText(dto.nameEn) ?? null,
        descriptionAr: dto.descriptionAr,
        descriptionEn: optionalText(dto.descriptionEn) ?? null,
        price: moneyFromApi(dto.price),
        durationMinutes: dto.durationMinutes,
        sortOrder,
        active: dto.active ?? true,
      },
    });
    return toAddonAdminDto(created);
  }

  async update(serviceId: string, id: string, dto: UpdateServiceAddonDto): Promise<ServiceAddonAdminDto> {
    rejectNullFields(dto, ['nameAr', 'descriptionAr', 'price', 'durationMinutes', 'sortOrder', 'active']);
    await this.assertService(serviceId);
    await this.findOwned(serviceId, id);
    const updated = await this.prisma.serviceAddon.update({
      where: { id },
      data: {
        nameAr: dto.nameAr,
        nameEn: optionalText(dto.nameEn),
        descriptionAr: dto.descriptionAr,
        descriptionEn: optionalText(dto.descriptionEn),
        price: dto.price === undefined ? undefined : moneyFromApi(dto.price),
        durationMinutes: dto.durationMinutes,
        sortOrder: dto.sortOrder,
        active: dto.active,
      },
    });
    return toAddonAdminDto(updated);
  }

  /** Sets sortOrder 1..n for all add-ons of the service in the given order (atomic). */
  async reorder(serviceId: string, dto: ReorderServiceAddonsDto): Promise<ServiceAddonAdminDto[]> {
    await this.assertService(serviceId);
    const existing = await this.prisma.serviceAddon.findMany({ where: { serviceId }, select: { id: true } });
    const existingIds = new Set(existing.map((a) => a.id));
    const sameSet = dto.ids.length === existingIds.size && dto.ids.every((id) => existingIds.has(id));
    if (!sameSet) {
      throw new AppException(ErrorCode.ADDON_ORDER_MISMATCH, HttpStatus.BAD_REQUEST, { expectedCount: existingIds.size });
    }
    const updated = await this.prisma.$transaction(
      dto.ids.map((id, i) => this.prisma.serviceAddon.update({ where: { id }, data: { sortOrder: i + 1 } })),
    );
    return updated.map(toAddonAdminDto);
  }

  private async assertService(serviceId: string): Promise<void> {
    const exists = await this.prisma.service.count({ where: { id: serviceId } });
    if (!exists) throw new AppException(ErrorCode.SERVICE_NOT_FOUND, HttpStatus.NOT_FOUND);
  }

  private async findOwned(serviceId: string, id: string): Promise<ServiceAddon> {
    const addon = await this.prisma.serviceAddon.findUnique({ where: { id } });
    if (!addon || addon.serviceId !== serviceId) {
      throw new AppException(ErrorCode.ADDON_NOT_FOUND, HttpStatus.NOT_FOUND);
    }
    return addon;
  }
}

function toAddonAdminDto(a: ServiceAddon): ServiceAddonAdminDto {
  return {
    id: a.id,
    serviceId: a.serviceId,
    nameAr: a.nameAr,
    nameEn: a.nameEn,
    descriptionAr: a.descriptionAr,
    descriptionEn: a.descriptionEn,
    price: moneyToApi(a.price),
    durationMinutes: a.durationMinutes,
    sortOrder: a.sortOrder,
    active: a.active,
  };
}
