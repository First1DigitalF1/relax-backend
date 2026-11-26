import { HttpStatus, Injectable } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.decorators.js';
import { AuditService } from '../audit/audit.service.js';
import { AppException } from '../common/app.exception.js';
import { ErrorCode } from '../common/error-codes.js';
import { moneyFromApi, moneyToApi } from '../common/money.js';
import { rejectNullFields } from '../common/validation.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { fromDbDate, toDbDate } from '../staff/staff-rules.js';
import { assertValidCoupon, type CouponState } from './coupon-rules.js';
import type { CouponDto, CouponKind, CreateCouponDto, UpdateCouponDto } from './dto/coupon.dto.js';

/** Redemptions that still count toward the limits (F2 sets releasedAt when a booking is cancelled). */
const include = { _count: { select: { redemptions: { where: { releasedAt: null } } } } } satisfies Prisma.CouponInclude;
type CouponRow = Prisma.CouponGetPayload<{ include: typeof include }>;

export const COUPONS_LIST_LIMIT = 200;

const money = (v: Prisma.Decimal | null) => (v === null ? null : moneyToApi(v));

export function toCouponDto(r: CouponRow): CouponDto {
  return {
    id: r.id,
    code: r.code,
    kind: r.kind as CouponKind,
    value: moneyToApi(r.value),
    active: r.active,
    startDate: r.startDate ? fromDbDate(r.startDate) : null,
    endDate: r.endDate ? fromDbDate(r.endDate) : null,
    minEligibleAmount: money(r.minEligibleAmount),
    maxDiscountAmount: money(r.maxDiscountAmount),
    totalUsageLimit: r.totalUsageLimit,
    perCustomerUsageLimit: r.perCustomerUsageLimit,
    redemptionsCount: r._count.redemptions,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

const stateOf = (d: CouponDto): CouponState => ({
  code: d.code,
  kind: d.kind,
  value: d.value,
  active: d.active,
  startDate: d.startDate,
  endDate: d.endDate,
  minEligibleAmount: d.minEligibleAmount,
  maxDiscountAmount: d.maxDiscountAmount,
  totalUsageLimit: d.totalUsageLimit,
  perCustomerUsageLimit: d.perCustomerUsageLimit,
});

const toData = (s: CouponState) => ({
  kind: s.kind,
  value: moneyFromApi(s.value),
  active: s.active,
  startDate: s.startDate ? toDbDate(s.startDate) : null,
  endDate: s.endDate ? toDbDate(s.endDate) : null,
  minEligibleAmount: s.minEligibleAmount === null ? null : moneyFromApi(s.minEligibleAmount),
  maxDiscountAmount: s.maxDiscountAmount === null ? null : moneyFromApi(s.maxDiscountAmount),
  totalUsageLimit: s.totalUsageLimit,
  perCustomerUsageLimit: s.perCustomerUsageLimit,
});

const codeTaken = () => new AppException(ErrorCode.COUPON_CODE_TAKEN, HttpStatus.CONFLICT);
const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

/** PATCH merge: undefined = keep the current value, null = clear (nullable fields only). */
const pick = <T>(next: T | undefined, current: T): T => (next === undefined ? current : next);

/**
 * F1: admin coupon management. Never deleted (deactivate with active=false); the code is fixed after creation.
 * Every write is audited (entity COUPON). Redemptions are written by F2 (booking creation), not here.
 */
@Injectable()
export class CouponsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(q: { active?: boolean; q?: string }): Promise<CouponDto[]> {
    const rows = await this.prisma.coupon.findMany({
      where: {
        ...(q.active === undefined ? {} : { active: q.active }),
        ...(q.q ? { code: { contains: q.q.toUpperCase() } } : {}),
      },
      include,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: COUPONS_LIST_LIMIT,
    });
    return rows.map(toCouponDto);
  }

  async create(actor: AuthUser, dto: CreateCouponDto): Promise<CouponDto> {
    const state: CouponState = {
      code: dto.code,
      kind: dto.kind,
      value: dto.value,
      active: dto.active ?? true,
      startDate: dto.startDate ?? null,
      endDate: dto.endDate ?? null,
      minEligibleAmount: dto.minEligibleAmount ?? null,
      maxDiscountAmount: dto.maxDiscountAmount ?? null,
      totalUsageLimit: dto.totalUsageLimit ?? null,
      perCustomerUsageLimit: dto.perCustomerUsageLimit ?? null,
    };
    assertValidCoupon(state);
    try {
      return await this.prisma.$transaction(async (tx) => {
        if (await tx.coupon.findUnique({ where: { code: state.code }, select: { id: true } })) throw codeTaken();
        const row = await tx.coupon.create({ data: { code: state.code, ...toData(state) }, include });
        const out = toCouponDto(row);
        await this.audit.record(tx, { actorUserId: actor.id, action: 'COUPON_CREATED', entityType: 'COUPON', entityId: row.id, after: out });
        return out;
      });
    } catch (e) {
      if (isUniqueViolation(e)) throw codeTaken(); // concurrent create with the same code
      throw e;
    }
  }

  async update(actor: AuthUser, id: string, dto: UpdateCouponDto): Promise<CouponDto> {
    rejectNullFields(dto, ['kind', 'value', 'active']);
    return this.prisma.$transaction(async (tx) => {
      // Row lock: F2 redemption will lock the same coupon row, so an edit and a redemption never interleave.
      await tx.$queryRaw`SELECT id FROM coupons WHERE id = ${id} FOR UPDATE`;
      const existing = await tx.coupon.findUnique({ where: { id }, include });
      if (!existing) throw new AppException(ErrorCode.COUPON_NOT_FOUND, HttpStatus.NOT_FOUND);
      const before = toCouponDto(existing);
      const current = stateOf(before);
      const next: CouponState = {
        code: current.code,
        kind: dto.kind ?? current.kind,
        value: dto.value ?? current.value,
        active: dto.active ?? current.active,
        startDate: pick(dto.startDate, current.startDate),
        endDate: pick(dto.endDate, current.endDate),
        minEligibleAmount: pick(dto.minEligibleAmount, current.minEligibleAmount),
        maxDiscountAmount: pick(dto.maxDiscountAmount, current.maxDiscountAmount),
        totalUsageLimit: pick(dto.totalUsageLimit, current.totalUsageLimit),
        perCustomerUsageLimit: pick(dto.perCustomerUsageLimit, current.perCustomerUsageLimit),
      };
      assertValidCoupon(next);
      const row = await tx.coupon.update({ where: { id }, data: toData(next), include });
      const out = toCouponDto(row);
      await this.audit.record(tx, { actorUserId: actor.id, action: 'COUPON_UPDATED', entityType: 'COUPON', entityId: id, before, after: out });
      return out;
    });
  }
}
