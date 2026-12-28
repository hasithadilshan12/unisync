/**
 * Centralized academic calendar query (FR-D1..D5).
 * Returns role-scoped activities for a term and date range:
 *  - STUDENT: PUBLISHED activities of enrolled offerings only.
 *  - LECTURER/COORDINATOR: own offerings (PUBLISHED + DRAFT, optionally
 *    CANCELLED); coordinators also get read-only PUBLISHED activities of
 *    offerings in coordinated programmes; view=term shows coordinated
 *    programmes' published activities (or everything for ADMIN).
 *  - ADMIN: everything, all statuses.
 */
import "server-only";
import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  activities,
  activityHistory,
  courseOfferings,
  courses,
  enrollments,
  programmes,
  terms,
  users,
  type ActivityType,
} from "@/db/schema";
import {
  ACTIVITY_TYPE_LABELS,
  STATUS_LABELS,
} from "@/lib/constants";
import {
  addDays,
  isValidDateString,
  startOfColomboDay,
} from "@/lib/time";
import type { SessionUser } from "@/server/auth/session";
import {
  getCoordinatedProgrammeIds,
  getLecturerOfferingIds,
} from "@/server/academic/scope";
import { ApiError } from "@/server/http";

type CalendarStatus = "DRAFT" | "PUBLISHED" | "CANCELLED";

export type CalendarQuery = {
  termId?: string | null;
  from?: string | null;
  to?: string | null;
  view?: string | null;
  types?: string | null;
  status?: string | null;
  includeCancelled?: boolean;
  offeringId?: string | null;
  programmeId?: string | null;
  lecturerId?: string | null;
  q?: string | null;
};

function parseStatusList(raw: string | null | undefined): CalendarStatus[] {
  if (!raw) return [];
  return [
    ...new Set(
      raw
        .split(",")
        .map((s) => s.trim().toUpperCase())
        .filter((s): s is CalendarStatus =>
          s === "DRAFT" || s === "PUBLISHED" || s === "CANCELLED",
        ),
    ),
  ];
}

function resolveRange(
  term: { startDate: string; endDate: string },
  fromRaw: string | null | undefined,
  toRaw: string | null | undefined,
): { from: Date; to: Date } {
  let from = startOfColomboDay(term.startDate);
  let to = startOfColomboDay(addDays(term.endDate, 1));

  if (fromRaw) {
    if (isValidDateString(fromRaw)) {
      from = startOfColomboDay(fromRaw);
    } else {
      const parsed = new Date(fromRaw);
      if (Number.isNaN(parsed.getTime())) {
        throw new ApiError(400, "INVALID_RANGE", "Enter a valid 'from' date or timestamp.");
      }
      from = parsed;
    }
  }
  if (toRaw) {
    if (isValidDateString(toRaw)) {
      to = startOfColomboDay(addDays(toRaw, 1));
    } else {
      const parsed = new Date(toRaw);
      if (Number.isNaN(parsed.getTime())) {
        throw new ApiError(400, "INVALID_RANGE", "Enter a valid 'to' date or timestamp.");
      }
      to = parsed;
    }
  }
  if (to.getTime() <= from.getTime()) {
    throw new ApiError(400, "INVALID_RANGE", "'to' must be after 'from'.");
  }
  return { from, to };
}

