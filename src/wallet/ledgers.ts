import { HttpStatus } from '@nestjs/common';
import { AppException } from '../common/app.exception.js';
import { ErrorCode } from '../common/error-codes.js';
import { Prisma } from '../generated/prisma/client.js';

type Tx = Prisma.TransactionClient;

/**
 * F6: lock the customer's user row (SELECT ... FOR UPDATE). Every wallet/points balance check and debit, and every
 * admin wallet credit, runs under this lock, so concurrent spends of one customer are checked one after the other.
 * Lock order wherever a booking is involved: booking row first, then this customer row.
 */
export async function lockCustomer(tx: Tx, customerId: string): Promise<void> {
  const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM users WHERE id = ${customerId} FOR UPDATE`;
  if (rows.length === 0) throw new AppException(ErrorCode.CUSTOMER_NOT_FOUND, HttpStatus.NOT_FOUND);
}

/** Wallet balance = sum of the customer's ledger rows (SAR). */
export async function walletBalance(tx: Tx, customerId: string): Promise<Prisma.Decimal> {
  const sum = await tx.walletTransaction.aggregate({ where: { customerId }, _sum: { amount: true } });
  return new Prisma.Decimal(sum._sum.amount ?? 0);
}

/** Points balance = sum of the customer's loyalty ledger rows (earned minus redeemed). */
export async function pointsBalance(tx: Tx, customerId: string): Promise<number> {
  const sum = await tx.loyaltyTransaction.aggregate({ where: { customerId }, _sum: { points: true } });
  return sum._sum.points ?? 0;
}

/** SAR value of whole points at the given point value, rounded DOWN to halalas (never overstated). */
export function pointsToSar(points: number, pointValueSar: Prisma.Decimal | number): Prisma.Decimal {
  return new Prisma.Decimal(points).mul(pointValueSar).toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN);
}
