/**
 * Time helpers for UniSync.
 *
 * All instants are stored in UTC. The university operates in Asia/Colombo
 * (UTC+05:30, no daylight saving), so all conversions are fixed-offset
 * arithmetic. Keeping them in one pure module makes them easy to test and
 * easy to extend if a DST time zone is ever needed.
 */

export const COLOMBO_TIME_ZONE = "Asia/Colombo";
export const COLOMBO_OFFSET_MINUTES = 330; // +05:30
const MS_PER_MINUTE = 60_000;

export const WEEKDAY_LABELS: Record<number, string> = {
  1: "Mon",
  2: "Tue",
  3: "Wed",
  4: "Thu",
  5: "Fri",
  6: "Sat",
  7: "Sun",
};

/** Calendar date (YYYY-MM-DD) of an instant in Asia/Colombo. */
export function colomboDateString(date: Date = new Date()): string {
  return new Date(date.getTime() + COLOMBO_OFFSET_MINUTES * MS_PER_MINUTE)
    .toISOString()
    .slice(0, 10);
}

/** Build a UTC instant from a Colombo calendar date and wall-clock time. */
export function colomboToUtc(dateStr: string, timeStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh = 0, mm = 0] = timeStr.split(":").map(Number);
  return new Date(
    Date.UTC(y, m - 1, d, hh, mm) - COLOMBO_OFFSET_MINUTES * MS_PER_MINUTE,
  );
}

/** Split a UTC instant into Colombo calendar date, wall time and ISO weekday. */
export function utcToColomboParts(date: Date): {
  dateStr: string;
  timeStr: string;
  weekday: number; // 1 = Monday ... 7 = Sunday
} {
  const shifted = new Date(
    date.getTime() + COLOMBO_OFFSET_MINUTES * MS_PER_MINUTE,
  );
  const dateStr = shifted.toISOString().slice(0, 10);
  return {
    dateStr,
    timeStr: shifted.toISOString().slice(11, 16),
    weekday: isoWeekdayFromDateString(dateStr),
  };
}

/** ISO weekday (1 = Mon ... 7 = Sun) for a YYYY-MM-DD date string. */
export function isoWeekdayFromDateString(dateStr: string): number {
  const dow = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
  return dow === 0 ? 7 : dow;
}

/** Add days to a YYYY-MM-DD date string. */
export function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Add minutes to an instant. */
export function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * MS_PER_MINUTE);
}

/** UTC instant of 00:00 Colombo time on the given date. */
export function startOfColomboDay(dateStr: string): Date {
  return colomboToUtc(dateStr, "00:00");
}

/** Whole days from `b` to `a` (a - b) for YYYY-MM-DD strings. */
export function diffDaysDateStrings(a: string, b: string): number {
  return Math.round(
    (Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000,
  );
}

/** All dates from startDate to endDate inclusive (empty when end < start). */
export function eachDateInclusive(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  if (endDate < startDate) return dates;
  let current = startDate;
  while (current <= endDate) {
    dates.push(current);
    current = addDays(current, 1);
  }
  return dates;
}

/** Monday (YYYY-MM-DD) of the Colombo week containing the date. */
export function startOfWeekDateString(dateStr: string): string {
  const weekday = isoWeekdayFromDateString(dateStr);
  return addDays(dateStr, -(weekday - 1));
}

// ---------------------------------------------------------------------------
// Display formatting (always Asia/Colombo)
// ---------------------------------------------------------------------------

const dateFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: COLOMBO_TIME_ZONE,
  weekday: "short",
  day: "2-digit",
  month: "short",
  year: "numeric",
});

const shortDateFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: COLOMBO_TIME_ZONE,
  day: "2-digit",
  month: "short",
});

const timeFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: COLOMBO_TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function formatColomboDate(date: Date | string): string {
  return dateFmt.format(typeof date === "string" ? new Date(date) : date);
}

export function formatColomboShortDate(date: Date | string): string {
  return shortDateFmt.format(typeof date === "string" ? new Date(date) : date);
}

export function formatColomboTime(date: Date | string): string {
  return timeFmt.format(typeof date === "string" ? new Date(date) : date);
}

export function formatColomboDateTime(date: Date | string): string {
  const value = typeof date === "string" ? new Date(date) : date;
  return `${dateFmt.format(value)}, ${timeFmt.format(value)}`;
}

export function formatColomboDateRange(startAt: Date | string, endAt: Date | string): string {
  const s = typeof startAt === "string" ? new Date(startAt) : startAt;
  const e = typeof endAt === "string" ? new Date(endAt) : endAt;
  const sameDay = colomboDateString(s) === colomboDateString(e);
  if (sameDay) return `${dateFmt.format(s)}, ${timeFmt.format(s)} – ${timeFmt.format(e)}`;
  return `${formatColomboDateTime(s)} – ${formatColomboDateTime(e)}`;
}

/** Human-readable duration from minutes, e.g. 90 -> "1 h 30 min". */
export function formatMinutes(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h} h`;
  return `${h} h ${m} min`;
}

/** Overlap in minutes between two half-open intervals; 0 when not overlapping. */
export function overlapMinutes(
  aStart: Date,
  aEnd: Date,
  bStart: Date,
  bEnd: Date,
): number {
  const start = Math.max(aStart.getTime(), bStart.getTime());
  const end = Math.min(aEnd.getTime(), bEnd.getTime());
  return Math.max(0, Math.round((end - start) / MS_PER_MINUTE));
}

/** Parse an ISO instant string; returns null if invalid. */
export function parseInstant(value: unknown): Date | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Check YYYY-MM-DD shape and validity. */
export function isValidDateString(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Check HH:mm or HH:mm:ss and return minutes since midnight; null if invalid. */
export function parseTimeToMinutes(value: string): number | null {
  const match = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(value);
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (hh > 23 || mm > 59) return null;
  return hh * 60 + mm;
}