export async function getCalendar(actor: SessionUser, query: CalendarQuery) {
  // 1. Resolve term.
  let term:
    | { id: string; name: string; startDate: string; endDate: string; isActive: boolean }
    | undefined;
  if (query.termId) {
    const rows = await db
      .select({
        id: terms.id,
        name: terms.name,
        startDate: terms.startDate,
        endDate: terms.endDate,
        isActive: terms.isActive,
      })
      .from(terms)
      .where(eq(terms.id, query.termId))
      .limit(1);
    term = rows[0];
    if (!term) throw new ApiError(404, "NOT_FOUND", "Term not found.");
  } else {
    const rows = await db
      .select({
        id: terms.id,
        name: terms.name,
        startDate: terms.startDate,
        endDate: terms.endDate,
        isActive: terms.isActive,
      })
      .from(terms)
      .where(eq(terms.isActive, true))
      .limit(1);
    term = rows[0];
  }

  if (!actor) throw new ApiError(401, "UNAUTHENTICATED", "Please sign in to continue.");

  if (!term) {
    return { term: null, range: null, events: [], permissions: { canSeeDrafts: false } };
  }

  const range = resolveRange(term, query.from, query.to);
  const requestedTypes = query.types
    ? query.types
        .split(",")
        .map((s) => s.trim().toUpperCase())
        .filter((s): s is ActivityType => s in ACTIVITY_TYPE_LABELS)
    : [];
  const statusFilter = parseStatusList(query.status);
  const includeCancelled = query.includeCancelled === true || statusFilter.includes("CANCELLED");

  // 2. Visibility scope per role.
  const baseConditions = [
    eq(courseOfferings.termId, term.id),
    sql`coalesce(${activities.endAt}, ${activities.dueAt}) > ${range.from.toISOString()}::timestamptz`,
    sql`coalesce(${activities.startAt}, ${activities.dueAt}) < ${range.to.toISOString()}::timestamptz`,
  ];
  if (requestedTypes.length > 0) baseConditions.push(inArray(activities.type, requestedTypes));
  if (query.offeringId) baseConditions.push(eq(activities.offeringId, query.offeringId));
  if (query.programmeId) baseConditions.push(eq(courses.programmeId, query.programmeId));
  if (query.lecturerId) baseConditions.push(eq(activities.lecturerId, query.lecturerId));
  if (query.q && query.q.trim()) {
    const pattern = `%${query.q.trim().replace(/[%_\\]/g, "\\$&")}%`;
    baseConditions.push(
      or(sql`${activities.title} ilike ${pattern}`, sql`${activities.description} ilike ${pattern}`)!,
    );
  }

  let permissions = { canSeeDrafts: false, canSeeCancelled: false };

  if (actor.role === "STUDENT") {
    const enrolled = await db
      .select({ offeringId: enrollments.offeringId })
      .from(enrollments)
      .where(eq(enrollments.studentId, actor.id));
    const offeringIds = enrolled.map((r) => r.offeringId);
    if (offeringIds.length === 0) {
      return { term, range: { from: range.from, to: range.to }, events: [], permissions };
    }
    baseConditions.push(eq(activities.status, "PUBLISHED"));
    baseConditions.push(inArray(activities.offeringId, offeringIds));
    permissions = { canSeeDrafts: false, canSeeCancelled: false };
  } else if (actor.role === "ADMIN") {
    if (statusFilter.length > 0) {
      baseConditions.push(inArray(activities.status, statusFilter));
    }
    permissions = { canSeeDrafts: true, canSeeCancelled: true };
  } else {
    // LECTURER or COORDINATOR
    const ownOfferingIds = await getLecturerOfferingIds(actor.id);
    let coordOfferingIds: string[] = [];
    if (actor.role === "COORDINATOR") {
      const programmeIds = await getCoordinatedProgrammeIds(actor.id);
      if (programmeIds.length > 0) {
        const rows = await db
          .select({ id: courseOfferings.id })
          .from(courseOfferings)
          .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
          .where(inArray(courses.programmeId, programmeIds));
        coordOfferingIds = rows.map((r) => r.id);
      }
    }
    const view = query.view === "term" ? "term" : "mine";

    if (view === "term") {
      if (actor.role !== "COORDINATOR") {
        throw new ApiError(
          403,
          "FORBIDDEN",
          "Only administrators and coordinators can view the whole-term schedule.",
        );
      }
      // Coordinator term view: published (and cancelled when requested) of
      // coordinated programmes only.
      const statuses: CalendarStatus[] = statusFilter.length
        ? statusFilter.filter((s) => s === "PUBLISHED" || (includeCancelled && s === "CANCELLED"))
        : includeCancelled
          ? ["PUBLISHED", "CANCELLED"]
          : ["PUBLISHED"];
      if (statuses.length === 0) {
        return { term, range: { from: range.from, to: range.to }, events: [], permissions };
      }
      const scopeIds = [...new Set([...coordOfferingIds, ...ownOfferingIds])];
      // Own offerings in the active term are shown too (they are in the schedule).
      const ownScopeIds = ownOfferingIds;
      if (scopeIds.length === 0) {
        return { term, range: { from: range.from, to: range.to }, events: [], permissions };
      }
      baseConditions.push(
        or(
          inArray(activities.offeringId, ownScopeIds),
          inArray(activities.offeringId, coordOfferingIds),
        )!,
        inArray(activities.status, statuses),
      );
      permissions = {
        canSeeDrafts: false,
        canSeeCancelled: statuses.includes("CANCELLED"),
      };
    } else {
      // "mine": own offerings show published + draft (+ cancelled on request);
      // coordinated offerings (read-only) show published (+ cancelled on request).
      const ownStatuses: CalendarStatus[] = statusFilter.length
        ? statusFilter
        : includeCancelled
          ? ["PUBLISHED", "DRAFT", "CANCELLED"]
          : ["PUBLISHED", "DRAFT"];
      const coordStatuses: CalendarStatus[] = (
        statusFilter.length
          ? statusFilter.filter((s) => s === "PUBLISHED" || (includeCancelled && s === "CANCELLED"))
          : includeCancelled
            ? ["PUBLISHED", "CANCELLED"]
            : ["PUBLISHED"]
      ) as CalendarStatus[];

      const coordOnly = coordOfferingIds.filter((id) => !ownOfferingIds.includes(id));
      const scopeConditions = [];
      if (ownOfferingIds.length > 0 && ownStatuses.length > 0) {
        scopeConditions.push(
          and(
            inArray(activities.offeringId, ownOfferingIds),
            inArray(activities.status, ownStatuses),
          )!,
        );
      }
      if (coordOnly.length > 0 && coordStatuses.length > 0) {
        scopeConditions.push(
          and(
            inArray(activities.offeringId, coordOnly),
            inArray(activities.status, coordStatuses),
          )!,
        );
      }
      if (scopeConditions.length === 0) {
        return { term, range: { from: range.from, to: range.to }, events: [], permissions };
      }
      baseConditions.push(or(...scopeConditions)!);
      permissions = {
        canSeeDrafts: ownStatuses.includes("DRAFT"),
        canSeeCancelled:
          ownStatuses.includes("CANCELLED") || coordStatuses.includes("CANCELLED"),
      };
    }
  }

  // 3. Query rows.
  const rows = await db
    .select({
      id: activities.id,
      offeringId: activities.offeringId,
      seriesId: activities.seriesId,
      type: activities.type,
      schedulingKind: activities.schedulingKind,
      title: activities.title,
      description: activities.description,
      location: activities.location,
      startAt: activities.startAt,
      endAt: activities.endAt,
      dueAt: activities.dueAt,
      estimatedHours: activities.estimatedHours,
      lecturerId: activities.lecturerId,
      lecturerName: users.fullName,
      status: activities.status,
      version: activities.version,
      createdBy: activities.createdBy,
      courseCode: courses.code,
      courseTitle: courses.title,
      section: courseOfferings.section,
      programmeId: programmes.id,
      programmeCode: programmes.code,
      programmeName: programmes.name,
      offeringTermId: courseOfferings.termId,
    })
    .from(activities)
    .innerJoin(courseOfferings, eq(courseOfferings.id, activities.offeringId))
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .innerJoin(programmes, eq(programmes.id, courses.programmeId))
    .leftJoin(users, eq(users.id, activities.lecturerId))
    .where(and(...baseConditions))
    .orderBy(asc(sql`coalesce(${activities.startAt}, ${activities.dueAt})`), asc(activities.id))
    .limit(5000);

  // 4. Latest RESCHEDULED history per activity.
  const rescheduleMap = new Map<
    string,
    {
      oldStartAt: Date | null;
      oldEndAt: Date | null;
      oldDueAt: Date | null;
      reason: string | null;
      changedAt: Date;
    }
  >();
  if (rows.length > 0) {
    const ids = rows.map((r) => r.id);
    const historyRows = await db
      .select({
        activityId: activityHistory.activityId,
        oldStartAt: activityHistory.oldStartAt,
        oldEndAt: activityHistory.oldEndAt,
        oldDueAt: activityHistory.oldDueAt,
        reason: activityHistory.reason,
        changedAt: activityHistory.changedAt,
      })
      .from(activityHistory)
      .where(
        and(
          inArray(activityHistory.activityId, ids),
          eq(activityHistory.action, "RESCHEDULED"),
        ),
      )
      .orderBy(asc(activityHistory.changedAt));
    for (const h of historyRows) rescheduleMap.set(h.activityId, h);
  }

  // 5. Permission hints for the UI (server still enforces on every action).
  const ownOfferingSet = new Set<string>();
  const coordSet = new Set<string>();
  if (actor.role === "LECTURER" || actor.role === "COORDINATOR") {
    for (const id of await getLecturerOfferingIds(actor.id)) ownOfferingSet.add(id);
    if (actor.role === "COORDINATOR") {
      const programmeIds = await getCoordinatedProgrammeIds(actor.id);
      for (const r of rows) {
        if (programmeIds.includes(r.programmeId)) coordSet.add(r.offeringId);
      }
    }
  }

  const events = rows.map((row) => {
    const isAdmin = actor.role === "ADMIN";
    const isOwn = ownOfferingSet.has(row.offeringId);
    const isCoord = coordSet.has(row.offeringId);
    const activeTerm = term!.isActive;
    const canManageDraft =
      row.status === "DRAFT" && (isAdmin || (isOwn && activeTerm));
    const canRescheduleOrCancel =
      row.status === "PUBLISHED" && (isAdmin || ((isOwn || isCoord) && activeTerm));
    const reschedule = rescheduleMap.get(row.id);

    return {
      id: row.id,
      offeringId: row.offeringId,
      seriesId: row.seriesId,
      type: row.type,
      typeLabel: ACTIVITY_TYPE_LABELS[row.type] ?? row.type,
      schedulingKind: row.schedulingKind,
      title: row.title,
      description: row.description,
      location: row.location,
      startAt: row.startAt,
      endAt: row.endAt,
      dueAt: row.dueAt,
      estimatedHours: row.estimatedHours,
      lecturerId: row.lecturerId,
      lecturerName: row.lecturerName,
      status: row.status,
      statusLabel: STATUS_LABELS[row.status] ?? row.status,
      courseCode: row.courseCode,
      courseTitle: row.courseTitle,
      section: row.section,
      programmeId: row.programmeId,
      programmeCode: row.programmeCode,
      programmeName: row.programmeName,
      termId: row.offeringTermId,
      version: row.version,
      isRescheduled: !!reschedule,
      rescheduledFrom: reschedule
        ? {
            oldStartAt: reschedule.oldStartAt,
            oldEndAt: reschedule.oldEndAt,
            oldDueAt: reschedule.oldDueAt,
            reason: reschedule.reason,
            changedAt: reschedule.changedAt,
          }
        : null,
      permissions: {
        canEdit: canManageDraft,
        canDelete: row.status === "DRAFT" && (isAdmin || row.createdBy === actor.id),
        canPublish: canManageDraft,
        canReschedule: canRescheduleOrCancel,
        canCancel: canRescheduleOrCancel,
      },
    };
  });

  return {
    term,
    range: { from: range.from.toISOString(), to: range.to.toISOString() },
    events,
    permissions,
    meta: { count: events.length },
  };
}
