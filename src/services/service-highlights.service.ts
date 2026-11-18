import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../common/app.exception.js';
import { ErrorCode } from '../common/error-codes.js';
import { optionalText, rejectNullFields } from '../common/validation.js';
import type { ServiceHighlight } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CreateServiceHighlightDto,
  ReorderServiceHighlightsDto,
  ServiceHighlightDto,
  UpdateServiceHighlightDto,
} from './dto/service-highlight.dto.js';

/** Benefits/includes of a service. Never hard-deleted: deactivate with `active = false`. */
@Injectable()
export class ServiceHighlightsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(serviceId: string, dto: CreateServiceHighlightDto): Promise<ServiceHighlightDto> {
    await this.assertService(serviceId);
    let sortOrder = dto.sortOrder;
    if (sortOrder === undefined) {
      const last = await this.prisma.serviceHighlight.aggregate({
        where: { serviceId, kind: dto.kind },
        _max: { sortOrder: true },
      });
      sortOrder = (last._max.sortOrder ?? 0) + 1;
    }
    const created = await this.prisma.serviceHighlight.create({
      data: {
        serviceId,
        kind: dto.kind,
        textAr: dto.textAr,
        textEn: optionalText(dto.textEn) ?? null,
        sortOrder,
        active: dto.active ?? true,
      },
    });
    return toHighlightDto(created);
  }

  async update(serviceId: string, id: string, dto: UpdateServiceHighlightDto): Promise<ServiceHighlightDto> {
    rejectNullFields(dto, ['textAr', 'sortOrder', 'active']);
    await this.assertService(serviceId);
    await this.findOwned(serviceId, id);
    const updated = await this.prisma.serviceHighlight.update({
      where: { id },
      data: {
        textAr: dto.textAr,
        textEn: optionalText(dto.textEn),
        sortOrder: dto.sortOrder,
        active: dto.active,
      },
    });
    return toHighlightDto(updated);
  }

  /** Sets sortOrder 1..n for every highlight of one kind, in the given order (atomic). */
  async reorder(serviceId: string, dto: ReorderServiceHighlightsDto): Promise<ServiceHighlightDto[]> {
    await this.assertService(serviceId);
    const existing = await this.prisma.serviceHighlight.findMany({
      where: { serviceId, kind: dto.kind },
      select: { id: true },
    });
    const existingIds = new Set(existing.map((h) => h.id));
    const sameSet = dto.ids.length === existingIds.size && dto.ids.every((id) => existingIds.has(id));
    if (!sameSet) {
      throw new AppException(ErrorCode.HIGHLIGHT_ORDER_MISMATCH, HttpStatus.BAD_REQUEST, {
        expectedCount: existingIds.size,
      });
    }
    const updated = await this.prisma.$transaction(
      dto.ids.map((id, i) => this.prisma.serviceHighlight.update({ where: { id }, data: { sortOrder: i + 1 } })),
    );
    return updated.map(toHighlightDto);
  }

  private async assertService(serviceId: string): Promise<void> {
    const exists = await this.prisma.service.count({ where: { id: serviceId } });
    if (!exists) throw new AppException(ErrorCode.SERVICE_NOT_FOUND, HttpStatus.NOT_FOUND);
  }

  private async findOwned(serviceId: string, id: string): Promise<ServiceHighlight> {
    const highlight = await this.prisma.serviceHighlight.findUnique({ where: { id } });
    if (!highlight || highlight.serviceId !== serviceId) {
      throw new AppException(ErrorCode.HIGHLIGHT_NOT_FOUND, HttpStatus.NOT_FOUND);
    }
    return highlight;
  }
}

export function toHighlightDto(h: ServiceHighlight): ServiceHighlightDto {
  return {
    id: h.id,
    serviceId: h.serviceId,
    kind: h.kind,
    textAr: h.textAr,
    textEn: h.textEn,
    sortOrder: h.sortOrder,
    active: h.active,
  };
}
