/**
 * Database-backed scheduling engine: conflicts, workload impact, slot and
 * deadline suggestions. All functions accept an optional transaction client
 * so publish/reschedule can run checks inside the same transaction.
 */
import { and, eq, gt, inArray, isNotNull, lt, ne } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  activities,
  courseOfferings,
  courses,
  enrollments,
  offeringLecturers,
  users,
  workloadSettings,
} from "@/db/schema";
import { colomboDateString } from "@/lib/time";
import type { SessionUser } from "@/server/auth/session";
import {
  getOfferingAccess,
} from "@/server/academic/scope";
import { ApiError } from "@/server/http";
import type { DbClient } from "@/server/tx";
import {
  findSessionConflicts,
  intersectStudents,
  type ConflictDetail,
} from "./conflict";
import {
  evaluateDeadlineImpact,
  type DeadlineImpact,
  type DeadlineLike,
  type WorkloadRules,
} from "./workload";
import {
  SUGGESTION_LIMIT,
  evaluateDeadlineCandidate,
  generateDeadlineCandidates,
  generateSlotCandidates,
  rankDeadlineCandidates,
  rankSlotCandidates,
  type DeadlineSuggestion,
  type SlotCandidateEvaluation,
  type SlotSuggestion,
} from "./suggestions";

export const DEFAULT_WORKLOAD_RULES: WorkloadRules = {
  windowDays: 7,
  mediumDeadlineCount: 3,
  highDeadlineCount: 4,
  mediumEffortHours: 20,
  highEffortHours: 30,
  defaultHoursAssignment: 4,
  defaultHoursOtherDeadline: 2,
  suggestRangeDays: 14,
  dayStartTime: "08:00",
  dayEndTime: "18:00",
  allowedWeekdays: [1, 2, 3, 4, 5, 6],
};

type SettingsRow = typeof workloadSettings.$inferSelect;

export function toWorkloadRules(row: SettingsRow | undefined | null): WorkloadRules {
  if (!row) return { ...DEFAULT_WORKLOAD_RULES };
  return {
    windowDays: row.windowDays,
    mediumDeadlineCount: row.mediumDeadlineCount,
    highDeadlineCount: row.highDeadlineCount,
    mediumEffortHours: row.mediumEffortHours,
    highEffortHours: row.highEffortHours,
    defaultHoursAssignment: row.defaultHoursAssignment,
    defaultHoursOtherDeadline: row.defaultHoursOtherDeadline,
    suggestRangeDays: row.suggestRangeDays,
    dayStartTime: row.dayStartTime.slice(0, 5),
    dayEndTime: row.dayEndTime.slice(0, 5),
    allowedWeekdays: [...(row.allowedWeekdays ?? [1, 2, 3, 4, 5, 6])].sort(
      (a, b) => a - b,
    ),
  };
}

/** Loads (and lazily creates) the workload settings for a term. */
export async function getWorkloadRules(
  termId: string,
  client: DbClient = db,
): Promise<WorkloadRules> {
  let [row] = await client
    .select()
    .from(workloadSettings)
    .where(eq(workloadSettings.termId, termId))
    .limit(1);
  if (!row) {
    await client.insert(workloadSettings).values({ termId }).onConflictDoNothing();
    [row] = await client
      .select()
      .from(workloadSettings)
      .where(eq(workloadSettings.termId, termId))
      .limit(1);
  }
  return toWorkloadRules(row);
}

export async function getStudentsByOffering(
  offeringIds: readonly string[],
  client: DbClient = db,
): Promise<Map<string, Set<string>>> {
  const map = new Map<string, Set<string>>();
  for (const id of offeringIds) map.set(id, new Set());
  if (offeringIds.length === 0) return map;
  const rows = await client
    .select({ offeringId: enrollments.offeringId, studentId: enrollments.studentId })
    .from(enrollments)
    .where(inArray(enrollments.offeringId, [...offeringIds]));
  for (const row of rows) map.get(row.offeringId)?.add(row.studentId);
  return map;
}

