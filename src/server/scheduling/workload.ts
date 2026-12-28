/**
 * Pure assignment-deadline and workload rules (FR-F, BR-12..BR-17).
 * Every date is a YYYY-MM-DD string in Asia/Colombo; rolling windows are
 * W consecutive Colombo days ending on day D: [D-(W-1), D].
 */
import { addDays, eachDateInclusive } from "@/lib/time";

export type WorkloadLevel = "OK" | "MEDIUM" | "HIGH";

export const LEVEL_RANK: Record<WorkloadLevel, number> = {
  OK: 0,
  MEDIUM: 1,
  HIGH: 2,
};

export type WorkloadRules = {
  windowDays: number;
  mediumDeadlineCount: number;
  highDeadlineCount: number;
  mediumEffortHours: number;
  highEffortHours: number;
  defaultHoursAssignment: number;
  defaultHoursOtherDeadline: number;
  suggestRangeDays: number;
  dayStartTime: string;
  dayEndTime: string;
  allowedWeekdays: number[];
};

export type DeadlineLike = {
  id: string;
  /** Colombo calendar date of the due instant (YYYY-MM-DD). */
  dueDate: string;
  hours: number;
};

export function roundHours(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Workload level for a window (BR-14). */
export function levelFor(
  count: number,
  effortHours: number,
  rules: Pick<
    WorkloadRules,
    | "mediumDeadlineCount"
    | "highDeadlineCount"
    | "mediumEffortHours"
    | "highEffortHours"
  >,
): WorkloadLevel {
  const effort = roundHours(effortHours);
  if (count >= rules.highDeadlineCount || effort >= rules.highEffortHours) {
    return "HIGH";
  }
  if (count >= rules.mediumDeadlineCount || effort >= rules.mediumEffortHours) {
    return "MEDIUM";
  }
  return "OK";
}

export function maxLevel(a: WorkloadLevel, b: WorkloadLevel): WorkloadLevel {
  return LEVEL_RANK[a] >= LEVEL_RANK[b] ? a : b;
}

/** Window end dates (Colombo day D) whose W-day window contains `dueDate`. */
export function windowEndsContaining(dueDate: string, windowDays: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < windowDays; i++) out.push(addDays(dueDate, i));
  return out;
}

/** Start date (inclusive) of the W-day window ending on `windowEnd`. */
export function windowStartFor(windowEnd: string, windowDays: number): string {
  return addDays(windowEnd, -(windowDays - 1));
}

export type WindowStats = { count: number; effortHours: number };

/** Totals of deadlines due inside the W-day window ending on `windowEnd`. */
export function statsForWindow(
  deadlines: readonly DeadlineLike[],
  windowEnd: string,
  windowDays: number,
): WindowStats {
  const start = windowStartFor(windowEnd, windowDays);
  let count = 0;
  let effort = 0;
  for (const d of deadlines) {
    if (d.dueDate >= start && d.dueDate <= windowEnd) {
      count += 1;
      effort += d.hours;
    }
  }
  return { count, effortHours: roundHours(effort) };
}

export type StudentDeadlineImpact = {
  studentId: string;
  level: WorkloadLevel;
  count: number;
  effortHours: number;
  windowStart: string;
  windowEnd: string;
};

export type DeadlineImpact = {
  /** Maximum rolling-window count across all enrolled students. */
  maxCount: number;
  /** Maximum rolling-window effort hours across all enrolled students. */
  maxEffort: number;
  maxLevel: WorkloadLevel;
  /** Worst window (highest level, then effort, then count, then earliest). */
  worstWindowStart: string | null;
  worstWindowEnd: string | null;
  worstCount: number;
  worstEffort: number;
  /** Students reaching MEDIUM or HIGH in at least one impacted window. */
  affectedStudentCount: number;
  highStudentCount: number;
  students: StudentDeadlineImpact[];
};

/**
 * Evaluates adding a candidate deadline (dueDate/hours) for every student.
 * `deadlinesByStudent` holds each student's existing PUBLISHED deadlines;
 * `excludeId` removes the activity being edited/rescheduled.
 * Every window containing the candidate due date is checked (BR-13, BR-16).
 */
