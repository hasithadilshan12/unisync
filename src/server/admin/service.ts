/**
 * Admin reporting: clash pairs, overrides log, workload settings, audit log
 * and CSV exports (FR-E9, FR-E10, FR-K1..K4). Scoped by role:
 *  - ADMIN: everything.
 *  - COORDINATOR: only courses/offerings in coordinated programmes.
 */
import "server-only";
import { and, asc, count, desc, eq, gte, ilike, inArray, lte, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  activities,
  auditLogs,
  conflictOverrides,
  conflictReportConfirmations,
  conflictReports,
  courseOfferings,
  courses,
  programmes,
  terms,
  users,
  workloadSettings,
} from "@/db/schema";
import { ACTIVITY_TYPE_LABELS, ROLE_LABELS } from "@/lib/constants";
import { toCsv } from "@/lib/csv";
import {
  formatColomboDate,
  formatColomboDateTime,
  overlapMinutes,
} from "@/lib/time";
import type { z } from "zod";
import type { workloadSettingsSchema } from "@/lib/admin-schemas";
import type { SessionUser } from "@/server/auth/session";
import { requireRole } from "@/server/auth/guards";
import {
  getCoordinatedProgrammeIds,
  loadOfferingContext,
} from "@/server/academic/scope";
import { writeAudit } from "@/server/audit";
import { ApiError } from "@/server/http";
import {
  getStudentInfo,
  getStudentsByOffering,
  fetchPublishedSessions,
} from "@/server/scheduling/service";
import { getWorkloadRules, toWorkloadRules } from "@/server/scheduling/service";
import { getWorkloadOverview } from "@/server/workload/service";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export async function resolveTermOrActive(termId?: string | null) {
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

type WorkloadSettingsInput = z.infer<typeof workloadSettingsSchema>;

// ---------------------------------------------------------------------------
// Current clash pairs (FR-E10)
// ---------------------------------------------------------------------------

export type ClashPair = {
  pairKey: string;
  kind: "STUDENT" | "LECTURER" | "BOTH";
  overlapMinutes: number;
  affectedStudentCount: number;
  affectedStudents: { id: string; fullName: string; registrationNo: string | null }[];
  hasOverride: boolean;
  a: {
    id: string;
    title: string;
    type: string;
    typeLabel: string;
    startAt: Date;
    endAt: Date;
    location: string | null;
    lecturerId: string | null;
    lecturerName: string | null;
    offeringId: string;
    courseCode: string;
    courseTitle: string;
    section: string;
    programmeId: string;
    programmeCode: string;
  };
  b: ClashPair["a"];
};

export async function findClashPairs(
  termId: string,
  options: { programmeIds?: string[] | null } = {},
): Promise<{
  pairs: ClashPair[];
  total: number;
  studentPairs: number;
  lecturerPairs: number;
}> {
  const sessions = await fetchPublishedSessions(termId, null);
  const sessionsSorted = [...sessions].sort(
    (x, y) => x.startAt.getTime() - y.startAt.getTime() || x.id.localeCompare(y.id),
  );

  const offeringIds = [...new Set(sessionsSorted.map((s) => s.offeringId))];
  const [studentsByOffering, contextEntries, lecturerNameRows] = await Promise.all([
    getStudentsByOffering(offeringIds),
    Promise.all(offeringIds.map(async (id) => [id, await loadOfferingContext(id)] as const)),
    db
      .select({ id: users.id, fullName: users.fullName })
      .from(users),
  ]);
  const contextByOffering = new Map(contextEntries.filter(([, c]) => c).map(([id, c]) => [id, c!]));
  const lecturerNames = new Map(lecturerNameRows.map((r) => [r.id, r.fullName]));
  const scope = options.programmeIds ? new Set(options.programmeIds) : null;

  // Overrides already recorded for conflict pairs in this term.
  const overrideRows = await db
    .select({
      activityId: conflictOverrides.activityId,
      conflictingActivityId: conflictOverrides.conflictingActivityId,
    })
    .from(conflictOverrides)
    .innerJoin(activities, eq(activities.id, conflictOverrides.activityId))
    .innerJoin(courseOfferings, eq(courseOfferings.id, activities.offeringId))
    .where(
      and(
        eq(courseOfferings.termId, termId),
        eq(conflictOverrides.kind, "CONFLICT"),
        sql`${conflictOverrides.conflictingActivityId} is not null`,
      ),
    );
  const overrideKeys = new Set<string>();
  for (const o of overrideRows) {
    if (!o.conflictingActivityId) continue;
    const [lo, hi] = [o.activityId, o.conflictingActivityId].sort();
    overrideKeys.add(`${lo}|${hi}`);
  }

  type PairDraft = {
    a: (typeof sessionsSorted)[number];
    b: (typeof sessionsSorted)[number];
    shared: string[];
    sameLecturer: boolean;
  };
  const drafts: PairDraft[] = [];
  const studentIdsNeeded = new Set<string>();

  for (let i = 0; i < sessionsSorted.length; i++) {
    const a = sessionsSorted[i]!;
    for (let j = i + 1; j < sessionsSorted.length; j++) {
      const b = sessionsSorted[j]!;
      if (b.startAt.getTime() >= a.endAt.getTime()) break; // sorted by startAt
      if (overlapMinutes(a.startAt, a.endAt, b.startAt, b.endAt) <= 0) continue;
      const sameLecturer = a.lecturerId !== null && a.lecturerId === b.lecturerId;
      const shared: string[] = [];
      if (a.offeringId !== b.offeringId) {
        const setA = studentsByOffering.get(a.offeringId);
        const setB = studentsByOffering.get(b.offeringId);
        if (setA && setB) {
          for (const s of setA) if (setB.has(s)) shared.push(s);
        }
      }
      if (shared.length === 0 && !sameLecturer) continue;
      const ctxA = contextByOffering.get(a.offeringId);
      const ctxB = contextByOffering.get(b.offeringId);
      if (!ctxA || !ctxB) continue;
      if (scope && !scope.has(ctxA.programmeId) && !scope.has(ctxB.programmeId)) continue;
      drafts.push({ a, b, shared, sameLecturer });
      for (const s of shared) studentIdsNeeded.add(s);
    }
  }

  const studentInfo = await getStudentInfo([...studentIdsNeeded]);

  const pairs: ClashPair[] = drafts.map(({ a, b, shared, sameLecturer }) => {
    const ctxA = contextByOffering.get(a.offeringId)!;
    const ctxB = contextByOffering.get(b.offeringId)!;
    const [loId, hiId] = [a.id, b.id].sort();
    const affected = shared
      .map((id) => ({
        id,
        fullName: studentInfo.get(id)?.fullName ?? "Unknown student",
        registrationNo: studentInfo.get(id)?.registrationNo ?? null,
      }))
      .sort((x, y) => (x.registrationNo ?? "").localeCompare(y.registrationNo ?? ""));
    return {
      pairKey: `${loId}|${hiId}`,
      kind: shared.length > 0 && sameLecturer ? "BOTH" : shared.length > 0 ? "STUDENT" : "LECTURER",
      overlapMinutes: overlapMinutes(a.startAt, a.endAt, b.startAt, b.endAt),
      affectedStudentCount: shared.length,
      affectedStudents: affected,
      hasOverride: overrideKeys.has(`${loId}|${hiId}`),
      a: {
        id: a.id,
        title: a.title,
        type: a.type,
        typeLabel: ACTIVITY_TYPE_LABELS[a.type] ?? a.type,
        startAt: a.startAt,
        endAt: a.endAt,
        location: a.location,
        lecturerId: a.lecturerId,
        lecturerName: a.lecturerId ? (lecturerNames.get(a.lecturerId) ?? null) : null,
        offeringId: a.offeringId,
        courseCode: ctxA.courseCode,
        courseTitle: ctxA.courseTitle,
        section: ctxA.section,
        programmeId: ctxA.programmeId,
        programmeCode: ctxA.programmeCode,
      },
      b: {
        id: b.id,
        title: b.title,
        type: b.type,
        typeLabel: ACTIVITY_TYPE_LABELS[b.type] ?? b.type,
        startAt: b.startAt,
        endAt: b.endAt,
        location: b.location,
        lecturerId: b.lecturerId,
        lecturerName: b.lecturerId ? (lecturerNames.get(b.lecturerId) ?? null) : null,
        offeringId: b.offeringId,
        courseCode: ctxB.courseCode,
        courseTitle: ctxB.courseTitle,
        section: ctxB.section,
        programmeId: ctxB.programmeId,
        programmeCode: ctxB.programmeCode,
      },
    };
  });

  // Newest/most severe first: both > student > lecturer, then affected desc, then start.
  pairs.sort(
    (x, y) =>
      (y.kind === "BOTH" ? 2 : y.kind === "STUDENT" ? 1 : 0) -
        (x.kind === "BOTH" ? 2 : x.kind === "STUDENT" ? 1 : 0) ||
      y.affectedStudentCount - x.affectedStudentCount ||
      x.a.startAt.getTime() - y.a.startAt.getTime(),
  );

  return {
    pairs,
    total: pairs.length,
    studentPairs: pairs.filter((p) => p.kind === "STUDENT" || p.kind === "BOTH").length,
    lecturerPairs: pairs.filter((p) => p.kind === "LECTURER" || p.kind === "BOTH").length,
  };
}

export async function getAdminClashes(actor: SessionUser, termId?: string | null) {
  requireRole(actor, "ADMIN", "COORDINATOR");
  const term = await resolveTermOrActive(termId);
  if (!term) return { term: null, pairs: [], total: 0, studentPairs: 0, lecturerPairs: 0 };
  const coordinated =
    actor.role === "COORDINATOR" ? await getCoordinatedProgrammeIds(actor.id) : null;
  const result = await findClashPairs(term.id, {
    programmeIds: actor.role === "COORDINATOR" ? coordinated : null,
  });
  return {
    term,
    ...result,
    pairs: result.pairs.map((p) => ({
      ...p,
      affectedStudents: p.affectedStudents.slice(0, 40),
      affectedStudentsTotal: p.affectedStudentCount,
    })),
  };
}

// ---------------------------------------------------------------------------
// Overrides log (FR-E9)
// ---------------------------------------------------------------------------

export async function listOverrides(
  actor: SessionUser,
  filters: {
    termId?: string | null;
    kind?: string | null;
    programmeId?: string | null;
    page?: number;
    pageSize?: number;
  } = {},
) {
  requireRole(actor, "ADMIN", "COORDINATOR");
  const term = await resolveTermOrActive(filters.termId);
  const page = Math.max(1, Math.floor(filters.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(filters.pageSize ?? 20)));
  if (!term) return { term: null, data: [], page, pageSize, total: 0, summary: { total: 0, conflict: 0, workload: 0 } };

  const conditions = [eq(courseOfferings.termId, term.id)];
  if (filters.kind === "CONFLICT" || filters.kind === "WORKLOAD") {
    conditions.push(eq(conflictOverrides.kind, filters.kind));
  }

  const overrideRows = await db
    .select({
      id: conflictOverrides.id,
      activityId: conflictOverrides.activityId,
      conflictingActivityId: conflictOverrides.conflictingActivityId,
      kind: conflictOverrides.kind,
      reason: conflictOverrides.reason,
      overriddenBy: conflictOverrides.overriddenBy,
      createdAt: conflictOverrides.createdAt,
    })
    .from(conflictOverrides)
    .innerJoin(activities, eq(activities.id, conflictOverrides.activityId))
    .innerJoin(courseOfferings, eq(courseOfferings.id, activities.offeringId))
    .where(and(...conditions))
    .orderBy(desc(conflictOverrides.createdAt), desc(conflictOverrides.id));

  // Load contexts for referenced activities.
  const activityIds = [
    ...new Set(
      overrideRows.flatMap((o) => [o.activityId, ...(o.conflictingActivityId ? [o.conflictingActivityId] : [])]),
    ),
  ];

  const [actorRows, coordinatorProgrammeIds] = await Promise.all([
    db
      .select({ id: users.id, fullName: users.fullName, email: users.email, role: users.role })
      .from(users)
      .where(
        inArray(
          users.id,
          [...new Set(overrideRows.map((o) => o.overriddenBy))].concat("00000000-0000-0000-0000-000000000000"),
        ),
      ),
    actor.role === "COORDINATOR" ? getCoordinatedProgrammeIds(actor.id) : Promise.resolve([]),
  ]);
  const actorMap = new Map(actorRows.map((u) => [u.id, u]));

  type ActivityInfo = {
    id: string;
    title: string;
    type: string;
    schedulingKind: string;
    startAt: Date | null;
    endAt: Date | null;
    dueAt: Date | null;
    estimatedHours: number | null;
    status: string;
    offeringId: string;
    courseCode: string;
    courseTitle: string;
    section: string;
    programmeId: string;
    programmeCode: string;
    programmeName: string;
    termId: string;
    termName: string;
    lecturerId: string | null;
  };
  const activityInfo = new Map<string, ActivityInfo>();
  if (activityIds.length > 0) {
    const infoRows = await db
      .select({
        id: activities.id,
        title: activities.title,
        type: activities.type,
        schedulingKind: activities.schedulingKind,
        startAt: activities.startAt,
        endAt: activities.endAt,
        dueAt: activities.dueAt,
        estimatedHours: activities.estimatedHours,
        status: activities.status,
        offeringId: activities.offeringId,
        courseCode: courses.code,
        courseTitle: courses.title,
        section: courseOfferings.section,
        programmeId: programmes.id,
        programmeCode: programmes.code,
        programmeName: programmes.name,
        termId: terms.id,
        termName: terms.name,
        lecturerId: activities.lecturerId,
      })
      .from(activities)
      .innerJoin(courseOfferings, eq(courseOfferings.id, activities.offeringId))
      .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
      .innerJoin(programmes, eq(programmes.id, courses.programmeId))
      .innerJoin(terms, eq(terms.id, courseOfferings.termId))
      .where(inArray(activities.id, activityIds));
    for (const row of infoRows) activityInfo.set(row.id, row);
  }

  const scopeSet =
    actor.role === "COORDINATOR" ? new Set(coordinatorProgrammeIds) : null;
  const filtered = overrideRows.filter((o) => {
    const a = activityInfo.get(o.activityId);
    const b = o.conflictingActivityId ? activityInfo.get(o.conflictingActivityId) : null;
    if (scopeSet && !(a && scopeSet.has(a.programmeId)) && !(b && scopeSet.has(b.programmeId))) {
      return false;
    }
    if (filters.programmeId) {
      if (!(a && a.programmeId === filters.programmeId) && !(b && b.programmeId === filters.programmeId)) {
        return false;
      }
    }
    return true;
  });

  const total = filtered.length;
  const pageRows = filtered.slice((page - 1) * pageSize, page * pageSize);

  const data = pageRows.map((o) => {
    const a = activityInfo.get(o.activityId) ?? null;
    const b = o.conflictingActivityId ? (activityInfo.get(o.conflictingActivityId) ?? null) : null;
    const actorInfo = actorMap.get(o.overriddenBy);
    return {
      id: o.id,
      kind: o.kind,
      reason: o.reason,
      createdAt: o.createdAt,
      overriddenBy: actorInfo
        ? {
            id: actorInfo.id,
            fullName: actorInfo.fullName,
            email: actorInfo.email,
            role: actorInfo.role,
            roleLabel: ROLE_LABELS[actorInfo.role] ?? actorInfo.role,
          }
        : null,
      activity: a
        ? {
            ...a,
            typeLabel: ACTIVITY_TYPE_LABELS[a.type] ?? a.type,
          }
        : null,
      conflictingActivity: b
        ? {
            ...b,
            typeLabel: ACTIVITY_TYPE_LABELS[b.type] ?? b.type,
          }
        : null,
    };
  });

  return {
    term,
    data,
    page,
    pageSize,
    total,
    summary: {
      total: overrideRows.length,
      conflict: overrideRows.filter((o) => o.kind === "CONFLICT").length,
      workload: overrideRows.filter((o) => o.kind === "WORKLOAD").length,
      visibleTotal: total,
    },
  };
}

// ---------------------------------------------------------------------------
// Workload settings (FR-K2)
// ---------------------------------------------------------------------------

async function loadSettingsRow(termId: string) {
  let [row] = await db
    .select()
    .from(workloadSettings)
    .where(eq(workloadSettings.termId, termId))
    .limit(1);
  if (!row) {
    await db.insert(workloadSettings).values({ termId }).onConflictDoNothing();
    [row] = await db
      .select()
      .from(workloadSettings)
      .where(eq(workloadSettings.termId, termId))
      .limit(1);
  }
  return row!;
}

export async function getWorkloadSettings(actor: SessionUser, termId?: string | null) {
  requireRole(actor, "ADMIN");
  const term = await resolveTermOrActive(termId);
  if (!term) {
    throw new ApiError(404, "NOT_FOUND", "No term exists yet. Create a term first.");
  }
  const row = await loadSettingsRow(term.id);
  const rules = await getWorkloadRules(term.id);
  const [updater] = row.updatedBy
    ? await db
        .select({ id: users.id, fullName: users.fullName })
        .from(users)
        .where(eq(users.id, row.updatedBy))
        .limit(1)
    : [];
  return {
    term,
    settings: {
      ...rules,
      updatedAt: row.updatedAt,
      updatedBy: updater ? { id: updater.id, fullName: updater.fullName } : null,
    },
    defaults: toWorkloadRules(undefined),
  };
}

export async function updateWorkloadSettings(
  actor: SessionUser,
  termId: string | null | undefined,
  input: WorkloadSettingsInput,
) {
  requireRole(actor, "ADMIN");
  const term = await resolveTermOrActive(termId);
  if (!term) throw new ApiError(404, "NOT_FOUND", "Term not found.");
  const existing = await loadSettingsRow(term.id);
  const before = toWorkloadRules(existing);
  const now = new Date();
  const allowedWeekdays = [...new Set(input.allowedWeekdays)].sort((a, b) => a - b);

  await db
    .update(workloadSettings)
    .set({
      windowDays: input.windowDays,
      mediumDeadlineCount: input.mediumDeadlineCount,
      highDeadlineCount: input.highDeadlineCount,
      mediumEffortHours: input.mediumEffortHours,
      highEffortHours: input.highEffortHours,
      defaultHoursAssignment: input.defaultHoursAssignment,
      defaultHoursOtherDeadline: input.defaultHoursOtherDeadline,
      suggestRangeDays: input.suggestRangeDays,
      dayStartTime: `${input.dayStartTime}:00`,
      dayEndTime: `${input.dayEndTime}:00`,
      allowedWeekdays,
      updatedBy: actor.id,
      updatedAt: now,
    })
    .where(eq(workloadSettings.termId, term.id));

  await writeAudit({
    userId: actor.id,
    action: "WORKLOAD_SETTINGS_UPDATED",
    entityType: "workload_settings",
    entityId: term.id,
    details: {
      termName: term.name,
      before: before as unknown as Record<string, unknown>,
      after: { ...input, allowedWeekdays } as unknown as Record<string, unknown>,
    },
  });

  return getWorkloadSettings(actor, term.id);
}

// ---------------------------------------------------------------------------
// Audit log (FR-J4)
// ---------------------------------------------------------------------------

export async function listAuditLogs(
  actor: SessionUser,
  filters: {
    page?: number;
    pageSize?: number;
    action?: string | null;
    userId?: string | null;
    entityType?: string | null;
    from?: string | null;
    to?: string | null;
    q?: string | null;
  } = {},
) {
  requireRole(actor, "ADMIN");
  const page = Math.max(1, Math.floor(filters.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(filters.pageSize ?? 25)));
  const conditions = [];

  if (filters.action) {
    conditions.push(eq(auditLogs.action, filters.action.trim().toUpperCase()));
  }
  if (filters.userId) conditions.push(eq(auditLogs.userId, filters.userId));
  if (filters.entityType) conditions.push(eq(auditLogs.entityType, filters.entityType));
  if (filters.from) {
    const from = new Date(filters.from);
    if (!Number.isNaN(from.getTime())) conditions.push(gte(auditLogs.createdAt, from));
  }
  if (filters.to) {
    const to = new Date(filters.to);
    if (!Number.isNaN(to.getTime())) conditions.push(lte(auditLogs.createdAt, to));
  }
  if (filters.q && filters.q.trim()) {
    const pattern = `%${filters.q.trim().replace(/[%_\\]/g, "\\$&")}%`;
    conditions.push(
      or(ilike(auditLogs.action, pattern), ilike(auditLogs.entityId, pattern))!,
    );
  }
  const where = conditions.length ? and(...conditions) : undefined;

  const [rows, [totalRow], actionRows] = await Promise.all([
    db
      .select({
        id: auditLogs.id,
        userId: auditLogs.userId,
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        entityId: auditLogs.entityId,
        details: auditLogs.details,
        createdAt: auditLogs.createdAt,
        userName: users.fullName,
        userEmail: users.email,
        userRole: users.role,
      })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.userId))
      .where(where)
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ n: count() }).from(auditLogs).where(where),
    db.selectDistinct({ action: auditLogs.action }).from(auditLogs).orderBy(asc(auditLogs.action)),
  ]);

  return {
    data: rows,
    actions: actionRows.map((a) => a.action),
    page,
    pageSize,
    total: Number(totalRow?.n ?? 0),
  };
}