export async function getStudentInfo(
  studentIds: readonly string[],
  client: DbClient = db,
): Promise<Map<string, { fullName: string; registrationNo: string | null }>> {
  const map = new Map<string, { fullName: string; registrationNo: string | null }>();
  if (studentIds.length === 0) return map;
  const rows = await client
    .select({
      id: users.id,
      fullName: users.fullName,
      registrationNo: users.registrationNo,
    })
    .from(users)
    .where(inArray(users.id, [...studentIds]));
  for (const row of rows) map.set(row.id, row);
  return map;
}

export type PublishedSessionRow = {
  id: string;
  offeringId: string;
  lecturerId: string | null;
  title: string;
  type: string;
  location: string | null;
  courseCode: string;
  courseTitle: string;
  startAt: Date;
  endAt: Date;
};

/** PUBLISHED sessions in a term overlapping [from, to), optionally excluding one. */
export async function fetchPublishedSessions(
  termId: string,
  range: { from: Date; to: Date } | null,
  options: { excludeActivityId?: string | null; client?: DbClient } = {},
): Promise<PublishedSessionRow[]> {
  const client = options.client ?? db;
  const conditions = [
    eq(courseOfferings.termId, termId),
    eq(activities.status, "PUBLISHED"),
    eq(activities.schedulingKind, "SESSION"),
    isNotNull(activities.startAt),
    isNotNull(activities.endAt),
  ];
  if (range) {
    conditions.push(lt(activities.startAt, range.to), gt(activities.endAt, range.from));
  }
  if (options.excludeActivityId) {
    conditions.push(ne(activities.id, options.excludeActivityId));
  }

  const rows = await client
    .select({
      id: activities.id,
      offeringId: activities.offeringId,
      lecturerId: activities.lecturerId,
      title: activities.title,
      type: activities.type,
      location: activities.location,
      courseCode: courses.code,
      courseTitle: courses.title,
      startAt: activities.startAt,
      endAt: activities.endAt,
    })
    .from(activities)
    .innerJoin(courseOfferings, eq(courseOfferings.id, activities.offeringId))
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .where(and(...conditions));

  return rows
    .filter((r): r is typeof r & { startAt: Date; endAt: Date } =>
      r.startAt !== null && r.endAt !== null,
    )
    .map((r) => ({ ...r, startAt: r.startAt, endAt: r.endAt }));
}

/**
 * Conflict check for a proposed session (FR-E1..E3). Returns overlapping
 * published sessions that share enrolled students and/or the conducting lecturer.
 */
export async function checkSessionConflicts(
  input: {
    offeringId: string;
    termId: string;
    lecturerId: string | null;
    startAt: Date;
    endAt: Date;
    excludeActivityId?: string | null;
  },
  client: DbClient = db,
): Promise<ConflictDetail[]> {
  const published = await fetchPublishedSessions(
    input.termId,
    { from: input.startAt, to: input.endAt },
    { excludeActivityId: input.excludeActivityId ?? null, client },
  );
  if (published.length === 0) return [];

  const offeringIds = [
    ...new Set([input.offeringId, ...published.map((p) => p.offeringId)]),
  ];
  const studentsByOffering = await getStudentsByOffering(offeringIds, client);
  const ownStudents = [...(studentsByOffering.get(input.offeringId) ?? new Set<string>())];
  const studentInfo = await getStudentInfo(ownStudents, client);

  return findSessionConflicts({
    proposed: {
      offeringId: input.offeringId,
      lecturerId: input.lecturerId,
      startAt: input.startAt,
      endAt: input.endAt,
    },
    published,
    studentsByOffering,
    studentInfo,
  });
}

/**
 * All PUBLISHED deadlines in the term for each enrolled student of an offering.
 * Students with no deadlines are present with an empty list.
 */
