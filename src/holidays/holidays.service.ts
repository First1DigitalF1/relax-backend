import { HttpStatus, Injectable } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.decorators.js';
import { AuditService, type Db } from '../audit/audit.service.js';
import { AppException } from '../common/app.exception.js';
import { ErrorCode } from '../common/error-codes.js';
import { optionalText, rejectNullFields } from '../common/validation.js';
import type { Holiday } from '../generated/prisma/client.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { checkRange, fromDbDate, isLocalDate, rangesOverlap, toDbDate } from '../staff/staff-rules.js';
import type { CreateHolidayDto, HolidayDto, UpdateHolidayDto } from './dto/holiday.dto.js';

type HolidayRow = Holiday & { branch: { nameAr: string } | null };
const include = { branch: { select: { nameAr: true } } } as const;

/**
 * W2 holidays: full-day closures over one-off local date ranges, for one branch or all branches (branchId null).
 * No reduced hours, no yearly recurrence. Never deleted (active = false). Overlapping active holidays with the same
 * scope are rejected. Admin writes are audited; affected staff are notified in-app.
 */
@Injectable()
export class HolidaysService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  async list(q: { branchId?: string; from?: string; includeInactive?: boolean }): Promise<HolidayDto[]> {
    if (q.from !== undefined && !isLocalDate(q.from)) throw new AppException(ErrorCode.INVALID_DATE_RANGE, HttpStatus.BAD_REQUEST);
    const rows = await this.prisma.holiday.findMany({
      where: {
        ...(q.includeInactive ? {} : { active: true }),
        ...(q.branchId ? { OR: [{ branchId: q.branchId }, { branchId: null }] } : {}),
        ...(q.from ? { endDate: { gte: toDbDate(q.from) } } : {}),
      },
      include,
      orderBy: [{ startDate: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map(toHolidayDto);
  }

  async create(actor: AuthUser, dto: CreateHolidayDto): Promise<HolidayDto> {
    const problem = checkRange({ startDate: dto.startDate, endDate: dto.endDate }, false);
    if (problem) throw new AppException(ErrorCode[problem], HttpStatus.BAD_REQUEST);
    return this.prisma.$transaction(async (tx) => {
      await lockHolidays(tx);
      const branchId = dto.branchId ?? null;
      if (branchId) await assertBranch(tx, branchId);
      await this.assertNoOverlap(tx, { branchId, startDate: dto.startDate, endDate: dto.endDate });
      const row = await tx.holiday.create({
        data: {
          nameAr: dto.nameAr,
          nameEn: optionalText(dto.nameEn) ?? null,
          branchId,
          startDate: toDbDate(dto.startDate),
          endDate: toDbDate(dto.endDate),
        },
        include,
      });
      const out = toHolidayDto(row);
      await this.audit.record(tx, { actorUserId: actor.id, action: 'HOLIDAY_CREATED', entityType: 'HOLIDAY', entityId: row.id, after: out });
      await this.notifyAffected(tx, branchId, {
        type: 'HOLIDAY_ADDED',
        titleAr: 'إجازة رسمية',
        bodyAr: `${out.nameAr}: إغلاق من ${out.startDate} إلى ${out.endDate}.`,
        data: { holidayId: row.id },
      });
      return out;
    });
  }

  async update(actor: AuthUser, id: string, dto: UpdateHolidayDto): Promise<HolidayDto> {
    rejectNullFields(dto, ['nameAr', 'startDate', 'endDate', 'active']);
    return this.prisma.$transaction(async (tx) => {
      await lockHolidays(tx);
      const existing = await tx.holiday.findUnique({ where: { id }, include });
      if (!existing) throw new AppException(ErrorCode.HOLIDAY_NOT_FOUND, HttpStatus.NOT_FOUND);
      const next = {
        branchId: dto.branchId === undefined ? existing.branchId : (dto.branchId ?? null),
        startDate: dto.startDate ?? fromDbDate(existing.startDate),
        endDate: dto.endDate ?? fromDbDate(existing.endDate),
        active: dto.active ?? existing.active,
      };
      const problem = checkRange(next, false);
      if (problem) throw new AppException(ErrorCode[problem], HttpStatus.BAD_REQUEST);
      if (next.branchId && next.branchId !== existing.branchId) await assertBranch(tx, next.branchId);
      if (next.active) await this.assertNoOverlap(tx, next, id);
      const row = await tx.holiday.update({
        where: { id },
        data: {
          nameAr: dto.nameAr,
          nameEn: optionalText(dto.nameEn),
          branchId: next.branchId,
          startDate: toDbDate(next.startDate),
          endDate: toDbDate(next.endDate),
          active: next.active,
        },
        include,
      });
      const before = toHolidayDto(existing);
      const out = toHolidayDto(row);
      await this.audit.record(tx, { actorUserId: actor.id, action: 'HOLIDAY_UPDATED', entityType: 'HOLIDAY', entityId: id, before, after: out });
      const datesOrScopeChanged =
        before.startDate !== out.startDate || before.endDate !== out.endDate || before.branchId !== out.branchId;
      if (before.active && !out.active) {
        await this.notifyAffected(tx, before.branchId, {
          type: 'HOLIDAY_CANCELLED',
          titleAr: 'إلغاء إجازة رسمية',
          bodyAr: `أُلغيت إجازة ${before.nameAr} (${before.startDate} – ${before.endDate}).`,
          data: { holidayId: id },
        });
      } else if (out.active && (datesOrScopeChanged || !before.active)) {
        const scopes = new Set([before.branchId, out.branchId]);
        for (const scope of scopes) {
          await this.notifyAffected(tx, scope, {
            type: 'HOLIDAY_UPDATED',
            titleAr: 'تحديث إجازة رسمية',
            bodyAr: `${out.nameAr}: إغلاق من ${out.startDate} إلى ${out.endDate}.`,
            data: { holidayId: id },
          });
        }
      }
      return out;
    });
  }

  /** Same scope (same branch, or both global) may not have overlapping active holidays. */
  private async assertNoOverlap(
    db: Db,
    h: { branchId: string | null; startDate: string; endDate: string },
    excludeId?: string,
  ): Promise<void> {
    const candidates = await db.holiday.findMany({
      where: {
        active: true,
        branchId: h.branchId,
        startDate: { lte: toDbDate(h.endDate) },
        endDate: { gte: toDbDate(h.startDate) },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true, startDate: true, endDate: true },
    });
    const conflicts = candidates.filter((c) =>
      rangesOverlap(h, { startDate: fromDbDate(c.startDate), endDate: fromDbDate(c.endDate) }),
    );
    if (conflicts.length > 0) {
      throw new AppException(ErrorCode.HOLIDAY_OVERLAP, HttpStatus.CONFLICT, { conflictingIds: conflicts.map((c) => c.id) });
    }
  }

  /** Active staff with an active linked account in the branch (or every branch for a global holiday). */
  private async notifyAffected(
    db: Db,
    branchId: string | null,
    n: { type: string; titleAr: string; bodyAr: string; data: Record<string, unknown> },
  ): Promise<void> {
    const staff = await db.staff.findMany({
      where: { active: true, userId: { not: null }, ...(branchId ? { branchId } : {}), user: { active: true } },
      select: { userId: true },
    });
    await this.notifications.notifyMany(db, staff.map((s) => s.userId!), n);
  }
}

/** Serializes holiday writes so two concurrent creates cannot both pass the overlap check. */
async function lockHolidays(db: Db): Promise<void> {
  await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('relax:holidays'))`;
}

async function assertBranch(db: Db, branchId: string): Promise<void> {
  if (!(await db.branch.count({ where: { id: branchId } }))) {
    throw new AppException(ErrorCode.BRANCH_NOT_FOUND, HttpStatus.BAD_REQUEST);
  }
}

function toHolidayDto(h: HolidayRow): HolidayDto {
  return {
    id: h.id,
    nameAr: h.nameAr,
    nameEn: h.nameEn,
    branchId: h.branchId,
    branchName: h.branch?.nameAr ?? null,
    startDate: fromDbDate(h.startDate),
    endDate: fromDbDate(h.endDate),
    active: h.active,
    createdAt: h.createdAt.toISOString(),
    updatedAt: h.updatedAt.toISOString(),
  };
}