// ---------------------------------------------------------------------------
// CSV exports (FR-K3)
// ---------------------------------------------------------------------------

export async function exportOverridesCsv(actor: SessionUser, termId?: string | null): Promise<string> {
  requireRole(actor, "ADMIN");
  const term = await resolveTermOrActive(termId);
  if (!term) return toCsv([["override_id"]]);
  // Full list (no page-size cap) for export.
  const all = await db
    .select({
      id: conflictOverrides.id,
      kind: conflictOverrides.kind,
      reason: conflictOverrides.reason,
      createdAt: conflictOverrides.createdAt,
      activityId: conflictOverrides.activityId,
      conflictingActivityId: conflictOverrides.conflictingActivityId,
      overriddenBy: conflictOverrides.overriddenBy,
    })
    .from(conflictOverrides)
    .innerJoin(activities, eq(activities.id, conflictOverrides.activityId))
    .innerJoin(courseOfferings, eq(courseOfferings.id, activities.offeringId))
    .where(eq(courseOfferings.termId, term.id))
    .orderBy(desc(conflictOverrides.createdAt));
  const ids = [
    ...new Set(
      all.flatMap((o) => [o.activityId, ...(o.conflictingActivityId ? [o.conflictingActivityId] : [])]),
    ),
  ];
  const info = ids.length
    ? await db
        .select({
          id: activities.id,
          title: activities.title,
          type: activities.type,
          startAt: activities.startAt,
          endAt: activities.endAt,
          dueAt: activities.dueAt,
          status: activities.status,
          courseCode: courses.code,
          section: courseOfferings.section,
          programmeCode: programmes.code,
        })
        .from(activities)
        .innerJoin(courseOfferings, eq(courseOfferings.id, activities.offeringId))
        .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
        .innerJoin(programmes, eq(programmes.id, courses.programmeId))
        .where(inArray(activities.id, ids))
    : [];
  const infoMap = new Map(info.map((i) => [i.id, i]));
  const actorIds = [...new Set(all.map((o) => o.overriddenBy))];
  const actorRows = actorIds.length
    ? await db
        .select({ id: users.id, fullName: users.fullName, email: users.email })
        .from(users)
        .where(inArray(users.id, actorIds))
    : [];
  const actorMap = new Map(actorRows.map((u) => [u.id, u]));

  const header = [
    "override_id",
    "kind",
    "term",
    "reason",
    "overridden_by",
    "overridden_by_email",
    "overridden_at_colombo",
    "activity_title",
    "activity_type",
    "activity_course",
    "activity_section",
    "activity_programme",
    "activity_start_or_due_colombo",
    "activity_status",
    "conflicting_activity_title",
    "conflicting_activity_course",
    "conflicting_activity_start_or_due_colombo",
  ];
  const rows = all.map((o) => {
    const a = infoMap.get(o.activityId);
    const b = o.conflictingActivityId ? infoMap.get(o.conflictingActivityId) : undefined;
    const who = actorMap.get(o.overriddenBy);
    const when = (i: typeof a) =>
      i
        ? i.startAt && i.endAt
          ? `${formatColomboDate(i.startAt)} ${formatColomboDateTime(i.startAt)}`
          : i.dueAt
            ? formatColomboDateTime(i.dueAt)
            : ""
        : "";
    return [
      o.id,
      o.kind,
      term.name,
      o.reason,
      who?.fullName ?? "",
      who?.email ?? "",
      formatColomboDateTime(o.createdAt),
      a?.title ?? "",
      a ? (ACTIVITY_TYPE_LABELS[a.type] ?? a.type) : "",
      a ? `${a.courseCode} (${a.section})` : "",
      a?.section ?? "",
      a?.programmeCode ?? "",
      when(a),
      a?.status ?? "",
      b?.title ?? "",
      b ? `${b.courseCode} (${b.section})` : "",
      when(b),
    ];
  });
  return toCsv([header, ...rows]);
}

