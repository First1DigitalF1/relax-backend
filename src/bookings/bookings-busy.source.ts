import { Injectable } from '@nestjs/common';
import type { Interval } from '../availability/availability-engine.js';
import type { StaffBusySource } from '../availability/availability.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { toDbDate, toMinutes } from '../staff/staff-rules.js';
import { ACTIVE_BOOKING_STATUSES } from './booking-rules.js';

/** P4: staff busy time from active (PENDING/CONFIRMED) bookings, consumed by P3 availability. */
@Injectable()
export class PrismaBookingsBusySource implements StaffBusySource {
  constructor(private readonly prisma: PrismaService) {}

  async busyIntervals(staffIds: string[], date: string, excludeBookingId?: string): Promise<Map<string, Interval[]>> {
    const rows = await this.prisma.booking.findMany({
      where: {
        staffId: { in: staffIds }, date: toDbDate(date), status: { in: [...ACTIVE_BOOKING_STATUSES] },
        ...(excludeBookingId ? { id: { not: excludeBookingId } } : {}),
      },
      select: { staffId: true, startTime: true, endTime: true },
    });
    const map = new Map<string, Interval[]>();
    for (const r of rows) map.set(r.staffId, [...(map.get(r.staffId) ?? []), { start: toMinutes(r.startTime), end: toMinutes(r.endTime) }]);
    return map;
  }
}
