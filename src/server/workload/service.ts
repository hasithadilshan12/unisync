/**
 * Workload views (FR-F2, FR-F5, FR-F6): student week-by-week workload and
 * role-scoped aggregate overview heat table. No student names are ever
 * returned by the overview.
 */
import "server-only";
import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import {
  activities,
  courseOfferings,
  courses,
  enrollments,
  programmes,
  terms,
  users,
  type ActivityType,
} from "@/db/schema";
import { ACTIVITY_TYPE_LABELS } from "@/lib/constants";
import {
  addDays,
  colomboDateString,
  formatColomboDateTime,
  startOfColomboDay,
} from "@/lib/time";
import type { SessionUser } from "@/server/auth/session";
import {
  getCoordinatedProgrammeIds,
  getLecturerOfferingIds,
} from "@/server/academic/scope";
import { ApiError } from "@/server/http";
import {
  buildStudentWorkloadWeeks,
  buildTermWeeks,
  currentWorkloadLevel,
  evaluateDeadlineImpact,
  levelFor,
  roundHours,
  statsForWindow,
  type DeadlineLike,
  type WorkloadLevel,
  type WorkloadRules,
} from "@/server/scheduling/workload";
import { getWorkloadRules } from "@/server/scheduling/service";

async function resolveTerm(termId?: string | null): Promise<
  | { id: string; name: string; startDate: string; endDate: string; isActive: boolean }
  | null
> {
  const cols = {
    id: terms.id,
    name: terms.name,
    startDate: terms.startDate,
    endDate: terms.endDate,
    isActive: terms.isActive,
  };
  if (termId) {
    const [row] = await db.select(cols).from(terms).where(eq(terms.id, termId)).limit(1);
    if (!row) throw new ApiError(404, "NOT_FOUND", "Term not found.");
    return row;
  }
  const [row] = await db.select(cols).from(terms).where(eq(terms.isActive, true)).limit(1);
  return row ?? null;
}

function rulesSummary(rules: WorkloadRules, termName?: string) {
  return {
    windowDays: rules.windowDays,
    mediumDeadlineCount: rules.mediumDeadlineCount,
    highDeadlineCount: rules.highDeadlineCount,
    mediumEffortHours: rules.mediumEffortHours,
    highEffortHours: rules.highEffortHours,
    defaultHoursAssignment: rules.defaultHoursAssignment,
    defaultHoursOtherDeadline: rules.defaultHoursOtherDeadline,
    suggestRangeDays: rules.suggestRangeDays,
    dayStartTime: rules.dayStartTime,
    dayEndTime: rules.dayEndTime,
    allowedWeekdays: rules.allowedWeekdays,
    ...(termName ? { termName } : {}),
  };
}

export type DeadlineDetail = {
  id: string;
  offeringId: string;
  courseCode: string;
  courseTitle: string;
  title: string;
  type: ActivityType;
  typeLabel: string;
  dueAt: Date;
  dueDate: string;
  dueTime: string;
  estimatedHours: number;
};

/** Adds minutes per Colombo calendar day for half-open session intervals. */
export function addContactMinutes(
  map: Map<string, number>,
  startAt: Date,
  endAt: Date,
): void {
  let cursor = startAt;
  let guard = 0;
  while (cursor.getTime() < endAt.getTime() && guard < 10) {
    guard += 1;
    const day = colomboDateString(cursor);
    const dayEnd = startOfColomboDay(addDays(day, 1));
    const sliceEnd = endAt.getTime() < dayEnd.getTime() ? endAt : dayEnd;
    const minutes = Math.round((sliceEnd.getTime() - cursor.getTime()) / 60_000);
    if (minutes > 0) map.set(day, (map.get(day) ?? 0) + minutes);
    cursor = sliceEnd;
  }
}

// ---------------------------------------------------------------------------
// Student: My Workload
// ---------------------------------------------------------------------------