export async function getDeadlinesByStudent(
  input: { offeringId: string; termId: string },
  client: DbClient = db,
): Promise<{ deadlinesByStudent: Map<string, DeadlineLike[]>; enrolledCount: number }> {
  const e1 = alias(enrollments, "e1");
  const e2 = alias(enrollments, "e2");

  const [enrolled, rows] = await Promise.all([
    client
      .select({ studentId: e1.studentId })
      .from(e1)
      .where(eq(e1.offeringId, input.offeringId)),
    client
      .select({
        studentId: e1.studentId,
        id: activities.id,
        dueAt: activities.dueAt,
        hours: activities.estimatedHours,
      })
      .from(e1)
      .innerJoin(e2, eq(e2.studentId, e1.studentId))
      .innerJoin(courseOfferings, eq(courseOfferings.id, e2.offeringId))
      .innerJoin(
        activities,
        and(
          eq(activities.offeringId, e2.offeringId),
          eq(activities.status, "PUBLISHED"),
          eq(activities.schedulingKind, "DEADLINE"),
        ),
      )
      .where(
        and(
          eq(e1.offeringId, input.offeringId),
          eq(courseOfferings.termId, input.termId),
          isNotNull(activities.dueAt),
        ),
      ),
  ]);

  const deadlinesByStudent = new Map<string, DeadlineLike[]>();
  for (const row of enrolled) deadlinesByStudent.set(row.studentId, []);
  for (const row of rows) {
    if (!row.dueAt) continue;
    const list = deadlinesByStudent.get(row.studentId);
    if (!list) continue;
    list.push({
      id: row.id,
      dueDate: colomboDateString(row.dueAt),
      hours: row.hours ?? 0,
    });
  }
  return { deadlinesByStudent, enrolledCount: enrolled.length };
}

export type WorkloadWarning = {
  dueAt: string;
  estimatedHours: number;
  enrolledCount: number;
  affectedStudentCount: number;
  highStudentCount: number;
  maxCount: number;
  maxEffort: number;
  maxLevel: string;
  worstWindowStart: string | null;
  worstWindowEnd: string | null;
  worstCount: number;
  worstEffort: number;
};

export type WorkloadImpactResult = {
  impact: DeadlineImpact;
  enrolledCount: number;
  warning: WorkloadWarning | null;
};

function toWorkloadWarning(
  impact: DeadlineImpact,
  enrolledCount: number,
  dueAt: Date,
  hours: number,
): WorkloadWarning | null {
  if (impact.affectedStudentCount === 0) return null;
  return {
    dueAt: dueAt.toISOString(),
    estimatedHours: hours,
    enrolledCount,
    affectedStudentCount: impact.affectedStudentCount,
    highStudentCount: impact.highStudentCount,
    maxCount: impact.maxCount,
    maxEffort: impact.maxEffort,
    maxLevel: impact.maxLevel,
    worstWindowStart: impact.worstWindowStart,
    worstWindowEnd: impact.worstWindowEnd,
    worstCount: impact.worstCount,
    worstEffort: impact.worstEffort,
  };
}

/**
 * Workload impact of adding (or moving) a deadline at dueAt/hours for every
 * student enrolled in the offering. Excludes `excludeActivityId` from the
 * existing deadlines so reschedules replace the old position.
 */
export async function checkWorkloadImpact(
  input: {
    offeringId: string;
    termId: string;
    dueAt: Date;
    hours: number;
    excludeActivityId?: string | null;
  },
  client: DbClient = db,
): Promise<WorkloadImpactResult> {
  const rules = await getWorkloadRules(input.termId, client);
  const { deadlinesByStudent, enrolledCount } = await getDeadlinesByStudent(
    { offeringId: input.offeringId, termId: input.termId },
    client,
  );
  const impact = evaluateDeadlineImpact({
    deadlinesByStudent,
    candidate: {
      dueDate: colomboDateString(input.dueAt),
      hours: input.hours,
      excludeId: input.excludeActivityId ?? null,
    },
    rules,
  });
  return {
    impact,
    enrolledCount,
    warning: toWorkloadWarning(impact, enrolledCount, input.dueAt, input.hours),
  };
}