export function evaluateDeadlineImpact(input: {
  deadlinesByStudent: Map<string, readonly DeadlineLike[]>;
  candidate: { dueDate: string; hours: number; excludeId?: string | null };
  rules: Pick<
    WorkloadRules,
    | "windowDays"
    | "mediumDeadlineCount"
    | "highDeadlineCount"
    | "mediumEffortHours"
    | "highEffortHours"
  >;
}): DeadlineImpact {
  const { deadlinesByStudent, candidate, rules } = input;
  const windowDays = rules.windowDays;
  const ends = windowEndsContaining(candidate.dueDate, windowDays);
  const firstStart = windowStartFor(ends[0]!, windowDays);
  const lastEnd = ends[ends.length - 1]!;

  let maxCount = 0;
  let maxEffort = 0;
  let worstLevel: WorkloadLevel = "OK";
  let worstWindowEnd: string | null = null;
  let worstWindowStart: string | null = null;
  let worstCount = 0;
  let worstEffort = 0;
  let affectedStudentCount = 0;
  let highStudentCount = 0;
  const students: StudentDeadlineImpact[] = [];

  for (const [studentId, all] of deadlinesByStudent) {
    const items = all.filter(
      (d) =>
        d.id !== candidate.excludeId &&
        d.dueDate >= firstStart &&
        d.dueDate <= lastEnd,
    );

    let studentBest: StudentDeadlineImpact | null = null;
    for (const end of ends) {
      const start = windowStartFor(end, windowDays);
      let count = 1; // the candidate itself
      let effort = candidate.hours;
      for (const d of items) {
        if (d.dueDate >= start && d.dueDate <= end) {
          count += 1;
          effort += d.hours;
        }
      }
      effort = roundHours(effort);
      if (count > maxCount) maxCount = count;
      if (effort > maxEffort) maxEffort = effort;

      const level = levelFor(count, effort, rules);
      const candidateImpact: StudentDeadlineImpact = {
        studentId,
        level,
        count,
        effortHours: effort,
        windowStart: start,
        windowEnd: end,
      };

      const betterForStudent =
        !studentBest ||
        LEVEL_RANK[level] > LEVEL_RANK[studentBest.level] ||
        (level === studentBest.level &&
          (effort > studentBest.effortHours ||
            (effort === studentBest.effortHours &&
              (count > studentBest.count ||
                (count === studentBest.count && end < studentBest.windowEnd)))));
      if (betterForStudent) studentBest = candidateImpact;

      const betterForWorst =
        worstWindowEnd === null ||
        LEVEL_RANK[level] > LEVEL_RANK[worstLevel] ||
        (level === worstLevel &&
          (effort > worstEffort ||
            (effort === worstEffort &&
              (count > worstCount ||
                (count === worstCount && end < worstWindowEnd)))));
      if (betterForWorst) {
        worstLevel = level;
        worstWindowEnd = end;
        worstWindowStart = start;
        worstCount = count;
        worstEffort = effort;
      }
    }

    if (studentBest && LEVEL_RANK[studentBest.level] >= LEVEL_RANK.MEDIUM) {
      affectedStudentCount += 1;
      students.push(studentBest);
      if (studentBest.level === "HIGH") highStudentCount += 1;
    }
  }

  return {
    maxCount,
    maxEffort,
    maxLevel: worstLevel,
    worstWindowStart,
    worstWindowEnd,
    worstCount,
    worstEffort,
    affectedStudentCount,
    highStudentCount,
    students: students.sort(
      (a, b) =>
        LEVEL_RANK[b.level] - LEVEL_RANK[a.level] ||
        b.effortHours - a.effortHours ||
        a.windowEnd.localeCompare(b.windowEnd),
    ),
  };
}

export type WorkloadWeek = {
  weekStart: string; // Monday
  weekEnd: string; // Sunday
  deadlines: DeadlineLike[];
  deadlineCount: number;
  effortHours: number;
  contactHours: number;
  level: WorkloadLevel;
};

/** Mon-Sun weeks (Asia/Colombo) overlapping the term date range. */
export function buildTermWeeks(
  termStart: string,
  termEnd: string,
): { weekStart: string; weekEnd: string; days: string[] }[] {
  if (termEnd < termStart) return [];
  const firstMonday = addDays(termStart, -((isoDay(termStart) + 6) % 7));
  const weeks: { weekStart: string; weekEnd: string; days: string[] }[] = [];
  for (let monday = firstMonday; monday <= termEnd; monday = addDays(monday, 7)) {
    const weekEnd = addDays(monday, 6);
    weeks.push({ weekStart: monday, weekEnd, days: eachDateInclusive(monday, weekEnd) });
  }
  return weeks;
}

function isoDay(dateStr: string): number {
  const dow = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
  return dow === 0 ? 7 : dow;
}

/**
 * Student week-by-week workload (FR-F5, BR-15): deadlines due in the week,
 * effort, contact hours and the highest rolling-window level ending in the week.
 */
export function buildStudentWorkloadWeeks(input: {
  termStart: string;
  termEnd: string;
  deadlines: readonly DeadlineLike[];
  /** Contact minutes of PUBLISHED sessions keyed by Colombo date. */
  contactMinutesByDate: Map<string, number>;
  rules: WorkloadRules;
}): WorkloadWeek[] {
  const { rules } = input;
  return buildTermWeeks(input.termStart, input.termEnd).map((w) => {
    const deadlines = input.deadlines
      .filter((d) => d.dueDate >= w.weekStart && d.dueDate <= w.weekEnd)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id));
    const effortHours = roundHours(deadlines.reduce((sum, d) => sum + d.hours, 0));
    let contactMinutes = 0;
    for (const day of w.days) contactMinutes += input.contactMinutesByDate.get(day) ?? 0;

    let level: WorkloadLevel = "OK";
    for (const day of w.days) {
      const stats = statsForWindow(input.deadlines, day, rules.windowDays);
      level = maxLevel(level, levelFor(stats.count, stats.effortHours, rules));
    }

    return {
      weekStart: w.weekStart,
      weekEnd: w.weekEnd,
      deadlines,
      deadlineCount: deadlines.length,
      effortHours,
      contactHours: roundHours(contactMinutes / 60),
      level,
    };
  });
}

/**
 * Current workload level: highest level over rolling windows ending today
 * (used on the student dashboard).
 */
export function currentWorkloadLevel(
  deadlines: readonly DeadlineLike[],
  today: string,
  rules: WorkloadRules,
): { level: WorkloadLevel; count: number; effortHours: number; windowStart: string } {
  const stats = statsForWindow(deadlines, today, rules.windowDays);
  return {
    level: levelFor(stats.count, stats.effortHours, rules),
    count: stats.count,
    effortHours: stats.effortHours,
    windowStart: windowStartFor(today, rules.windowDays),
  };
}