export async function getMyWorkload(actor: SessionUser, termId?: string | null) {
  if (actor.role !== "STUDENT") {
    throw new ApiError(
      403,
      "FORBIDDEN",
      "My Workload is only available to student accounts. Staff can use the workload overview.",
    );
  }
  const term = await resolveTerm(termId);
  if (!term) {
    return { term: null, rules: null, weeks: [], deadlines: [], current: null, today: colomboDateString() };
  }
  const rules = await getWorkloadRules(term.id);

  const offeringRows = await db
    .select({
      offeringId: courseOfferings.id,
      courseCode: courses.code,
      courseTitle: courses.title,
      section: courseOfferings.section,
    })
    .from(enrollments)
    .innerJoin(courseOfferings, eq(courseOfferings.id, enrollments.offeringId))
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .where(and(eq(enrollments.studentId, actor.id), eq(courseOfferings.termId, term.id)));
  const offeringIds = offeringRows.map((o) => o.offeringId);
  const offeringMap = new Map(offeringRows.map((o) => [o.offeringId, o]));

  const deadlines: DeadlineDetail[] = [];
  const contactMinutesByDate = new Map<string, number>();

  if (offeringIds.length > 0) {
    const rows = await db
      .select({
        id: activities.id,
        offeringId: activities.offeringId,
        type: activities.type,
        title: activities.title,
        startAt: activities.startAt,
        endAt: activities.endAt,
        dueAt: activities.dueAt,
        estimatedHours: activities.estimatedHours,
      })
      .from(activities)
      .where(
        and(
          inArray(activities.offeringId, offeringIds),
          eq(activities.status, "PUBLISHED"),
        ),
      );

    for (const row of rows) {
      const offering = offeringMap.get(row.offeringId);
      if (!offering) continue;
      if (row.dueAt && row.estimatedHours !== null) {
        const dueAt = row.dueAt;
        deadlines.push({
          id: row.id,
          offeringId: row.offeringId,
          courseCode: offering.courseCode,
          courseTitle: offering.courseTitle,
          title: row.title,
          type: row.type,
          typeLabel: ACTIVITY_TYPE_LABELS[row.type] ?? row.type,
          dueAt,
          dueDate: colomboDateString(dueAt),
          dueTime: dueAt.toISOString(),
          estimatedHours: row.estimatedHours,
        });
      }
      if (row.startAt && row.endAt) {
        addContactMinutes(contactMinutesByDate, row.startAt, row.endAt);
      }
    }
  }

  deadlines.sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime());

  const deadlineLikes: DeadlineLike[] = deadlines.map((d) => ({
    id: d.id,
    dueDate: d.dueDate,
    hours: d.estimatedHours,
  }));
  const detailById = new Map(deadlines.map((d) => [d.id, d]));

  const weeks = buildStudentWorkloadWeeks({
    termStart: term.startDate,
    termEnd: term.endDate,
    deadlines: deadlineLikes,
    contactMinutesByDate,
    rules,
  }).map((w) => ({
    weekStart: w.weekStart,
    weekEnd: w.weekEnd,
    deadlineCount: w.deadlineCount,
    effortHours: w.effortHours,
    contactHours: w.contactHours,
    level: w.level,
    deadlines: w.deadlines.map((d) => detailById.get(d.id)).filter(Boolean),
  }));

  const today = colomboDateString();
  const current = currentWorkloadLevel(deadlineLikes, today, rules);

  // Next deadline with days remaining (Colombo dates).
  const upcoming = deadlines.filter((d) => d.dueAt.getTime() >= Date.now());

  return {
    term,
    rules: rulesSummary(rules),
    today,
    weeks,
    deadlines: deadlines.map((d) => ({
      ...d,
      dueAt: d.dueAt.toISOString(),
      dueLabel: formatColomboDateTime(d.dueAt),
    })),
    current: {
      level: current.level,
      count: current.count,
      effortHours: current.effortHours,
      windowStart: current.windowStart,
      windowEnd: today,
    },
    upcomingCount: upcoming.length,
    enrolledOfferings: offeringRows,
  };
}

// ---------------------------------------------------------------------------
// Aggregate overview (ADMIN / COORDINATOR / LECTURER)
// ---------------------------------------------------------------------------