export async function exportReportsCsv(actor: SessionUser): Promise<string> {
  requireRole(actor, "ADMIN");
  const reports = await db
    .select({
      id: conflictReports.id,
      status: conflictReports.status,
      description: conflictReports.description,
      resolutionNote: conflictReports.resolutionNote,
      createdAt: conflictReports.createdAt,
      resolvedAt: conflictReports.resolvedAt,
      reporterId: conflictReports.reporterId,
      pairLowActivityId: conflictReports.pairLowActivityId,
      pairHighActivityId: conflictReports.pairHighActivityId,
    })
    .from(conflictReports)
    .orderBy(desc(conflictReports.createdAt));

  const activityIds = [
    ...new Set(reports.flatMap((r) => [r.pairLowActivityId, r.pairHighActivityId])),
  ];
  const actRows = activityIds.length
    ? await db
        .select({
          id: activities.id,
          title: activities.title,
          type: activities.type,
          startAt: activities.startAt,
          endAt: activities.endAt,
          courseCode: courses.code,
          section: courseOfferings.section,
          termName: terms.name,
        })
        .from(activities)
        .innerJoin(courseOfferings, eq(courseOfferings.id, activities.offeringId))
        .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
        .innerJoin(terms, eq(terms.id, courseOfferings.termId))
        .where(inArray(activities.id, activityIds))
    : [];
  const actMap = new Map(actRows.map((a) => [a.id, a]));

  const reporterIds = [...new Set(reports.map((r) => r.reporterId))];
  const reporterRows = reporterIds.length
    ? await db
        .select({ id: users.id, fullName: users.fullName, email: users.email })
        .from(users)
        .where(inArray(users.id, reporterIds))
    : [];
  const reporterMap = new Map(reporterRows.map((u) => [u.id, u]));

  const confirmationRows = await db
    .select({ reportId: conflictReportConfirmations.reportId, n: count() })
    .from(conflictReportConfirmations)
    .groupBy(conflictReportConfirmations.reportId);
  const confirmationMap = new Map(confirmationRows.map((r) => [r.reportId, Number(r.n)]));

  const header = [
    "report_id",
    "status",
    "term",
    "reporter_name",
    "reporter_email",
    "submitted_at_colombo",
    "confirmation_count",
    "low_activity",
    "low_course",
    "low_time_colombo",
    "high_activity",
    "high_course",
    "high_time_colombo",
    "description",
    "resolution_note",
    "resolved_at_colombo",
  ];
  const fmt = (a: typeof actRows[number] | undefined) =>
    a && a.startAt && a.endAt
      ? `${formatColomboDate(a.startAt)} ${formatColomboDateTime(a.startAt)} – ${formatColomboDateTime(a.endAt)}`
      : "";
  const rows = reports.map((r) => {
    const low = actMap.get(r.pairLowActivityId);
    const high = actMap.get(r.pairHighActivityId);
    const rep = reporterMap.get(r.reporterId);
    return [
      r.id,
      r.status,
      low?.termName ?? "",
      rep?.fullName ?? "",
      rep?.email ?? "",
      formatColomboDateTime(r.createdAt),
      confirmationMap.get(r.id) ?? 0,
      low?.title ?? "",
      low ? `${low.courseCode} (${low.section})` : "",
      fmt(low),
      high?.title ?? "",
      high ? `${high.courseCode} (${high.section})` : "",
      fmt(high),
      r.description,
      r.resolutionNote ?? "",
      r.resolvedAt ? formatColomboDateTime(r.resolvedAt) : "",
    ];
  });
  return toCsv([header, ...rows]);
}