// ---------------------------------------------------------------------------
// Suggestions
// ---------------------------------------------------------------------------

function assertCanUseSchedulingTools(
  user: SessionUser,
  access: { isLecturer: boolean; isCoordinator: boolean; offering: { termIsActive: boolean } },
): void {
  if (user.role === "ADMIN") return;
  if (access.isLecturer) return;
  if (user.role === "COORDINATOR" && access.isCoordinator && access.offering.termIsActive) {
    return;
  }
  throw new ApiError(403, "FORBIDDEN", "You do not have permission to use scheduling tools for this offering.");
}

async function resolveSuggestionLecturer(
  inputLecturerId: string | null | undefined,
  user: SessionUser,
  offeringId: string,
  client: DbClient,
): Promise<string | null> {
  const assigned = await client
    .select({
      lecturerId: offeringLecturers.lecturerId,
      role: users.role,
      isActive: users.isActive,
    })
    .from(offeringLecturers)
    .innerJoin(users, eq(users.id, offeringLecturers.lecturerId))
    .where(eq(offeringLecturers.offeringId, offeringId));
  const validIds = assigned
    .filter((l) => l.isActive && (l.role === "LECTURER" || l.role === "COORDINATOR"))
    .map((l) => l.lecturerId);

  if (inputLecturerId === null) return null;
  if (typeof inputLecturerId === "string") {
    if (!validIds.includes(inputLecturerId)) {
      throw new ApiError(422, "INVALID_LECTURER", "The conducting lecturer must be assigned to this offering.");
    }
    return inputLecturerId;
  }
  if (validIds.includes(user.id)) return user.id;
  return validIds[0] ?? null;
}

export async function suggestSessionSlots(
  user: SessionUser,
  input: {
    offeringId: string;
    type: string;
    durationMinutes?: number;
    preferredStart?: Date;
    rangeDays?: number;
    lecturerId?: string | null;
  },
  client: DbClient = db,
): Promise<{
  preferredStart: string;
  rangeDays: number;
  durationMinutes: number;
  suggestions: SlotSuggestion[];
}> {
  const access = await getOfferingAccess(user, input.offeringId, client);
  assertCanUseSchedulingTools(user, access);
  const offering = access.offering;

  const rules = await getWorkloadRules(offering.termId, client);
  const durationMinutes = input.durationMinutes ?? 60;
  if (!Number.isInteger(durationMinutes) || durationMinutes < 15 || durationMinutes > 1440) {
    throw new ApiError(422, "INVALID_DURATION", "Duration must be between 15 and 1440 minutes.");
  }
  const rangeDays = input.rangeDays ?? rules.suggestRangeDays;
  if (!Number.isInteger(rangeDays) || rangeDays < 1 || rangeDays > 30) {
    throw new ApiError(422, "INVALID_RANGE", "Search range must be between 1 and 30 days.");
  }
  const now = new Date();
  const preferredStart = input.preferredStart ?? now;
  const lecturerId = await resolveSuggestionLecturer(
    input.lecturerId,
    user,
    offering.id,
    client,
  );

  const candidates = generateSlotCandidates({
    preferredStart,
    now,
    rangeDays,
    termStart: offering.termStartDate,
    termEnd: offering.termEndDate,
    dayStartTime: rules.dayStartTime,
    dayEndTime: rules.dayEndTime,
    allowedWeekdays: rules.allowedWeekdays,
    durationMinutes,
  });
  if (candidates.length === 0) {
    return {
      preferredStart: preferredStart.toISOString(),
      rangeDays,
      durationMinutes,
      suggestions: [],
    };
  }

  const first = candidates[0]!;
  const last = candidates[candidates.length - 1]!;
  const published = await fetchPublishedSessions(
    offering.termId,
    { from: first.startAt, to: last.endAt },
    { client },
  );

  const offeringIds = [
    ...new Set([offering.id, ...published.map((p) => p.offeringId)]),
  ];
  const studentsByOffering = await getStudentsByOffering(offeringIds, client);
  const ownStudents = studentsByOffering.get(offering.id) ?? new Set<string>();

  const prepared = published.map((session) => {
    const shared = intersectStudents(
      ownStudents,
      studentsByOffering.get(session.offeringId) ?? new Set<string>(),
    );
    const sameLecturer = lecturerId !== null && session.lecturerId === lecturerId;
    return {
      session,
      shared,
      conflicts: shared.length > 0 || sameLecturer,
    };
  });

  const evaluations: SlotCandidateEvaluation[] = candidates.map((candidate) => {
    const startMs = candidate.startAt.getTime();
    const endMs = candidate.endAt.getTime();
    const conflictingIds = new Set<string>();
    const affected = new Set<string>();
    for (const item of prepared) {
      if (!item.conflicts) continue;
      if (
        item.session.startAt.getTime() < endMs &&
        item.session.endAt.getTime() > startMs
      ) {
        conflictingIds.add(item.session.id);
        for (const id of item.shared) affected.add(id);
      }
    }
    return {
      startAt: candidate.startAt,
      endAt: candidate.endAt,
      conflictCount: conflictingIds.size,
      affectedStudentCount: affected.size,
    };
  });

  return {
    preferredStart: preferredStart.toISOString(),
    rangeDays,
    durationMinutes,
    suggestions: rankSlotCandidates(evaluations, preferredStart, SUGGESTION_LIMIT),
  };
}

