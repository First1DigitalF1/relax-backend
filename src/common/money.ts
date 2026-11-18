import { Prisma } from '../generated/prisma/client.js';

/**
 * Money convention (see AGENTS.md):
 * - DB: Decimal(12, 2), SAR.
 * - API: JSON number in SAR, rounded to 2 decimals (halalas), e.g. 25 or 172.5.
 * - All arithmetic happens on Prisma.Decimal on the server; never on floats.
 */
export function moneyToApi(value: Prisma.Decimal | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return Number(value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2));
}

export function moneyFromApi(value: number): Prisma.Decimal {
  return new Prisma.Decimal(value).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}
