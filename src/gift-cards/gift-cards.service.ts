import { HttpStatus, Injectable } from '@nestjs/common';
import type { AuthUser } from '../auth/auth.decorators.js';
import { AuditService } from '../audit/audit.service.js';
import { riyadhToday } from '../automatic-discounts/automatic-discounts.service.js';
import { AppException } from '../common/app.exception.js';
import { ErrorCode } from '../common/error-codes.js';
import { moneyToApi } from '../common/money.js';
import { Prisma, type GiftCard } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { fromDbDate, toDbDate } from '../staff/staff-rules.js';
import { lockCustomer } from '../wallet/ledgers.js';
import { WalletService, type WalletSummaryDto } from '../wallet/wallet.service.js';
import { addTwelveMonths, generateGiftCardCode, hashGiftCardCode, normalizeGiftCardCode } from './gift-card-code.js';

export type GiftCardStatus = 'ACTIVE' | 'REDEEMED' | 'EXPIRED' | 'CANCELLED';
export const GIFT_CARDS_LIST_LIMIT = 200;

/** Admin view. The full code is never returned again after creation (only its last 4 characters). */
export interface GiftCardDto {
  id: string;
  codeLast4: string;
  amount: number;
  expiresOn: string;
  status: GiftCardStatus;
  note: string | null;
  redeemedAt: string | null;
  redeemedByUserId: string | null;
  cancelledAt: string | null;
  createdAt: string;
}
/** POST /gift-cards response: the card plus its full code, shown this one time only. */
export interface CreatedGiftCardDto extends GiftCardDto {
  code: string;
}

export function giftCardStatus(c: Pick<GiftCard, 'active' | 'redeemedAt' | 'expiresOn'>, today: string): GiftCardStatus {
  if (c.redeemedAt) return 'REDEEMED';
  if (!c.active) return 'CANCELLED';
  return fromDbDate(c.expiresOn) < today ? 'EXPIRED' : 'ACTIVE';
}

export function toGiftCardDto(c: GiftCard, today: string): GiftCardDto {
  return {
    id: c.id,
    codeLast4: c.codeLast4,
    amount: moneyToApi(c.amount),
    expiresOn: fromDbDate(c.expiresOn),
    status: giftCardStatus(c, today),
    note: c.note ?? null,
    redeemedAt: c.redeemedAt ? c.redeemedAt.toISOString() : null,
    redeemedByUserId: c.redeemedByUserId ?? null,
    cancelledAt: c.cancelledAt ? c.cancelledAt.toISOString() : null,
    createdAt: c.createdAt.toISOString(),
  };
}

/** List filter by derived status, evaluated against today's Riyadh date. */
export function giftCardStatusWhere(status: GiftCardStatus | undefined, today: string): Prisma.GiftCardWhereInput {
  const day = toDbDate(today);
  switch (status) {
    case 'REDEEMED': return { redeemedAt: { not: null } };
    case 'CANCELLED': return { redeemedAt: null, active: false };
    case 'EXPIRED': return { redeemedAt: null, active: true, expiresOn: { lt: day } };
    case 'ACTIVE': return { redeemedAt: null, active: true, expiresOn: { gte: day } };
    default: return {};
  }
}

const invalidCode = () => new AppException(ErrorCode.GIFT_CARD_INVALID, HttpStatus.BAD_REQUEST);

/**
 * F7 gift cards: admin-issued (no online sale), redeemed IN FULL into the redeemer's wallet, then spent with the
 * existing WALLET payment method. Only a hash of each code is stored. Every write is audited.
 */
