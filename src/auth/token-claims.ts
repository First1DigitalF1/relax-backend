import type { UserRole } from '../generated/prisma/enums.js';

/**
 * JWT claims. `tv` = the account's `tokenVersion` when the token was issued (W2 session revocation).
 * Tokens issued before W2 have no `tv`; they count as version 0, so they keep working until the account's version
 * is incremented for the first time.
 */
export interface JwtPayload {
  sub: string;
  role: UserRole;
  tv?: number;
}

/** The token's session version; a missing or malformed claim counts as 0 (legacy tokens). */
export function tokenVersionOf(payload: Pick<JwtPayload, 'tv'>): number {
  return typeof payload.tv === 'number' && Number.isInteger(payload.tv) && payload.tv >= 0 ? payload.tv : 0;
}
