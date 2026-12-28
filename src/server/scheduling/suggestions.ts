/**
 * Pure alternative-slot and alternative-due-date suggestion algorithms
 * (FR-E7, FR-E8, Section 4.3). Deterministic; no database access.
 */
import {
  addDays,
  addMinutes,
  colomboDateString,
  colomboToUtc,
  isoWeekdayFromDateString,
  parseTimeToMinutes,
} from "@/lib/time";
import {
  evaluateDeadlineImpact,
  roundHours,
  type DeadlineImpact,
  type DeadlineLike,
} from "./workload";

export const SUGGESTION_GRID_MINUTES = 15;
export const SUGGESTION_LIMIT = 5;

export type SlotWindow = { startAt: Date; endAt: Date };

/**
 * Generates every candidate start on the 15-minute grid within working hours,
 * allowed weekdays and term dates, starting from max(now, preferredStart).
 */
export function generateSlotCandidates(input: {
  preferredStart: Date;
  now: Date;
  rangeDays: number;
  termStart: string;
  termEnd: string;
  dayStartTime: string;
  dayEndTime: string;
  allowedWeekdays: readonly number[];
  durationMinutes: number;
  gridMinutes?: number;
}): SlotWindow[] {
  const grid = input.gridMinutes ?? SUGGESTION_GRID_MINUTES;
  const dayStart = parseTimeToMinutes(input.dayStartTime);
  const dayEnd = parseTimeToMinutes(input.dayEndTime);
  if (
    dayStart === null ||
    dayEnd === null ||
    input.durationMinutes <= 0 ||
    dayEnd - input.durationMinutes < dayStart
  ) {
    return [];
  }

  const searchBase =
    input.preferredStart.getTime() > input.now.getTime()
      ? input.preferredStart
      : input.now;
  const baseDate = colomboDateString(searchBase);
  const lastAllowedDate = addDays(baseDate, Math.max(1, input.rangeDays) - 1);
  const fromDate = baseDate > input.termStart ? baseDate : input.termStart;
  const toDate = lastAllowedDate < input.termEnd ? lastAllowedDate : input.termEnd;
  if (toDate < fromDate) return [];

  const allowed = new Set(input.allowedWeekdays);
  const lastStartMinute = dayEnd - input.durationMinutes;
  const candidates: SlotWindow[] = [];
  const nowMs = input.now.getTime();

  for (let date = fromDate; date <= toDate; date = addDays(date, 1)) {
    if (!allowed.has(isoWeekdayFromDateString(date))) continue;
    for (let minute = dayStart; minute <= lastStartMinute; minute += grid) {
      const hh = String(Math.floor(minute / 60)).padStart(2, "0");
      const mm = String(minute % 60).padStart(2, "0");
      const startAt = colomboToUtc(date, `${hh}:${mm}`);
      if (startAt.getTime() < nowMs) continue;
      candidates.push({
        startAt,
        endAt: addMinutes(startAt, input.durationMinutes),
      });
    }
  }
  return candidates;
}

export type SlotCandidateEvaluation = {
  startAt: Date;
  endAt: Date;
  /** Number of distinct conflicting published activities. */
  conflictCount: number;
  /** Students affected across the conflicting published activities. */
  affectedStudentCount: number;
};

export type SlotSuggestion = {
  startAt: string;
  endAt: string;
  clear: boolean;
  conflictCount: number;
  affectedStudentCount: number;
};

function proximity(a: Date, preferred: Date): number {
  return Math.abs(a.getTime() - preferred.getTime());
}

/**
 * Ranks evaluated candidates: clear slots first by closeness to the preferred
 * start then earlier start; if fewer than `limit` clear slots exist, fills with
 * the lowest-conflict candidates marked clear: false.
 */
