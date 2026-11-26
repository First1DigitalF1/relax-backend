import { Prisma } from '../generated/prisma/client.js';
import type { ReviewStatus } from '../generated/prisma/enums.js';

/** W2-F2: a customer may edit their review for 7 days after submitting it, while it is not PUBLISHED. */
export const REVIEW_EDIT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
export const REVIEW_COMMENT_MAX = 1000;

/** Admin moderation targets. PENDING is only the initial state. */
export const REVIEW_MODERATION_TARGETS = ['PUBLISHED', 'HIDDEN'] as const;
export type ReviewModerationTarget = (typeof REVIEW_MODERATION_TARGETS)[number];

/** Moderation: any status may move to PUBLISHED or HIDDEN, except to the status it already has. */
export function canModerate(from: ReviewStatus, to: ReviewModerationTarget): boolean {
  return from !== to;
}

export function editWindowOpen(createdAt: Date, now: Date): boolean {
  return now.getTime() - createdAt.getTime() <= REVIEW_EDIT_WINDOW_MS;
}

/** Earliest createdAt that is still editable at `now` (for the conditional update). */
export function editWindowStart(now: Date): Date {
  return new Date(now.getTime() - REVIEW_EDIT_WINDOW_MS);
}

/** Public display name: the first word of the account name only (no surname, email or phone). */
export function publicFirstName(name: string | null | undefined): string {
  const first = (name ?? '').trim().split(/\s+/)[0];
  return first ? first : 'عميلة';
}

/** Optional comment: trimmed; empty becomes null. */
export function normalizeComment(comment: string | null | undefined): string | null {
  const c = comment?.trim();
  return c ? c : null;
}

/**
 * Service rating cache from the PUBLISHED ratings: average rounded half-up to 2 decimals (Decimal(3,2)) and count.
 * Always recomputed from the reviews, never incremented.
 */
export function ratingSummary(ratings: number[]): { rating: Prisma.Decimal; reviewsCount: number } {
  if (ratings.length === 0) return { rating: new Prisma.Decimal(0), reviewsCount: 0 };
  const sum = ratings.reduce((s, r) => s + r, 0);
  return {
    rating: new Prisma.Decimal(sum).div(ratings.length).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP),
    reviewsCount: ratings.length,
  };
}