export async function exportWorkloadCsv(actor: SessionUser, termId?: string | null): Promise<string> {
  requireRole(actor, "ADMIN");
  const overview = await getWorkloadOverview(actor, { termId });
  if (!overview.term) return toCsv([["week_start"]]);
  const header = [
    "week_start",
    "week_end",
    "offering_course",
    "offering_section",
    "programme",
    "this_offering_deadlines",
    "this_offering_effort_hours",
    "max_student_deadlines_in_window",
    "max_student_effort_hours_in_window",
    "affected_students",
    "level",
    "hot",
  ];
  const rows: unknown[][] = [];
  for (const week of overview.weeks) {
    const cells = week.cells;
    if (cells.length === 0) {
      rows.push([week.weekStart, week.weekEnd, "", "", "", 0, 0, 0, 0, 0, week.maxLevel, week.maxLevel !== "OK" ? "yes" : "no"]);
      continue;
    }
    for (const c of cells) {
      rows.push([
        week.weekStart,
        week.weekEnd,
        c.courseCode,
        c.section,
        c.programmeCode,
        c.deadlineCount,
        c.effortHours,
        c.maxStudentCount,
        c.maxStudentEffort,
        c.affectedStudentCount,
        c.maxLevel,
        c.hot ? "yes" : "no",
      ]);
    }
  }
  return toCsv([header, ...rows]);
}