export function rankSlotCandidates(
  candidates: readonly SlotCandidateEvaluation[],
  preferredStart: Date,
  limit: number = SUGGESTION_LIMIT,
): SlotSuggestion[] {
  const byProximity = (
    a: SlotCandidateEvaluation,
    b: SlotCandidateEvaluation,
  ): number =>
    proximity(a.startAt, preferredStart) - proximity(b.startAt, preferredStart) ||
    a.startAt.getTime() - b.startAt.getTime();

  const clear = candidates.filter((c) => c.conflictCount === 0).sort(byProximity);
  const chosen = clear.slice(0, limit);
  if (chosen.length < limit) {
    const contested = candidates
      .filter((c) => c.conflictCount > 0)
      .sort(
        (a, b) =>
          a.conflictCount - b.conflictCount ||
          a.affectedStudentCount - b.affectedStudentCount ||
          byProximity(a, b),
      );
    chosen.push(...contested.slice(0, limit - chosen.length));
  }

  return chosen.map((c) => ({
    startAt: c.startAt.toISOString(),
    endAt: c.endAt.toISOString(),
    clear: c.conflictCount === 0,
    conflictCount: c.conflictCount,
    affectedStudentCount: c.affectedStudentCount,
  }));
}

export type DeadlineCandidateEvaluation = {
  dueAt: Date;
  impact: DeadlineImpact;
};

export type DeadlineSuggestion = {
  dueAt: string;
  maxCount: number;
  maxEffort: number;
  clear: boolean;
};

export function isDeadlineCandidateClear(
  impact: Pick<DeadlineImpact, "maxCount" | "maxEffort">,
  medium: { mediumDeadlineCount: number; mediumEffortHours: number },
): boolean {
  return (
    impact.maxCount < medium.mediumDeadlineCount &&
    impact.maxEffort < medium.mediumEffortHours
  );
}

/** Sort by lowest max effort, then lowest max count, then closest to preferred. */
export function rankDeadlineCandidates(
  candidates: readonly DeadlineCandidateEvaluation[],
  preferredDueAt: Date,
  medium: { mediumDeadlineCount: number; mediumEffortHours: number },
  limit: number = SUGGESTION_LIMIT,
): DeadlineSuggestion[] {
  return [...candidates]
    .sort(
      (a, b) =>
        a.impact.maxEffort - b.impact.maxEffort ||
        a.impact.maxCount - b.impact.maxCount ||
        Math.abs(a.dueAt.getTime() - preferredDueAt.getTime()) -
          Math.abs(b.dueAt.getTime() - preferredDueAt.getTime()) ||
        a.dueAt.getTime() - b.dueAt.getTime(),
    )
    .slice(0, limit)
    .map((c) => ({
      dueAt: c.dueAt.toISOString(),
      maxCount: c.impact.maxCount,
      maxEffort: roundHours(c.impact.maxEffort),
      clear: isDeadlineCandidateClear(c.impact, medium),
    }));
}

/**
 * Candidate due dates: each day from the preferred date for `rangeDays` days
 * at the original Colombo time-of-day, within term dates and still in the future.
 */
export function generateDeadlineCandidates(input: {
  preferredDueAt: Date;
  now: Date;
  rangeDays: number;
  termStart: string;
  termEnd: string;
}): Date[] {
  const timeStr = utcToColomboTime(input.preferredDueAt);
  const baseDate = colomboDateString(input.preferredDueAt);
  const lastDate = addDays(baseDate, Math.max(1, input.rangeDays) - 1);
  const toDate = lastDate < input.termEnd ? lastDate : input.termEnd;
  if (toDate < input.termStart) return [];

  const out: Date[] = [];
  for (let date = input.termStart; date <= toDate; date = addDays(date, 1)) {
    if (date < baseDate) continue;
    const dueAt = colomboToUtc(date, timeStr);
    if (dueAt.getTime() > input.now.getTime()) out.push(dueAt);
  }
  return out;
}

function utcToColomboTime(date: Date): string {
  const shifted = new Date(date.getTime() + 330 * 60_000);
  return shifted.toISOString().slice(11, 16);
}

/**
 * Computes the impact of placing a candidate deadline at `dueAt` across all
 * enrolled students, excluding the activity being edited.
 */
export function evaluateDeadlineCandidate(input: {
  dueAt: Date;
  hours: number;
  deadlinesByStudent: Map<string, readonly DeadlineLike[]>;
  excludeId?: string | null;
  rules: Parameters<typeof evaluateDeadlineImpact>[0]["rules"];
}): DeadlineCandidateEvaluation {
  const impact = evaluateDeadlineImpact({
    deadlinesByStudent: input.deadlinesByStudent,
    candidate: {
      dueDate: colomboDateString(input.dueAt),
      hours: input.hours,
      excludeId: input.excludeId ?? null,
    },
    rules: input.rules,
  });
  return { dueAt: input.dueAt, impact };
}