@Injectable()
export class GiftCardsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly wallet: WalletService,
  ) {}

  async list(q: { status?: GiftCardStatus }, now: Date = new Date()): Promise<GiftCardDto[]> {
    const today = riyadhToday(now);
    const rows = await this.prisma.giftCard.findMany({
      where: giftCardStatusWhere(q.status, today),
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: GIFT_CARDS_LIST_LIMIT,
    });
    return rows.map((r) => toGiftCardDto(r, today));
  }

  /** Whole SAR 50-5000; expiry defaults to 12 months from today (Riyadh) and may not be in the past. */
  async create(actor: AuthUser, dto: { amount: number; expiresOn?: string; note?: string }, now: Date = new Date()): Promise<CreatedGiftCardDto> {
    const today = riyadhToday(now);
    const expiresOn = dto.expiresOn ?? addTwelveMonths(today);
    if (expiresOn < today) throw new AppException(ErrorCode.INVALID_DATE_RANGE, HttpStatus.BAD_REQUEST);
    const code = generateGiftCardCode();
    const canonical = normalizeGiftCardCode(code)!;
    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.giftCard.create({
        data: {
          codeHash: hashGiftCardCode(canonical),
          codeLast4: canonical.slice(-4),
          amount: new Prisma.Decimal(dto.amount),
          expiresOn: toDbDate(expiresOn),
          active: true,
          note: dto.note?.trim() || null,
          createdByUserId: actor.id,
        },
      });
      // The audit log never contains the code (only its last 4 characters).
      await this.audit.record(tx, {
        actorUserId: actor.id, action: 'GIFT_CARD_CREATED', entityType: 'GIFT_CARD', entityId: created.id,
        after: toGiftCardDto(created, today),
      });
      return created;
    });
    return { ...toGiftCardDto(row, today), code };
  }

  /** Edit expiry / note of a card that is not redeemed or cancelled. */
  async update(actor: AuthUser, id: string, dto: { expiresOn?: string; note?: string | null }, now: Date = new Date()): Promise<GiftCardDto> {
    const today = riyadhToday(now);
    return this.prisma.$transaction(async (tx) => {
      const existing = await this.lockEditable(tx, id);
      if (dto.expiresOn !== undefined && dto.expiresOn < today) throw new AppException(ErrorCode.INVALID_DATE_RANGE, HttpStatus.BAD_REQUEST);
      const row = await tx.giftCard.update({
        where: { id },
        data: {
          expiresOn: dto.expiresOn === undefined ? undefined : toDbDate(dto.expiresOn),
          note: dto.note === undefined ? undefined : dto.note?.trim() || null,
        },
      });
      const out = toGiftCardDto(row, today);
      await this.audit.record(tx, {
        actorUserId: actor.id, action: 'GIFT_CARD_UPDATED', entityType: 'GIFT_CARD', entityId: id,
        before: toGiftCardDto(existing, today), after: out,
      });
      return out;
    });
  }

  /** Cancels an unredeemed card (final). */
  async cancel(actor: AuthUser, id: string, now: Date = new Date()): Promise<GiftCardDto> {
    const today = riyadhToday(now);
    return this.prisma.$transaction(async (tx) => {
      const existing = await this.lockEditable(tx, id);
      const row = await tx.giftCard.update({ where: { id }, data: { active: false, cancelledAt: now } });
      const out = toGiftCardDto(row, today);
      await this.audit.record(tx, {
        actorUserId: actor.id, action: 'GIFT_CARD_CANCELLED', entityType: 'GIFT_CARD', entityId: id,
        before: toGiftCardDto(existing, today), after: out,
      });
      return out;
    });
  }

  /**
   * Customer redemption, in ONE transaction: lock the card row (by code hash), check it is active, unredeemed and not
   * expired (Riyadh date, inclusive), mark it redeemed by this customer (conditional update), lock the customer row
   * and add exactly one CREDIT_GIFT_CARD wallet row (unique gift_card_id), audit. Lock order card -> customer (wallet
   * payments lock booking -> customer; nothing locks customer -> card). Unknown, malformed, expired, cancelled and
   * already-redeemed codes all answer the same 400 GIFT_CARD_INVALID.
   */
  async redeem(customer: AuthUser, code: string, now: Date = new Date()): Promise<WalletSummaryDto & { creditedAmount: number }> {
    const canonical = normalizeGiftCardCode(code);
    if (!canonical) throw invalidCode();
    const codeHash = hashGiftCardCode(canonical);
    const today = riyadhToday(now);
    const credited = await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM gift_cards WHERE code_hash = ${codeHash} FOR UPDATE`;
      if (locked.length === 0) throw invalidCode();
      const card = await tx.giftCard.findUnique({ where: { id: locked[0]!.id } });
      if (!card || giftCardStatus(card, today) !== 'ACTIVE') throw invalidCode();
      const marked = await tx.giftCard.updateMany({
        where: { id: card.id, redeemedAt: null, active: true },
        data: { redeemedAt: now, redeemedByUserId: customer.id },
      });
      if (marked.count !== 1) throw invalidCode();
      await lockCustomer(tx, customer.id);
      await tx.walletTransaction.create({
        data: { customerId: customer.id, type: 'CREDIT_GIFT_CARD', amount: card.amount, giftCardId: card.id, createdByUserId: customer.id },
      });
      await this.audit.record(tx, {
        actorUserId: customer.id, action: 'GIFT_CARD_REDEEMED', entityType: 'GIFT_CARD', entityId: card.id,
        after: { customerId: customer.id, amount: moneyToApi(card.amount), codeLast4: card.codeLast4 },
      });
      return moneyToApi(card.amount);
    });
    return { ...(await this.wallet.summary(customer.id)), creditedAmount: credited };
  }

  private async lockEditable(tx: Prisma.TransactionClient, id: string): Promise<GiftCard> {
    await tx.$queryRaw`SELECT id FROM gift_cards WHERE id = ${id} FOR UPDATE`;
    const card = await tx.giftCard.findUnique({ where: { id } });
    if (!card) throw new AppException(ErrorCode.GIFT_CARD_NOT_FOUND, HttpStatus.NOT_FOUND);
    if (card.redeemedAt || !card.active) throw new AppException(ErrorCode.GIFT_CARD_NOT_EDITABLE, HttpStatus.CONFLICT);
    return card;
  }
}
