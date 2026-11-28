import { HttpStatus, Injectable } from '@nestjs/common';
import { toInstant } from '../availability/availability-engine.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthUser } from '../auth/auth.decorators.js';
import { ACTIVE_BOOKING_STATUSES } from '../bookings/booking-rules.js';
import { AppException } from '../common/app.exception.js';
import { ErrorCode } from '../common/error-codes.js';
import type { BlockedPeriod } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { BlockedPeriodDto, BlockedPeriodListQueryDto, CreateBlockedPeriodDto, CreatedBlockedPeriodDto } from './dto/blocked-period.dto.js';

/** Longest single blocked period (a longer closure is a holiday). */
export const MAX_BLOCKED_PERIOD_DAYS = 62;

/** Local Riyadh date + "HH:mm" (or "24:00") -> instant. */
export function localInstant(date: string, time: string): Date {
  const [h, m] = time.split(':').map(Number) as [number, number];
  return new Date(toInstant(date, h * 60 + m));
}

/**
 * Blocked periods: no new booking can start or run inside them (the availability engine removes them from every
 * staff member's free time, for the customer slots and for the re-check at booking time). They apply to one branch
 * or to all branches. Existing bookings are never touched; the create response lists the active ones inside the
 * period so the admin can follow up. Periods are cancelled, never deleted.
 */
@Injectable()
export class BlockedPeriodsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(q: BlockedPeriodListQueryDto): Promise<BlockedPeriodDto[]> {
    const rows = await this.prisma.blockedPeriod.findMany({
      where: {
        ...(q.includeCancelled ? {} : { cancelledAt: null }),
        ...(q.branchId ? { OR: [{ branchId: null }, { branchId: q.branchId }] } : {}),
        ...(q.from ? { endsAt: { gt: localInstant(q.from, '00:00') } } : {}),
        ...(q.to ? { startsAt: { lt: localInstant(q.to, '24:00') } } : {}),
      },
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
      take: 500,
    });
    const names = await this.branchNames(rows);
    return rows.map((r) => toDto(r, names));
  }

  async create(actor: AuthUser, dto: CreateBlockedPeriodDto, now: Date = new Date()): Promise<CreatedBlockedPeriodDto> {
    const startsAt = localInstant(dto.startDate, dto.startTime);
    const endsAt = localInstant(dto.endDate, dto.endTime);
    if (!(endsAt > startsAt)) throw new AppException(ErrorCode.INVALID_DATE_RANGE, HttpStatus.BAD_REQUEST, { reason: 'END_BEFORE_START' });
    if (endsAt <= now) throw new AppException(ErrorCode.INVALID_DATE_RANGE, HttpStatus.BAD_REQUEST, { reason: 'IN_THE_PAST' });
    if (endsAt.getTime() - startsAt.getTime() > MAX_BLOCKED_PERIOD_DAYS * 86_400_000) {
      throw new AppException(ErrorCode.INVALID_DATE_RANGE, HttpStatus.BAD_REQUEST, { reason: 'TOO_LONG', maxDays: MAX_BLOCKED_PERIOD_DAYS });
    }
    const branchId = dto.branchId ?? null;
    if (branchId !== null && !(await this.prisma.branch.findUnique({ where: { id: branchId }, select: { id: true } }))) {
      throw new AppException(ErrorCode.BRANCH_NOT_FOUND, HttpStatus.BAD_REQUEST);
    }
    const reason = dto.reason?.trim() || null;
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.blockedPeriod.create({ data: { branchId, startsAt, endsAt, reason, createdByUserId: actor.id } });
      await this.audit.record(tx, {
        actorUserId: actor.id,
        action: 'BLOCKED_PERIOD_CREATED',
        entityType: 'BLOCKED_PERIOD',
        entityId: created.id,
        after: { branchId, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), reason },
      });
      return created;
    });
    const affected = await this.prisma.booking.findMany({
      where: {
        status: { in: [...ACTIVE_BOOKING_STATUSES] },
        startsAt: { lt: endsAt },
        endsAt: { gt: startsAt },
        ...(branchId ? { branchId } : {}),
      },
      orderBy: { startsAt: 'asc' },
      take: 200,
    });
    const names = await this.branchNames([row]);
    return {
      period: toDto(row, names),
      affectedBookings: affected.map((b) => ({ id: b.id, startsAt: b.startsAt.toISOString(), branchId: b.branchId, status: b.status, serviceNameAr: b.serviceNameAr })),
    };
  }

  /** Cancel once (a second cancel is ALREADY_CANCELLED, 409); slots inside it open again at once. */
  async cancel(actor: AuthUser, id: string, now: Date = new Date()): Promise<BlockedPeriodDto> {
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.blockedPeriod.updateMany({ where: { id, cancelledAt: null }, data: { cancelledAt: now, updatedAt: now } });
      if (changed.count !== 1) {
        const existing = await tx.blockedPeriod.findUnique({ where: { id } });
        if (!existing) throw new AppException(ErrorCode.BLOCKED_PERIOD_NOT_FOUND, HttpStatus.NOT_FOUND);
        throw new AppException(ErrorCode.ALREADY_CANCELLED, HttpStatus.CONFLICT);
      }
      await this.audit.record(tx, {
        actorUserId: actor.id,
        action: 'BLOCKED_PERIOD_CANCELLED',
        entityType: 'BLOCKED_PERIOD',
        entityId: id,
        before: { cancelledAt: null },
        after: { cancelledAt: now.toISOString() },
      });
    });
    const row = await this.prisma.blockedPeriod.findUniqueOrThrow({ where: { id } });
    return toDto(row, await this.branchNames([row]));
  }

  private async branchNames(rows: BlockedPeriod[]): Promise<Map<string, string>> {
    const ids = [...new Set(rows.map((r) => r.branchId).filter((b): b is string => b !== null))];
    if (ids.length === 0) return new Map();
    const branches = await this.prisma.branch.findMany({ where: { id: { in: ids } }, select: { id: true, nameAr: true } });
    return new Map(branches.map((b) => [b.id, b.nameAr]));
  }
}

function toDto(r: BlockedPeriod, names: Map<string, string>): BlockedPeriodDto {
  return {
    id: r.id,
    branchId: r.branchId,
    branchName: r.branchId ? names.get(r.branchId) ?? null : null,
    startsAt: r.startsAt.toISOString(),
    endsAt: r.endsAt.toISOString(),
    reason: r.reason,
    createdByUserId: r.createdByUserId,
    cancelledAt: r.cancelledAt ? r.cancelledAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
  };
}
