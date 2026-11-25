import { HttpStatus, Injectable } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.decorators.js';
import { AuditService } from '../audit/audit.service.js';
import { AppException } from '../common/app.exception.js';
import { ErrorCode } from '../common/error-codes.js';
import { moneyToApi } from '../common/money.js';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DEFAULT_POINTS_PER_SAR, LOYALTY_SETTINGS_ID } from './loyalty-earning.js';

export const LOYALTY_RECENT_ENTRIES = 20;

export interface LoyaltyEntryDto {
  id: string;
  /** EARNED (+points for a completed, paid booking) or REDEEMED (F6: -points spent on a payment). */
  type: 'EARNED' | 'REDEEMED';
  points: number;
  /** EARNED: the booking that earned the points. */
  bookingId: string | null;
  /** EARNED: basis used (services + add-ons after discount and points-paid share, excl. VAT and delivery fee, SAR). */
  eligibleAmount: number | null;
  /** REDEEMED: the payment the points paid for, and its SAR value. */
  paymentId: string | null;
  amountSar: number | null;
  createdAt: string;
}
export interface LoyaltySummaryDto {
  /** Sum of the customer's ledger rows (never a stored counter). */
  balance: number;
  /** Newest first, at most 20. */
  entries: LoyaltyEntryDto[];
}
export interface LoyaltySettingsDto {
  pointsPerSar: number;
  updatedAt: string | null;
}

/** F5: loyalty reads (customer and admin) and the earning-rate setting. Earning itself is in loyalty-earning.ts. */
@Injectable()
export class LoyaltyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async summary(customerId: string): Promise<LoyaltySummaryDto> {
    const [sum, rows] = await Promise.all([
      this.prisma.loyaltyTransaction.aggregate({ where: { customerId }, _sum: { points: true } }),
      this.prisma.loyaltyTransaction.findMany({
        where: { customerId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: LOYALTY_RECENT_ENTRIES,
      }),
    ]);
    return {
      balance: sum._sum.points ?? 0,
      entries: rows.map((r) => ({
        id: r.id,
        type: r.type,
        points: r.points,
        bookingId: r.bookingId ?? null,
        eligibleAmount: r.eligibleAmount == null ? null : moneyToApi(r.eligibleAmount),
        paymentId: r.paymentId ?? null,
        amountSar: r.amountSar == null ? null : moneyToApi(r.amountSar),
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  /** ADMIN: a customer's (CLIENT account's) loyalty; 404 for unknown ids and for admin/staff accounts. */
  async customerSummary(customerId: string): Promise<LoyaltySummaryDto> {
    const user = await this.prisma.user.findUnique({ where: { id: customerId }, select: { role: true } });
    if (!user || user.role !== 'CLIENT') throw new AppException(ErrorCode.CUSTOMER_NOT_FOUND, HttpStatus.NOT_FOUND);
    return this.summary(customerId);
  }

  async getSettings(): Promise<LoyaltySettingsDto> {
    const row = await this.prisma.loyaltySettings.findUnique({ where: { id: LOYALTY_SETTINGS_ID } });
    return row ? { pointsPerSar: Number(row.pointsPerSar), updatedAt: row.updatedAt.toISOString() } : { pointsPerSar: DEFAULT_POINTS_PER_SAR, updatedAt: null };
  }

  /** Changes the rate for FUTURE earnings only (each earning row keeps the rate it used). Audited. */
  async updateSettings(actor: AuthUser, pointsPerSar: number): Promise<LoyaltySettingsDto> {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.loyaltySettings.findUnique({ where: { id: LOYALTY_SETTINGS_ID } });
      const rate = new Prisma.Decimal(pointsPerSar);
      const row = await tx.loyaltySettings.upsert({
        where: { id: LOYALTY_SETTINGS_ID },
        create: { id: LOYALTY_SETTINGS_ID, pointsPerSar: rate, updatedByUserId: actor.id },
        update: { pointsPerSar: rate, updatedByUserId: actor.id },
      });
      const out = { pointsPerSar: Number(row.pointsPerSar), updatedAt: row.updatedAt.toISOString() };
      await this.audit.record(tx, {
        actorUserId: actor.id,
        action: 'LOYALTY_SETTINGS_UPDATED',
        entityType: 'LOYALTY_SETTINGS',
        entityId: LOYALTY_SETTINGS_ID,
        before: { pointsPerSar: before ? Number(before.pointsPerSar) : DEFAULT_POINTS_PER_SAR },
        after: { pointsPerSar: out.pointsPerSar },
      });
      return out;
    });
  }
}
