/**
 * W2 pure staff/schedule rules (no Nest/Prisma), unit-tested in scripts/staff-rules.test.ts.
 *
 * Business timezone: Asia/Riyadh (UTC+3, no DST). Times are local "HH:mm" strings; dates are local calendar dates
 * "YYYY-MM-DD" stored in Postgres DATE columns. Weekdays: 0 = Sunday … 6 = Saturday (JavaScript getUTCDay of the
 * local date). Overnight shifts are not supported (start < end within one day; "24:00" may end a shift).
 */
export const BUSINESS_TIMEZONE = 'Asia/Riyadh';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const END_TIME = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MINUTES = 24 * 60;

export const isTime = (v: unknown): v is string => typeof v === 'string' && TIME.test(v);
export const isEndTime = (v: unknown): v is string => typeof v === 'string' && END_TIME.test(v);

/** "HH:mm" -> minutes since midnight. */
export function toMinutes(time: string): number {
  const [h = 0, m = 0] = time.split(':').map(Number);
  return h * 60 + m;
}

/** A real calendar date in "YYYY-MM-DD" form (rejects 2026-02-30). */
export function isLocalDate(v: unknown): v is string {
  if (typeof v !== 'string' || !DATE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** "YYYY-MM-DD" -> Date at UTC midnight (what Prisma stores in a DATE column). */
export function toDbDate(date: string): Date {
  return new Date(`${date}T00:00:00Z`);
}

/** DATE column value -> "YYYY-MM-DD". */
export function fromDbDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Today's local date in Asia/Riyadh. */
export function riyadhToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Weekday (0 = Sunday) of a local date. */
export function weekdayOf(date: string): number {
  return toDbDate(date).getUTCDay();
}

const dayIndex = (date: string) => Math.round(toDbDate(date).getTime() / 86_400_000);

export interface Shift {
  weekday: number;
  startTime: string;
  endTime: string;
}

/** Valid weekday and a non-empty same-day time range. */
export function isValidShift(s: Shift): boolean {
  return (
    Number.isInteger(s.weekday) &&
    s.weekday >= 0 &&
    s.weekday <= 6 &&
    isTime(s.startTime) &&
    isEndTime(s.endTime) &&
    toMinutes(s.startTime) < toMinutes(s.endTime)
  );
}

/**
 * First pair of overlapping shifts on the same weekday, or null. Touching shifts (10:00-14:00, 14:00-18:00) are
 * allowed. Returns indexes into the input array.
 */
export function findShiftOverlap(shifts: Shift[]): [number, number] | null {
  const order = shifts.map((s, i) => ({ ...s, i })).sort((a, b) => a.weekday - b.weekday || toMinutes(a.startTime) - toMinutes(b.startTime));
  for (let k = 1; k < order.length; k++) {
    const prev = order[k - 1]!;
    const cur = order[k]!;
    if (prev.weekday === cur.weekday && toMinutes(cur.startTime) < toMinutes(prev.endTime)) return [prev.i, cur.i];
  }
  return null;
}

/** A date range, optionally narrowed to a time range (only meaningful on a single day). */
export interface DateTimeRange {
  startDate: string;
  endDate: string;
  startTime?: string | null;
  endTime?: string | null;
}

export type RangeProblem = 'INVALID_DATE_RANGE' | 'SCHEDULE_INVALID_TIME_RANGE' | null;

/**
 * Valid dates with end >= start; times must be given together, only on a single day, with start < end.
 * `allowTimes` = false for whole-day records (leave, holidays).
 */
export function checkRange(r: DateTimeRange, allowTimes: boolean): RangeProblem {
  if (!isLocalDate(r.startDate) || !isLocalDate(r.endDate) || r.endDate < r.startDate) return 'INVALID_DATE_RANGE';
  const hasStart = r.startTime != null;
  const hasEnd = r.endTime != null;
  if (!hasStart && !hasEnd) return null;
  if (!allowTimes || hasStart !== hasEnd || r.startDate !== r.endDate) return 'SCHEDULE_INVALID_TIME_RANGE';
  if (!isTime(r.startTime) || !isEndTime(r.endTime) || toMinutes(r.startTime!) >= toMinutes(r.endTime!)) {
    return 'SCHEDULE_INVALID_TIME_RANGE';
  }
  return null;
}

/** Absolute [start, end) minutes of a valid range (whole days when no times). */
export function rangeMinutes(r: DateTimeRange): [number, number] {
  const start = dayIndex(r.startDate) * DAY_MINUTES + (r.startTime ? toMinutes(r.startTime) : 0);
  const end = r.startTime && r.endTime
    ? dayIndex(r.endDate) * DAY_MINUTES + toMinutes(r.endTime)
    : (dayIndex(r.endDate) + 1) * DAY_MINUTES;
  return [start, end];
}

/** Half-open overlap: ranges that only touch do not overlap. */
export function rangesOverlap(a: DateTimeRange, b: DateTimeRange): boolean {
  const [as, ae] = rangeMinutes(a);
  const [bs, be] = rangeMinutes(b);
  return as < be && bs < ae;
}

/** Whole-number-or-2-decimals percent within 0..100. */
export function isValidCommissionRate(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100 && Math.round(v * 100) === v * 100;
}