type OverviewOffering = {
  id: string;
  courseCode: string;
  courseTitle: string;
  section: string;
  programmeId: string;
  programmeCode: string;
  programmeName: string;
};

export async function getWorkloadOverview(
  actor: SessionUser,
  filters: { termId?: string | null; programmeId?: string | null; offeringId?: string | null } = {},
) {
  if (actor.role === "STUDENT") {
    throw new ApiError(403, "FORBIDDEN", "The workload overview is only available to staff accounts.");
  }
  const term = await resolveTerm(filters.termId);
  if (!term) {
    return {
      term: null,
      rules: null,
      scope: actor.role === "ADMIN" ? "all" : actor.role === "COORDINATOR" ? "programmes" : "own",
      summary: { offerings: 0, students: 0, deadlines: 0, sessions: 0, hotWeeks: 0 },
      weeks: [],
      offerings: [],
      hotspots: [],
      programmes: [],
    };
  }
  const rules = await getWorkloadRules(term.id);
  const today = colomboDateString();

  // Scope: which offerings may this user see?
  const allTermOfferings = await db
    .select({
      id: courseOfferings.id,
      courseCode: courses.code,
      courseTitle: courses.title,
      section: courseOfferings.section,
      programmeId: programmes.id,
      programmeCode: programmes.code,
      programmeName: programmes.name,
    })
    .from(courseOfferings)
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .innerJoin(programmes, eq(programmes.id, courses.programmeId))
    .where(eq(courseOfferings.termId, term.id))
    .orderBy(asc(courses.code), asc(courseOfferings.section));

  let allowedOfferings: OverviewOffering[];
  let scope: "all" | "programmes" | "own";
  let allowedProgrammes: { id: string; code: string; name: string }[] = [];

  if (actor.role === "ADMIN") {
    scope = "all";
    allowedOfferings = allTermOfferings;
    const programmeRows = await db
      .select({ id: programmes.id, code: programmes.code, name: programmes.name })
      .from(programmes)
      .orderBy(asc(programmes.code));
    allowedProgrammes = programmeRows;
  } else {
    const ownIds = new Set(await getLecturerOfferingIds(actor.id));
    const coordinatedProgrammeIds =
      actor.role === "COORDINATOR" ? new Set(await getCoordinatedProgrammeIds(actor.id)) : new Set<string>();
    scope = coordinatedProgrammeIds.size > 0 ? "programmes" : "own";
    allowedOfferings = allTermOfferings.filter(
      (o) => ownIds.has(o.id) || coordinatedProgrammeIds.has(o.programmeId),
    );
    if (coordinatedProgrammeIds.size > 0) {
      const programmeRows = await db
        .select({ id: programmes.id, code: programmes.code, name: programmes.name })
        .from(programmes)
        .where(inArray(programmes.id, [...coordinatedProgrammeIds]))
        .orderBy(asc(programmes.code));
      allowedProgrammes = programmeRows;
    }
  }

  if (filters.programmeId) {
    allowedOfferings = allowedOfferings.filter((o) => o.programmeId === filters.programmeId);
  }
  if (filters.offeringId) {
    allowedOfferings = allowedOfferings.filter((o) => o.id === filters.offeringId);
  }

  const scopeOfferingIds = allowedOfferings.map((o) => o.id);
  const offeringMap = new Map(allowedOfferings.map((o) => [o.id, o]));
  const offeringsWithIndex = allowedOfferings.map((o, idx) => ({ ...o, idx }));

  if (scopeOfferingIds.length === 0) {
    return {
      term,
      rules: rulesSummary(rules),
      scope,
      summary: { offerings: 0, students: 0, deadlines: 0, sessions: 0, hotWeeks: 0 },
      weeks: [],
      offerings: [],
      hotspots: [],
      programmes: allowedProgrammes,
    };
  }

  // All published activities in the term (for student workload context).
  const activityRows = await db
    .select({
      id: activities.id,
      offeringId: activities.offeringId,
      type: activities.type,
      title: activities.title,
      startAt: activities.startAt,
      endAt: activities.endAt,
      dueAt: activities.dueAt,
      estimatedHours: activities.estimatedHours,
    })
    .from(activities)
    .innerJoin(courseOfferings, eq(courseOfferings.id, activities.offeringId))
    .where(
      and(
        eq(courseOfferings.termId, term.id),
        eq(activities.status, "PUBLISHED"),
        isNotNull(activities.offeringId),
      ),
    );

  // Enrolments for all offerings in the term (live).
  const enrolmentRows = await db
    .select({ offeringId: enrollments.offeringId, studentId: enrollments.studentId })
    .from(enrollments)
    .innerJoin(courseOfferings, eq(courseOfferings.id, enrollments.offeringId))
    .innerJoin(users, eq(users.id, enrollments.studentId))
    .where(and(eq(courseOfferings.termId, term.id), eq(users.isActive, true)));

  const studentsByOffering = new Map<string, Set<string>>();
  const offeringIdsByStudent = new Map<string, Set<string>>();
  for (const row of enrolmentRows) {
    const set = studentsByOffering.get(row.offeringId) ?? new Set<string>();
    set.add(row.studentId);
    studentsByOffering.set(row.offeringId, set);
    const offs = offeringIdsByStudent.get(row.studentId) ?? new Set<string>();
    offs.add(row.offeringId);
    offeringIdsByStudent.set(row.studentId, offs);
  }

  const deadlinesByStudent = new Map<string, DeadlineLike[]>();
  for (const studentId of offeringIdsByStudent.keys()) deadlinesByStudent.set(studentId, []);

  type DeadlineRow = {
    id: string;
    offeringId: string;
    title: string;
    type: ActivityType;
    dueAt: Date;
    dueDate: string;
    hours: number;
  };
  const allDeadlines: DeadlineRow[] = [];
  const deadlinesByOffering = new Map<string, DeadlineRow[]>();
  const deadlineById = new Map<string, DeadlineRow>();
  const sessionsByOfferingCount = new Map<string, number>();

  for (const row of activityRows) {
    if (row.startAt && row.endAt) {
      sessionsByOfferingCount.set(row.offeringId, (sessionsByOfferingCount.get(row.offeringId) ?? 0) + 1);
    }
    if (row.dueAt && row.estimatedHours !== null) {
      const dueDate = colomboDateString(row.dueAt);
      const deadline: DeadlineRow = {
        id: row.id,
        offeringId: row.offeringId,
        title: row.title,
        type: row.type,
        dueAt: row.dueAt,
        dueDate,
        hours: row.estimatedHours,
      };
      allDeadlines.push(deadline);
      deadlineById.set(deadline.id, deadline);
      const list = deadlinesByOffering.get(row.offeringId) ?? [];
      list.push(deadline);
      deadlinesByOffering.set(row.offeringId, list);
      const enrolled = studentsByOffering.get(row.offeringId);
      if (enrolled) {
        for (const studentId of enrolled) {
          deadlinesByStudent.get(studentId)?.push({
            id: deadline.id,
            dueDate,
            hours: deadline.hours,
          });
        }
      }
    }
  }

  // Per offering, per week aggregated student-level level (no names).
  const termWeeks = buildTermWeeks(term.startDate, term.endDate);

  type OfferingWeekCell = {
    offeringId: string;
    courseCode: string;
    courseTitle: string;
    section: string;
    programmeCode: string;
    deadlineCount: number;
    effortHours: number;
    maxLevel: WorkloadLevel;
    maxStudentCount: number;
    maxStudentEffort: number;
    affectedStudentCount: number;
    hot: boolean;
  };

  // Pre-compute each student's max level/count/effort for each term week.
  type StudentWeekStat = {
    level: WorkloadLevel;
    maxCount: number;
    maxEffort: number;
  };
  const studentWeekStats = new Map<string, StudentWeekStat[]>(); // studentId -> per week index
  for (const [studentId, deadlines] of deadlinesByStudent) {
    const perWeek: StudentWeekStat[] = termWeeks.map((w) => {
      let level: WorkloadLevel = "OK";
      let maxCount = 0;
      let maxEffort = 0;
      for (const day of w.days) {
        const stats = statsForWindow(deadlines, day, rules.windowDays);
        const lvl = levelFor(stats.count, stats.effortHours, rules);
        if (lvl === "HIGH" || (lvl === "MEDIUM" && level === "OK")) level = lvl;
        if (stats.count > maxCount) maxCount = stats.count;
        if (stats.effortHours > maxEffort) maxEffort = stats.effortHours;
      }
      return { level, maxCount, maxEffort };
    });
    studentWeekStats.set(studentId, perWeek);
  }

  // Offering aggregates (indexed by offering idx).
  type OfferingAggregate = {
    id: string;
    courseCode: string;
    courseTitle: string;
    section: string;
    programmeId: string;
    programmeCode: string;
    programmeName: string;
    enrolledCount: number;
    sessionsCount: number;
    deadlineCount: number;
    effortHours: number;
    hotWeeks: number;
    peakLevel: WorkloadLevel;
  };
  const aggregates: OfferingAggregate[] = offeringsWithIndex.map((o) => ({
    id: o.id,
    courseCode: o.courseCode,
    courseTitle: o.courseTitle,
    section: o.section,
    programmeId: o.programmeId,
    programmeCode: o.programmeCode,
    programmeName: o.programmeName,
    enrolledCount: studentsByOffering.get(o.id)?.size ?? 0,
    sessionsCount: sessionsByOfferingCount.get(o.id) ?? 0,
    deadlineCount: deadlinesByOffering.get(o.id)?.length ?? 0,
    effortHours: roundHours(
      (deadlinesByOffering.get(o.id) ?? []).reduce((sum, d) => sum + d.hours, 0),
    ),
    hotWeeks: 0,
    peakLevel: "OK" as WorkloadLevel,
  }));
  const aggregateById = new Map(aggregates.map((a) => [a.id, a]));

  const weeks = termWeeks.map((w, weekIdx) => {
    const cells: OfferingWeekCell[] = [];
    for (const o of offeringsWithIndex) {
      const enrolled = studentsByOffering.get(o.id);
      if (!enrolled || enrolled.size === 0) continue;
      const offDeadlines = (deadlinesByOffering.get(o.id) ?? []).filter(
        (d) => d.dueDate >= w.weekStart && d.dueDate <= w.weekEnd,
      );
      let maxLevel: WorkloadLevel = "OK";
      let maxStudentCount = 0;
      let maxStudentEffort = 0;
      let affectedStudentCount = 0;
      for (const studentId of enrolled) {
        const stat = studentWeekStats.get(studentId)?.[weekIdx];
        if (!stat) continue;
        if (stat.level === "HIGH" || (stat.level === "MEDIUM" && maxLevel === "OK")) {
          maxLevel = stat.level;
        }
        if (stat.maxCount > maxStudentCount) maxStudentCount = stat.maxCount;
        if (stat.maxEffort > maxStudentEffort) maxStudentEffort = stat.maxEffort;
        if (stat.level !== "OK") affectedStudentCount += 1;
      }
      const hot = affectedStudentCount > 0;
      const agg = aggregateById.get(o.id);
      if (agg) {
        if (hot) agg.hotWeeks += 1;
        if (
          maxLevel === "HIGH" ||
          (maxLevel === "MEDIUM" && agg.peakLevel === "OK")
        ) {
          agg.peakLevel = maxLevel;
        }
      }
      cells.push({
        offeringId: o.id,
        courseCode: o.courseCode,
        courseTitle: o.courseTitle,
        section: o.section,
        programmeCode: o.programmeCode,
        deadlineCount: offDeadlines.length,
        effortHours: roundHours(offDeadlines.reduce((sum, d) => sum + d.hours, 0)),
        maxLevel,
        maxStudentCount,
        maxStudentEffort: roundHours(maxStudentEffort),
        affectedStudentCount,
        hot,
      });
    }

    const weekDeadlines = allDeadlines.filter(
      (d) => d.dueDate >= w.weekStart && d.dueDate <= w.weekEnd && offeringMap.has(d.offeringId),
    );
    const maxLevel: WorkloadLevel = cells.some((c) => c.maxLevel === "HIGH")
      ? "HIGH"
      : cells.some((c) => c.maxLevel === "MEDIUM")
        ? "MEDIUM"
        : "OK";
    return {
      weekStart: w.weekStart,
      weekEnd: w.weekEnd,
      isCurrent: today >= w.weekStart && today <= w.weekEnd,
      isPast: w.weekEnd < today,
      deadlineCount: weekDeadlines.length,
      effortHours: roundHours(weekDeadlines.reduce((sum, d) => sum + d.hours, 0)),
      maxLevel,
      cellCount: cells.filter((c) => c.hot).length,
      cells,
    };
  });

  // Hotspots: upcoming published deadlines (in scope) and how many enrolled
  // students they affect at their due window.
  const now = new Date();
  const upcomingDeadlines = allDeadlines
    .filter((d) => offeringMap.has(d.offeringId) && d.dueAt.getTime() >= now.getTime())
    .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime())
    .slice(0, 80);

  const hotspots = upcomingDeadlines
    .map((deadline) => {
      const offering = offeringMap.get(deadline.offeringId)!;
      const enrolled = studentsByOffering.get(deadline.offeringId) ?? new Set<string>();
      const scopedMap = new Map<string, DeadlineLike[]>();
      for (const studentId of enrolled) {
        scopedMap.set(studentId, deadlinesByStudent.get(studentId) ?? []);
      }
      const impact = evaluateDeadlineImpact({
        deadlinesByStudent: scopedMap,
        candidate: { dueDate: deadline.dueDate, hours: deadline.hours },
        rules,
      });
      return {
        activityId: deadline.id,
        title: deadline.title,
        courseCode: offering.courseCode,
        courseTitle: offering.courseTitle,
        section: offering.section,
        offeringId: offering.id,
        type: deadline.type,
        typeLabel: ACTIVITY_TYPE_LABELS[deadline.type] ?? deadline.type,
        dueAt: deadline.dueAt.toISOString(),
        dueDate: deadline.dueDate,
        estimatedHours: deadline.hours,
        enrolledCount: enrolled.size,
        affectedStudentCount: impact.affectedStudentCount,
        highStudentCount: impact.highStudentCount,
        maxLevel: impact.maxLevel,
        worstCount: impact.worstCount,
        worstEffort: impact.worstEffort,
        worstWindowStart: impact.worstWindowStart,
        worstWindowEnd: impact.worstWindowEnd,
      };
    })
    .filter((h) => h.maxLevel !== "OK")
    .sort(
      (a, b) =>
        (b.maxLevel === "HIGH" ? 1 : 0) - (a.maxLevel === "HIGH" ? 1 : 0) ||
        b.affectedStudentCount - a.affectedStudentCount ||
        a.dueAt.localeCompare(b.dueAt),
    )
    .slice(0, 12);

  // Distinct students across scoped offerings.
  const distinctStudents = new Set<string>();
  for (const id of scopeOfferingIds) {
    for (const s of studentsByOffering.get(id) ?? []) distinctStudents.add(s);
  }

  const currentWeekIndex = termWeeks.findIndex((w) => today >= w.weekStart && today <= w.weekEnd);

  return {
    term,
    rules: rulesSummary(rules),
    scope,
    today,
    currentWeek: currentWeekIndex >= 0 ? termWeeks[currentWeekIndex]!.weekStart : null,
    summary: {
      offerings: allowedOfferings.length,
      students: distinctStudents.size,
      deadlines: allDeadlines.filter((d) => offeringMap.has(d.offeringId)).length,
      sessions: scopeOfferingIds.reduce((sum, id) => sum + (sessionsByOfferingCount.get(id) ?? 0), 0),
      hotWeeks: weeks.filter((w) => w.maxLevel !== "OK").length,
    },
    weeks,
    offerings: aggregates,
    hotspots,
    programmes: allowedProgrammes,
  };
}