export async function suggestDeadlineDates(
  user: SessionUser,
  input: {
    offeringId: string;
    estimatedHours?: number;
    preferredDueAt?: Date;
    rangeDays?: number;
    excludeActivityId?: string | null;
  },
  client: DbClient = db,
): Promise<{
  preferredDueAt: string;
  rangeDays: number;
  estimatedHours: number;
  suggestions: DeadlineSuggestion[];
}> {
  const access = await getOfferingAccess(user, input.offeringId, client);
  assertCanUseSchedulingTools(user, access);
  const offering = access.offering;
  const rules = await getWorkloadRules(offering.termId, client);

  const estimatedHours = input.estimatedHours ?? rules.defaultHoursAssignment;
  if (!(estimatedHours > 0) || estimatedHours > 200) {
    throw new ApiError(422, "INVALID_HOURS", "Estimated hours must be between 0 and 200.");
  }
  const rangeDays = input.rangeDays ?? rules.suggestRangeDays;
  if (!Number.isInteger(rangeDays) || rangeDays < 1 || rangeDays > 30) {
    throw new ApiError(422, "INVALID_RANGE", "Search range must be between 1 and 30 days.");
  }
  const now = new Date();
  const preferredDueAt = input.preferredDueAt ?? now;

  const { deadlinesByStudent } = await getDeadlinesByStudent(
    { offeringId: offering.id, termId: offering.termId },
    client,
  );
  const dueDates = generateDeadlineCandidates({
    preferredDueAt,
    now,
    rangeDays,
    termStart: offering.termStartDate,
    termEnd: offering.termEndDate,
  });
  const evaluated = dueDates.map((dueAt) =>
    evaluateDeadlineCandidate({
      dueAt,
      hours: estimatedHours,
      deadlinesByStudent,
      excludeId: input.excludeActivityId ?? null,
      rules,
    }),
  );
  const medium = {
    mediumDeadlineCount: rules.mediumDeadlineCount,
    mediumEffortHours: rules.mediumEffortHours,
  };
  const suggestions = rankDeadlineCandidates(
    evaluated,
    preferredDueAt,
    medium,
    SUGGESTION_LIMIT,
  );

  return {
    preferredDueAt: preferredDueAt.toISOString(),
    rangeDays,
    estimatedHours,
    suggestions,
  };
}
