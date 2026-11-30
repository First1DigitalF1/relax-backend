/**
 * P4 pure booking rules (no Nest/Prisma/clock): status transitions, the customer cancellation policy and overlaps.
 * Payment status is not part of these rules (P5).
 */
import type { BookingStatus } from '../generated/prisma/enums.js';

/** Statuses that hold the staff member's time. */
export const ACTIVE_BOOKING_STATUSES: readonly BookingStatus[] = ['PENDING', 'CONFIRMED'];

/**
 * Admin transitions. PENDING -> CONFIRMED | CANCELLED; CONFIRMED -> COMPLETED | NO_SHOW | CANCELLED.
 * COMPLETED, CANCELLED and NO_SHOW are final.
 */
const ADMIN_TRANSITIONS: Record<BookingStatus, readonly BookingStatus[]> = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['COMPLETED', 'NO_SHOW', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
  NO_SHOW: [],
};

export type TransitionProblem = 'INVALID_TRANSITION' | 'NOT_STARTED_YET' | null;

/** Admin status change check. COMPLETED and NO_SHOW are only possible once the booking start time has passed. */
export function checkAdminTransition(from: BookingStatus, to: BookingStatus, startsAt: Date, now: Date): TransitionProblem {
  if (!ADMIN_TRANSITIONS[from].includes(to)) return 'INVALID_TRANSITION';
  if ((to === 'COMPLETED' || to === 'NO_SHOW') && now.getTime() < startsAt.getTime()) return 'NOT_STARTED_YET';
  return null;
}

/**
 * Staff transitions on their own assigned bookings: only CONFIRMED -> COMPLETED | NO_SHOW, and only once the booking
 * start time has passed. Staff never confirm, cancel or touch PENDING / final bookings.
 */
export function checkStaffTransition(from: BookingStatus, to: BookingStatus, startsAt: Date, now: Date): TransitionProblem {
  if (from !== 'CONFIRMED' || (to !== 'COMPLETED' && to !== 'NO_SHOW')) return 'INVALID_TRANSITION';
  if (now.getTime() < startsAt.getTime()) return 'NOT_STARTED_YET';
  return null;
}

/**
 * Customer cancellation policy (backend AGENTS.md business defaults): >= 12 h before the start: no fee;
 * 3-12 h: 50 %; < 3 h: 100 %. After the start time the customer can no longer cancel (null).
 * Only PENDING or CONFIRMED bookings can be cancelled. Admin-initiated cancellation never carries a fee.
 */
export function customerCancellationFeePercent(startsAt: Date, now: Date): number | null {
  const hours = (startsAt.getTime() - now.getTime()) / 3_600_000;
  if (hours <= 0) return null;
  if (hours >= 12) return 0;
  if (hours >= 3) return 50;
  return 100;
}

/** Slice 3: a customer may move an active booking herself only while it is still free to cancel (>= 12 h ahead). */
export const CUSTOMER_RESCHEDULE_MIN_HOURS = 12;
export function canCustomerReschedule(status: BookingStatus, startsAt: Date, now: Date): boolean {
  return ACTIVE_BOOKING_STATUSES.includes(status) && startsAt.getTime() - now.getTime() >= CUSTOMER_RESCHEDULE_MIN_HOURS * 3_600_000;
}

export const canCustomerCancel = (status: BookingStatus): boolean => ACTIVE_BOOKING_STATUSES.includes(status);

/** Half-open minute intervals on one local day overlap (touching bookings do not). */
export function minutesOverlap(a: { start: number; end: number }, b: { start: number; end: number }): boolean {
  return a.start < b.end && b.start < a.end;
}
