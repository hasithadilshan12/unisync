import { colomboToUtc, utcToColomboParts } from "@/lib/time";

/**
 * Convert an ISO instant into the Asia/Colombo date (YYYY-MM-DD) and 24h time
 * (HH:MM) strings used by <input type="date"> and <input type="time">.
 */
export function instantToColomboInput(iso: string | null | undefined): { date: string; time: string } {
  if (!iso) return { date: "", time: "" };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { date: "", time: "" };
  const parts = utcToColomboParts(d);
  return { date: parts.dateStr, time: parts.timeStr };
}

/** Convert Colombo date + time form values into a UTC ISO instant. */
export function colomboInputToIso(date: string, time: string): string | null {
  if (!date || !time) return null;
  const d = colomboToUtc(date, time);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Add minutes to a HH:MM time string (may wrap past midnight; clamped to 23:59). */
export function addMinutesToTime(time: string, minutes: number): string {
  const [h, m] = time.split(":").map((n) => Number.parseInt(n, 10));
  if (Number.isNaN(h) || Number.isNaN(m)) return time;
  const total = Math.min(23 * 60 + 59, Math.max(0, h * 60 + m + minutes));
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/** Difference in minutes between two HH:MM times on the same day (end - start). */
export function minutesBetweenTimes(start: string, end: string): number {
  const [sh, sm] = start.split(":").map((n) => Number.parseInt(n, 10));
  const [eh, em] = end.split(":").map((n) => Number.parseInt(n, 10));
  if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) return 0;
  return eh * 60 + em - (sh * 60 + sm);
}

/** Today's Colombo date string. */
export function todayColombo(): string {
  return utcToColomboParts(new Date()).dateStr;
}
