import { HttpStatus } from '@nestjs/common';
import { ACTIVE_BOOKING_STATUSES } from '../bookings/booking-rules.js';
import { AppException } from '../common/app.exception.js';
import { ErrorCode } from '../common/error-codes.js';
import type { Prisma } from '../generated/prisma/client.js';
import { fromDbDate, rangesOverlap, toMinutes, weekdayOf, type DateTimeRange, type Shift } from './staff-rules.js';

/**
 * Batch 3c: schedule / time-off / deactivation changes must not strand an active booking. All checks run inside the
 * writer's transaction after lockStaff() (SELECT ... FOR UPDATE on the staff row): booking creation takes the same
 * lock and re-checks availability under it, so the two can never commit conflicting data.
 */
export interface BookingSlot {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
}

/** Active (PENDING / CONFIRMED) bookings of the staff member that have not ended yet, in start order. */
export async function activeFutureBookings(tx: Prisma.TransactionClient, staffId: string, now: Date): Promise<BookingSlot[]> {
  const rows = await tx.booking.findMany({
    where: { staffId, status: { in: [...ACTIVE_BOOKING_STATUSES] }, endsAt: { gte: now } },
    select: { id: true, date: true, startTime: true, endTime: true },
    orderBy: { startsAt: 'asc' },
  });
  return rows.map((r) => ({ id: r.id, date: fromDbDate(r.date), startTime: r.startTime, endTime: r.endTime }));
}

/** 409 STAFF_BOOKING_CONFLICT: reassign or cancel these bookings first (the client shows the Arabic message). */
export function staffBookingConflict(bookings: BookingSlot[]): AppException {
  return new AppException(ErrorCode.STAFF_BOOKING_CONFLICT, HttpStatus.CONFLICT, {
    bookings: bookings.map((b) => ({ id: b.id, date: b.date, startTime: b.startTime, endTime: b.endTime })),
  });
}

/** Bookings overlapping a time-off range (whole days, or a time range). Touching ranges do not overlap. */
export function bookingsInRange(bookings: BookingSlot[], range: DateTimeRange): BookingSlot[] {
  return bookings.filter((b) => rangesOverlap({ startDate: b.date, endDate: b.date, startTime: b.startTime, endTime: b.endTime }, range));
}

/** Booking lies entirely inside [startTime, endTime] of its day. */
export const withinHours = (b: BookingSlot, startTime: string, endTime: string): boolean =>
  toMinutes(b.startTime) >= toMinutes(startTime) && toMinutes(b.endTime) <= toMinutes(endTime);

/** Bookings a weekly schedule would no longer cover (dates with an active exception follow the exception instead). */
export function bookingsOutsideShifts(bookings: BookingSlot[], shifts: Shift[], exceptionDates: Set<string>): BookingSlot[] {
  return bookings.filter((b) => !exceptionDates.has(b.date)
    && !shifts.some((s) => s.weekday === weekdayOf(b.date) && withinHours(b, s.startTime, s.endTime)));
}
