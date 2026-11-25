import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { CustomerNotifier, type CustomerEvent, type CustomerEventKind } from '../notifications/customer-notifier.service.js';
import { fromDbDate } from '../staff/staff-rules.js';
import { AuditService } from '../audit/audit.service.js';
import type { AuthUser } from '../auth/auth.decorators.js';
import { AppException } from '../common/app.exception.js';
import { ErrorCode } from '../common/error-codes.js';
import { moneyFromApi, moneyToApi } from '../common/money.js';
import type { Booking, Payment, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { MAX_ORDER_AMOUNT_SAR, validateMoney } from '../pricing/pricing-engine.js';
import {
  bookingPaymentStatus,
  canReview,
  outstandingAmount,
  PAYABLE_BOOKING_STATUSES,
  sumAmounts,
} from './payment-rules.js';
import type { AdminPaymentDto, AdminPaymentQueryDto, PaymentDto, SubmitPaymentDto } from './dto/payment.dto.js';
import type { CustomerContactDto } from '../bookings/dto/booking.dto.js';

type Tx = Prisma.TransactionClient;

/**
 * P5 manual payments (CASH, BANK_TRANSFER). No gateway, no uploads.
 * - Customers submit records for their own payable bookings; one PENDING record per booking at a time; the amount may
 *   not exceed total - confirmed - pending (server-side, from the booking's stored P1 total).
 * - Admins confirm or reject PENDING records once (conditional update: a second confirmation conflicts).
 * - Every write locks the booking row (SELECT ... FOR UPDATE), so concurrent submissions/confirmations for one booking
 *   run in order, and Booking.paidAmount/paymentStatus are recomputed from CONFIRMED payments in the same transaction.
 * - The booking status (P4 lifecycle) is not changed here.
 */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    /** P7: customer notifications (in-app inside the transaction, email after commit). Optional for unit tests. */
    @Optional() private readonly notifier?: CustomerNotifier,
  ) {}

  async submit(customer: AuthUser, bookingId: string, dto: SubmitPaymentDto): Promise<PaymentDto> {
    if (validateMoney(dto.amount, 'amount', { positive: true, max: MAX_ORDER_AMOUNT_SAR }).length > 0) {
      throw new AppException(ErrorCode.VALIDATION_FAILED, HttpStatus.BAD_REQUEST);
    }
    const reference = dto.reference?.trim() || null;
    if (dto.method === 'BANK_TRANSFER' && !reference) throw new AppException(ErrorCode.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, { fields: [{ field: 'reference', errors: ['required'] }] });

    const payment = await this.prisma.$transaction(async (tx) => {
      const booking = await this.lockBooking(tx, bookingId);
      if (booking.customerId !== customer.id) throw bookingNotFound(); // same answer as a missing booking
      if (!PAYABLE_BOOKING_STATUSES.includes(booking.status)) throw new AppException(ErrorCode.BOOKING_NOT_PAYABLE, HttpStatus.CONFLICT);
      const rows = await tx.payment.findMany({ where: { bookingId, status: { in: ['PENDING', 'CONFIRMED'] } } });
      const pending = rows.filter((r) => r.status === 'PENDING');
      if (pending.length > 0) throw new AppException(ErrorCode.PAYMENT_PENDING_EXISTS, HttpStatus.CONFLICT);
      const open = outstandingAmount(booking.totalPayable, sumAmounts(rows.filter((r) => r.status === 'CONFIRMED')), sumAmounts(pending));
      const amount = moneyFromApi(dto.amount);
      if (amount.gt(open)) {
        throw new AppException(ErrorCode.PAYMENT_AMOUNT_EXCEEDS_OUTSTANDING, HttpStatus.BAD_REQUEST, { outstanding: moneyToApi(open) });
      }
      const created = await tx.payment.create({
        data: { bookingId, customerId: customer.id, method: dto.method, amount, reference, status: 'PENDING' },
      });
      await this.audit.record(tx, {
        actorUserId: customer.id,
        action: 'PAYMENT_SUBMITTED',
        entityType: 'PAYMENT',
        entityId: created.id,
        after: { bookingId, method: dto.method, amount: moneyToApi(amount), status: 'PENDING' },
      });
      return created;
    });
    return toPaymentDto(payment);
  }

  async listForBooking(customer: AuthUser, bookingId: string): Promise<PaymentDto[]> {
    const booking = await this.prisma.booking.findUnique({ where: { id: bookingId } });
    if (!booking || booking.customerId !== customer.id) throw bookingNotFound();
    const rows = await this.prisma.payment.findMany({ where: { bookingId }, orderBy: { createdAt: 'desc' } });
    return rows.map(toPaymentDto);
  }

  // ───────────── Admin ─────────────

  async list(query: AdminPaymentQueryDto): Promise<AdminPaymentDto[]> {
    const rows = await this.prisma.payment.findMany({
      where: { status: query.status, method: query.method, bookingId: query.bookingId },
      orderBy: { createdAt: 'asc' },
      take: 200,
    });
    const bookings = await this.prisma.booking.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.bookingId))] } } });
    const contacts = await this.customerContacts(rows.map((r) => r.customerId));
    return rows.map((r) => toAdminDto(r, bookings.find((b) => b.id === r.bookingId)!, contacts.get(r.customerId) ?? null));
  }

  async get(id: string): Promise<AdminPaymentDto> {
    const payment = await this.prisma.payment.findUnique({ where: { id } });
    if (!payment) throw paymentNotFound();
    const booking = await this.prisma.booking.findUniqueOrThrow({ where: { id: payment.bookingId } });
    const contacts = await this.customerContacts([payment.customerId]);
    return toAdminDto(payment, booking, contacts.get(payment.customerId) ?? null);
  }

  /** Admin views only: customer name, email and phone by user id (missing accounts are simply absent). */
  private async customerContacts(ids: string[]): Promise<Map<string, CustomerContactDto>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const users = await this.prisma.user.findMany({ where: { id: { in: unique } }, select: { id: true, name: true, email: true, phone: true } });
    return new Map(users.map((u) => [u.id, { name: u.name, email: u.email ?? null, phone: u.phone ?? null }]));
  }

  /** PENDING -> CONFIRMED once; recomputes the booking's paid amount and payment status. */
  async confirm(actor: AuthUser, id: string, now: Date = new Date()): Promise<AdminPaymentDto> {
    const payment = await this.prisma.payment.findUnique({ where: { id } });
    if (!payment) throw paymentNotFound();
    const event = await this.prisma.$transaction(async (tx) => {
      const booking = await this.lockBooking(tx, payment.bookingId);
      // A cancelled / no-show booking is never marked paid (checked under the booking row lock, so a concurrent
      // cancellation is either seen here or waits for this confirmation to commit).
      if (!PAYABLE_BOOKING_STATUSES.includes(booking.status)) throw new AppException(ErrorCode.BOOKING_NOT_PAYABLE, HttpStatus.CONFLICT);
      const changed = await tx.payment.updateMany({
        where: { id, status: 'PENDING' },
        data: { status: 'CONFIRMED', reviewedAt: now, reviewedByUserId: actor.id },
      });
      if (changed.count !== 1) throw invalidTransition();
      const confirmed = sumAmounts(await tx.payment.findMany({ where: { bookingId: booking.id, status: 'CONFIRMED' } }));
      if (confirmed.gt(booking.totalPayable)) {
        throw new AppException(ErrorCode.PAYMENT_AMOUNT_EXCEEDS_OUTSTANDING, HttpStatus.CONFLICT);
      }
      await tx.booking.update({
        where: { id: booking.id },
        data: { paidAmount: confirmed, paymentStatus: bookingPaymentStatus(booking.totalPayable, confirmed) },
      });
      await this.audit.record(tx, {
        actorUserId: actor.id,
        action: 'PAYMENT_CONFIRMED',
        entityType: 'PAYMENT',
        entityId: id,
        before: { status: 'PENDING' },
        after: { status: 'CONFIRMED', bookingId: booking.id, amount: moneyToApi(payment.amount), bookingPaidAmount: moneyToApi(confirmed) },
      });
      const ev = paymentEvent('PAYMENT_CONFIRMED', payment, booking);
      await this.notifier?.record(tx, ev);
      return ev;
    });
    await this.notifier?.email(event); // P7: only after the commit
    return this.get(id);
  }

  /** PENDING -> REJECTED once, with a reason. The booking's paid amount is unchanged. */
  async reject(actor: AuthUser, id: string, reason: string, now: Date = new Date()): Promise<AdminPaymentDto> {
    const payment = await this.prisma.payment.findUnique({ where: { id } });
    if (!payment) throw paymentNotFound();
    if (!canReview(payment.status)) throw invalidTransition();
    const event = await this.prisma.$transaction(async (tx) => {
      const booking = await this.lockBooking(tx, payment.bookingId);
      const changed = await tx.payment.updateMany({
        where: { id, status: 'PENDING' },
        data: { status: 'REJECTED', reviewedAt: now, reviewedByUserId: actor.id, rejectionReason: reason.trim() },
      });
      if (changed.count !== 1) throw invalidTransition();
      await this.audit.record(tx, {
        actorUserId: actor.id,
        action: 'PAYMENT_REJECTED',
        entityType: 'PAYMENT',
        entityId: id,
        before: { status: 'PENDING' },
        after: { status: 'REJECTED', bookingId: payment.bookingId },
      });
      const ev = { ...paymentEvent('PAYMENT_REJECTED', payment, booking), reason: reason.trim() };
      await this.notifier?.record(tx, ev);
      return ev;
    });
    await this.notifier?.email(event); // P7: only after the commit
    return this.get(id);
  }

  private async lockBooking(tx: Tx, bookingId: string): Promise<Booking> {
    const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM bookings WHERE id = ${bookingId} FOR UPDATE`;
    if (locked.length === 0) throw bookingNotFound();
    return tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
  }
}

function paymentEvent(kind: CustomerEventKind, p: Payment, b: Booking): CustomerEvent {
  return {
    kind, customerId: b.customerId, bookingId: b.id, paymentId: p.id, serviceNameAr: b.serviceNameAr,
    date: fromDbDate(b.date), startTime: b.startTime, amount: moneyToApi(p.amount),
  };
}

const bookingNotFound = () => new AppException(ErrorCode.BOOKING_NOT_FOUND, HttpStatus.NOT_FOUND);
const paymentNotFound = () => new AppException(ErrorCode.PAYMENT_NOT_FOUND, HttpStatus.NOT_FOUND);
const invalidTransition = () => new AppException(ErrorCode.PAYMENT_INVALID_TRANSITION, HttpStatus.CONFLICT);

function toPaymentDto(p: Payment): PaymentDto {
  return {
    id: p.id,
    bookingId: p.bookingId,
    method: p.method,
    amount: moneyToApi(p.amount),
    reference: p.reference,
    status: p.status,
    rejectionReason: p.rejectionReason,
    submittedAt: p.createdAt.toISOString(),
    reviewedAt: p.reviewedAt ? p.reviewedAt.toISOString() : null,
  };
}

function toAdminDto(p: Payment, b: Booking, customer: CustomerContactDto | null): AdminPaymentDto {
  return {
    ...toPaymentDto(p),
    customerId: p.customerId,
    reviewedByUserId: p.reviewedByUserId,
    bookingTotal: moneyToApi(b.totalPayable),
    bookingPaidAmount: moneyToApi(b.paidAmount),
    bookingStatus: b.status,
    customer,
  };
}
