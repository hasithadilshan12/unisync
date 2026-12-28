/**
 * Student conflict reports: submission with pair de-duplication, confirmations,
 * role-scoped visibility and the status workflow (FR-G, BR-19).
 * Reporter and confirmer identities are only ever returned to ADMIN.
 */
import "server-only";
import { and, asc, count, desc, eq, ilike, inArray, or } from "drizzle-orm";
import { db } from "@/db";
import {
  activities,
  conflictReportConfirmations,
  conflictReports,
  courseOfferings,
  courses,
  enrollments,
  offeringLecturers,
  programmes,
  terms,
  users,
} from "@/db/schema";
import { REPORT_STATUS_LABELS } from "@/lib/constants";
import { formatColomboDateRange, overlapMinutes } from "@/lib/time";
import type { SessionUser } from "@/server/auth/session";
import { getCoordinatedProgrammeIds } from "@/server/academic/scope";
import { writeAudit } from "@/server/audit";
import { ApiError } from "@/server/http";
import {
  getAdminIds,
  getCoordinatorIdsForProgrammes,
  getOfferingLecturerUserIds,
  insertNotifications,
  type NewNotification,
} from "@/server/notifications/service";
import type { DbClient } from "@/server/tx";

const ACTIVE_STATUSES = ["OPEN", "UNDER_REVIEW"] as const;
type ReportStatus = "OPEN" | "UNDER_REVIEW" | "RESOLVED" | "DISMISSED";

function isUniqueViolation(error: unknown): boolean {
  const e = error as { code?: string; cause?: { code?: string } };
  return e?.code === "23505" || e?.cause?.code === "23505";
}

export type ReportActivity = {
  id: string;
  title: string;
  type: string;
  status: string;
  startAt: Date | null;
  endAt: Date | null;
  offeringId: string;
  courseCode: string;
  courseTitle: string;
  section: string;
  programmeId: string;
  programmeCode: string;
  termId: string;
  termName: string;
  termIsActive: boolean;
};

async function loadReportActivities(
  ids: readonly string[],
  client: DbClient = db,
): Promise<Map<string, ReportActivity>> {
  const map = new Map<string, ReportActivity>();
  if (ids.length === 0) return map;
  const rows = await client
    .select({
      id: activities.id,
      title: activities.title,
      type: activities.type,
      status: activities.status,
      startAt: activities.startAt,
      endAt: activities.endAt,
      offeringId: activities.offeringId,
      courseCode: courses.code,
      courseTitle: courses.title,
      section: courseOfferings.section,
      programmeId: courses.programmeId,
      programmeCode: programmes.code,
      termId: courseOfferings.termId,
      termName: terms.name,
      termIsActive: terms.isActive,
    })
    .from(activities)
    .innerJoin(courseOfferings, eq(courseOfferings.id, activities.offeringId))
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .innerJoin(programmes, eq(programmes.id, courses.programmeId))
    .innerJoin(terms, eq(terms.id, courseOfferings.termId))
    .where(inArray(activities.id, [...new Set(ids)]));
  for (const row of rows) map.set(row.id, row);
  return map;
}

async function loadReportActivity(
  id: string,
  client: DbClient = db,
): Promise<ReportActivity | null> {
  const map = await loadReportActivities([id], client);
  return map.get(id) ?? null;
}

async function getStudentEnrolledOfferingIds(
  studentId: string,
  client: DbClient = db,
): Promise<string[]> {
  const rows = await client
    .select({ offeringId: enrollments.offeringId })
    .from(enrollments)
    .where(eq(enrollments.studentId, studentId));
  return rows.map((r) => r.offeringId);
}

/** Offering ids whose programme the coordinator coordinates. */
async function getCoordinatedOfferingIds(
  userId: string,
  client: DbClient = db,
): Promise<string[]> {
  const programmeIds = await getCoordinatedProgrammeIds(userId, client);
  if (programmeIds.length === 0) return [];
  const rows = await client
    .select({ id: courseOfferings.id })
    .from(courseOfferings)
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .where(inArray(courses.programmeId, programmeIds));
  return rows.map((r) => r.id);
}

async function getLecturerOfferingIdsSet(
  userId: string,
  client: DbClient = db,
): Promise<string[]> {
  const rows = await client
    .select({ offeringId: offeringLecturers.offeringId })
    .from(offeringLecturers)
    .where(eq(offeringLecturers.lecturerId, userId));
  return rows.map((r) => r.offeringId);
}

type ReportRow = typeof conflictReports.$inferSelect;

/** Offering ids through which the actor may see a report (null = all). */
async function getVisibleOfferingIds(
  actor: SessionUser,
  client: DbClient,
): Promise<string[] | null> {
  if (actor.role === "ADMIN") return null;
  if (actor.role === "STUDENT") return getStudentEnrolledOfferingIds(actor.id, client);
  if (actor.role === "LECTURER") return getLecturerOfferingIdsSet(actor.id, client);
  return getCoordinatedOfferingIds(actor.id, client);
}

async function confirmationsCount(
  reportId: string,
  client: DbClient,
): Promise<number> {
  const [row] = await client
    .select({ n: count() })
    .from(conflictReportConfirmations)
    .where(eq(conflictReportConfirmations.reportId, reportId));
  return Number(row?.n ?? 0);
}

async function hasStudentConfirmed(
  reportId: string,
  studentId: string,
  client: DbClient,
): Promise<boolean> {
  const rows = await client
    .select({ id: conflictReportConfirmations.id })
    .from(conflictReportConfirmations)
    .where(
      and(
        eq(conflictReportConfirmations.reportId, reportId),
        eq(conflictReportConfirmations.studentId, studentId),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

function summarizeActivity(a: ReportActivity | undefined) {
  if (!a) return null;
  return {
    id: a.id,
    title: a.title,
    type: a.type,
    status: a.status,
    startAt: a.startAt,
    endAt: a.endAt,
    offeringId: a.offeringId,
    courseCode: a.courseCode,
    courseTitle: a.courseTitle,
    section: a.section,
    programmeId: a.programmeId,
    termId: a.termId,
    termName: a.termName,
  };
}

export type ConflictReportListItem = Awaited<ReturnType<typeof listConflictReports>>["data"][number];
export type ConflictReportDetail = Awaited<ReturnType<typeof getConflictReport>>;

// ---------------------------------------------------------------------------
// Submit
// ---------------------------------------------------------------------------

async function validateReportPair(
  student: SessionUser,
  input: { activityAId: string; activityBId: string; description: string },
): Promise<{ low: ReportActivity; high: ReportActivity; description: string }> {
  const description = input.description.trim();
  if (description.length < 5 || description.length > 500) {
    throw new ApiError(422, "VALIDATION_ERROR", "Description must be between 5 and 500 characters.");
  }
  if (input.activityAId === input.activityBId) {
    throw new ApiError(422, "SAME_ACTIVITY", "Select two different sessions that overlap.");
  }
  const [a, b] = await Promise.all([
    loadReportActivity(input.activityAId),
    loadReportActivity(input.activityBId),
  ]);
  if (!a || !b) throw new ApiError(404, "NOT_FOUND", "One of the selected sessions was not found.");

  for (const act of [a, b]) {
    if (act.status !== "PUBLISHED" || !act.startAt || !act.endAt) {
      throw new ApiError(422, "REPORT_NOT_ALLOWED", "You can only report clashes between two published sessions.");
    }
  }
  if (a.termId !== b.termId) {
    throw new ApiError(422, "REPORT_NOT_ALLOWED", "Both sessions must belong to the same term.");
  }
  const overlap = overlapMinutes(a.startAt!, a.endAt!, b.startAt!, b.endAt!);
  if (overlap <= 0) {
    throw new ApiError(422, "NOT_OVERLAPPING", "These sessions do not overlap in time, so there is no clash to report.");
  }
  const enrolled = await getStudentEnrolledOfferingIds(student.id);
  const enrolledSet = new Set(enrolled);
  if (!enrolledSet.has(a.offeringId) || !enrolledSet.has(b.offeringId)) {
    throw new ApiError(422, "REPORT_NOT_ALLOWED", "You can only report clashes between sessions of courses you are enrolled in.");
  }
  const [low, high] = a.id < b.id ? [a, b] : [b, a];
  return { low, high, description };
}

async function dedupeIntoExisting(
  tx: DbClient,
  existing: ReportRow,
  student: SessionUser,
): Promise<{ confirmed: boolean }> {
  // The reporter is not a confirmation; their resubmission is a no-op.
  if (existing.reporterId === student.id) return { confirmed: false };
  const inserted = await tx
    .insert(conflictReportConfirmations)
    .values({ reportId: existing.id, studentId: student.id })
    .onConflictDoNothing()
    .returning({ id: conflictReportConfirmations.id });
  return { confirmed: inserted.length > 0 };
}

export async function submitConflictReport(
  student: SessionUser,
  input: { activityAId: string; activityBId: string; description: string },
) {
  if (student.role !== "STUDENT") {
    throw new ApiError(403, "FORBIDDEN", "Only students can submit conflict reports.");
  }
  const { low, high, description } = await validateReportPair(student, input);
  const now = new Date();

  let reportId: string;
  let deduplicated = false;
  let confirmed = false;

  try {
    const result = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(conflictReports)
        .where(
          and(
            eq(conflictReports.pairLowActivityId, low.id),
            eq(conflictReports.pairHighActivityId, high.id),
            inArray(conflictReports.status, [...ACTIVE_STATUSES]),
          ),
        )
        .limit(1)
        .for("update");

      if (existing) {
        const outcome = await dedupeIntoExisting(tx, existing, student);
        return { reportId: existing.id, deduplicated: true, confirmed: outcome.confirmed };
      }

      const [created] = await tx
        .insert(conflictReports)
        .values({
          pairLowActivityId: low.id,
          pairHighActivityId: high.id,
          reporterId: student.id,
          description,
          status: "OPEN",
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      if (!created) throw new ApiError(500, "INTERNAL_ERROR", "Could not create the report.");

      // Notify lecturers of both offerings, coordinators of affected
      // programmes and admins (FR-G5).
      const programmeIds = [
        ...new Set([low.programmeId, high.programmeId].filter(Boolean)),
      ];
      const [lowLecturers, highLecturers, coordinatorIds, adminIds] = await Promise.all([
        getOfferingLecturerUserIds(low.offeringId, tx),
        getOfferingLecturerUserIds(high.offeringId, tx),
        getCoordinatorIdsForProgrammes(programmeIds, tx),
        getAdminIds(tx),
      ]);
      const start = low.startAt! < high.startAt! ? low.startAt! : high.startAt!;
      const end = low.endAt! > high.endAt! ? low.endAt! : high.endAt!;
      const message =
        `A student reported a clash between "${low.title}" (${low.courseCode}) and "${high.title}" (${high.courseCode}) on ${formatColomboDateRange(start, end)}. ` +
        `Description: ${description}`;
      const rows: NewNotification[] = [];
      for (const userId of [...lowLecturers, ...highLecturers, ...coordinatorIds]) {
        rows.push({
          userId,
          type: "CONFLICT_REPORT_SUBMITTED",
          title: "New conflict report",
          message,
          link: "/reports",
          createdAt: now,
        });
      }
      for (const userId of adminIds) {
        rows.push({
          userId,
          type: "CONFLICT_REPORT_SUBMITTED",
          title: "New conflict report",
          message,
          link: "/admin/reports",
          createdAt: now,
        });
      }
      await insertNotifications(tx, rows, { excludeUserId: student.id });
      return { reportId: created.id, deduplicated: false, confirmed: false };
    });
    reportId = result.reportId;
    deduplicated = result.deduplicated;
    confirmed = result.confirmed;
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // Lost a race against a concurrent submission for the same pair: confirm
    // the now-existing active report instead (FR-G2, FR-G7).
    const outcome = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(conflictReports)
        .where(
          and(
            eq(conflictReports.pairLowActivityId, low.id),
            eq(conflictReports.pairHighActivityId, high.id),
            inArray(conflictReports.status, [...ACTIVE_STATUSES]),
          ),
        )
        .limit(1)
        .for("update");
      if (!existing) throw error;
      const res = await dedupeIntoExisting(tx, existing, student);
      return { reportId: existing.id, confirmed: res.confirmed };
    });
    reportId = outcome.reportId;
    deduplicated = true;
    confirmed = outcome.confirmed;
  }

  const detail = await getConflictReport(student, reportId);
  return { ...detail, deduplicated, confirmed };
}

// ---------------------------------------------------------------------------
// List / detail
// ---------------------------------------------------------------------------

export async function listConflictReports(
  actor: SessionUser,
  filters: {
    status?: string | null;
    termId?: string | null;
    page?: number;
    pageSize?: number;
    q?: string | null;
  } = {},
) {
  const page = Math.max(1, Math.floor(filters.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(filters.pageSize ?? 20)));

  let empty = false;
  const conditions = [];

  const visibleOfferingIds = await getVisibleOfferingIds(actor, db);
  if (visibleOfferingIds !== null) {
    if (visibleOfferingIds.length === 0) {
      empty = true;
    } else {
      const visibleActivityIds = db
        .select({ id: activities.id })
        .from(activities)
        .where(inArray(activities.offeringId, visibleOfferingIds));
      conditions.push(
        or(
          inArray(conflictReports.pairLowActivityId, visibleActivityIds),
          inArray(conflictReports.pairHighActivityId, visibleActivityIds),
        )!,
      );
    }
  }

  if (filters.termId) {
    const termActivityIds = db
      .select({ id: activities.id })
      .from(activities)
      .innerJoin(courseOfferings, eq(courseOfferings.id, activities.offeringId))
      .where(eq(courseOfferings.termId, filters.termId));
    conditions.push(inArray(conflictReports.pairLowActivityId, termActivityIds));
  }

  if (filters.status) {
    const statuses = filters.status
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter((s): s is ReportStatus =>
        ["OPEN", "UNDER_REVIEW", "RESOLVED", "DISMISSED"].includes(s),
      );
    if (statuses.length > 0) conditions.push(inArray(conflictReports.status, statuses));
  }

  if (filters.q && filters.q.trim()) {
    const pattern = `%${filters.q.trim().replace(/[%_\\]/g, "\\$&")}%`;
    conditions.push(ilike(conflictReports.description, pattern));
  }

  if (empty) {
    return { data: [], page, pageSize, total: 0 };
  }

  const where = conditions.length > 0 ? and(...conditions) : undefined;
  const [reports, [totalRow]] = await Promise.all([
    db
      .select()
      .from(conflictReports)
      .where(where)
      .orderBy(desc(conflictReports.createdAt), desc(conflictReports.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ n: count() }).from(conflictReports).where(where),
  ]);

  const activityIds = reports.flatMap((r) => [r.pairLowActivityId, r.pairHighActivityId]);
  const activityMap = await loadReportActivities(activityIds);

  const reportIds = reports.map((r) => r.id);
  const confirmationCounts = new Map<string, number>();
  const myConfirmations = new Set<string>();
  const reporters = new Map<string, { id: string; fullName: string; email: string; registrationNo: string | null }>();

  if (reportIds.length > 0) {
    const countRows = await db
      .select({ reportId: conflictReportConfirmations.reportId, n: count() })
      .from(conflictReportConfirmations)
      .where(inArray(conflictReportConfirmations.reportId, reportIds))
      .groupBy(conflictReportConfirmations.reportId);
    for (const row of countRows) confirmationCounts.set(row.reportId, Number(row.n));

    if (actor.role === "STUDENT") {
      const mine = await db
        .select({ reportId: conflictReportConfirmations.reportId })
        .from(conflictReportConfirmations)
        .where(
          and(
            eq(conflictReportConfirmations.studentId, actor.id),
            inArray(conflictReportConfirmations.reportId, reportIds),
          ),
        );
      for (const row of mine) myConfirmations.add(row.reportId);
    }

    if (actor.role === "ADMIN") {
      const reporterIds = [...new Set(reports.map((r) => r.reporterId))];
      const rows = await db
        .select({
          id: users.id,
          fullName: users.fullName,
          email: users.email,
          registrationNo: users.registrationNo,
        })
        .from(users)
        .where(inArray(users.id, reporterIds));
      for (const row of rows) reporters.set(row.id, row);
    }
  }

  let coordinatedIds: string[] | null = null;
  if (actor.role === "COORDINATOR") {
    coordinatedIds = await getCoordinatedProgrammeIds(actor.id, db);
  }

  return {
    data: reports.map((r) => {
      const low = activityMap.get(r.pairLowActivityId);
      const high = activityMap.get(r.pairHighActivityId);
      const canResolve =
        r.status === "OPEN" || r.status === "UNDER_REVIEW"
          ? actor.role === "ADMIN" ||
            (actor.role === "COORDINATOR" &&
              !!coordinatedIds &&
              ((low && coordinatedIds.includes(low.programmeId)) ||
                (high && coordinatedIds.includes(high.programmeId))))
          : false;
      return {
        id: r.id,
        description: r.description,
        status: r.status,
        statusLabel: REPORT_STATUS_LABELS[r.status] ?? r.status,
        resolutionNote: r.resolutionNote,
        resolvedAt: r.resolvedAt,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        activities: {
          low: summarizeActivity(low),
          high: summarizeActivity(high),
        },
        confirmationCount: confirmationCounts.get(r.id) ?? 0,
        canResolve,
        ...(actor.role === "STUDENT"
          ? {
              reportedByMe: r.reporterId === actor.id,
              confirmedByMe: myConfirmations.has(r.id),
            }
          : {}),
        ...(actor.role === "ADMIN"
          ? { reporter: reporters.get(r.reporterId) ?? null }
          : {}),
      };
    }),
    page,
    pageSize,
    total: Number(totalRow?.n ?? 0),
  };
}

/** Checks report visibility and returns the report with both activities. */
async function loadReportForViewer(
  actor: SessionUser,
  reportId: string,
  client: DbClient = db,
): Promise<{ report: ReportRow; low: ReportActivity; high: ReportActivity; isCoordinatorForReport: boolean }> {
  const [report] = await client
    .select()
    .from(conflictReports)
    .where(eq(conflictReports.id, reportId))
    .limit(1);
  if (!report) throw new ApiError(404, "NOT_FOUND", "Conflict report not found.");

  const activityMap = await loadReportActivities(
    [report.pairLowActivityId, report.pairHighActivityId],
    client,
  );
  const low = activityMap.get(report.pairLowActivityId);
  const high = activityMap.get(report.pairHighActivityId);
  if (!low || !high) throw new ApiError(404, "NOT_FOUND", "Conflict report not found.");

  if (actor.role === "ADMIN") {
    return { report, low, high, isCoordinatorForReport: false };
  }
  if (actor.role === "STUDENT") {
    const enrolled = new Set(await getStudentEnrolledOfferingIds(actor.id, client));
    if (!enrolled.has(low.offeringId) && !enrolled.has(high.offeringId)) {
      throw new ApiError(404, "NOT_FOUND", "Conflict report not found.");
    }
    return { report, low, high, isCoordinatorForReport: false };
  }
  if (actor.role === "LECTURER") {
    const own = new Set(await getLecturerOfferingIdsSet(actor.id, client));
    if (!own.has(low.offeringId) && !own.has(high.offeringId)) {
      throw new ApiError(404, "NOT_FOUND", "Conflict report not found.");
    }
    return { report, low, high, isCoordinatorForReport: false };
  }
  // COORDINATOR
  const programmeIds = new Set(await getCoordinatedProgrammeIds(actor.id, client));
  const inScope = programmeIds.has(low.programmeId) || programmeIds.has(high.programmeId);
  if (!inScope) throw new ApiError(404, "NOT_FOUND", "Conflict report not found.");
  return { report, low, high, isCoordinatorForReport: true };
}

export async function getConflictReport(actor: SessionUser, reportId: string) {
  const { report, low, high, isCoordinatorForReport } = await loadReportForViewer(
    actor,
    reportId,
    db,
  );

  const [confirmationCount, alreadyConfirmed] = await Promise.all([
    confirmationsCount(report.id, db),
    actor.role === "STUDENT"
      ? hasStudentConfirmed(report.id, actor.id, db)
      : Promise.resolve(false),
  ]);

  const isAdmin = actor.role === "ADMIN";
  const isActiveReport = report.status === "OPEN" || report.status === "UNDER_REVIEW";
  const reportedByMe = actor.role === "STUDENT" && report.reporterId === actor.id;

  let reporter: { id: string; fullName: string; email: string; registrationNo: string | null } | null = null;
  let confirmations:
    | { studentId: string; fullName: string; email: string; registrationNo: string | null; confirmedAt: Date }[]
    | null = null;

  if (isAdmin) {
    const ids = new Set<string>([report.reporterId]);
    const confRows = await db
      .select({
        studentId: conflictReportConfirmations.studentId,
        fullName: users.fullName,
        email: users.email,
        registrationNo: users.registrationNo,
        confirmedAt: conflictReportConfirmations.createdAt,
      })
      .from(conflictReportConfirmations)
      .innerJoin(users, eq(users.id, conflictReportConfirmations.studentId))
      .where(eq(conflictReportConfirmations.reportId, report.id))
      .orderBy(asc(conflictReportConfirmations.createdAt));
    for (const r of confRows) ids.add(r.studentId);
    const userRows = await db
      .select({
        id: users.id,
        fullName: users.fullName,
        email: users.email,
        registrationNo: users.registrationNo,
      })
      .from(users)
      .where(inArray(users.id, [...ids]));
    const userMap = new Map(userRows.map((u) => [u.id, u]));
    const rep = userMap.get(report.reporterId);
    reporter = rep ?? null;
    confirmations = confRows;
  }

  return {
    report: {
      id: report.id,
      description: report.description,
      status: report.status,
      statusLabel: REPORT_STATUS_LABELS[report.status] ?? report.status,
      resolutionNote: report.resolutionNote,
      resolvedAt: report.resolvedAt,
      createdAt: report.createdAt,
      updatedAt: report.updatedAt,
      confirmationCount,
    },
    activities: {
      low: summarizeActivity(low),
      high: summarizeActivity(high),
    },
    reporter,
    confirmations,
    viewer: {
      reportedByMe,
      confirmedByMe: alreadyConfirmed,
      canConfirm:
        actor.role === "STUDENT" &&
        isActiveReport &&
        !reportedByMe &&
        !alreadyConfirmed,
      canResolve:
        isActiveReport && (isAdmin || isCoordinatorForReport),
    },
  };
}

// ---------------------------------------------------------------------------
// Confirm and status workflow
// ---------------------------------------------------------------------------

export async function confirmConflictReport(student: SessionUser, reportId: string) {
  if (student.role !== "STUDENT") {
    throw new ApiError(403, "FORBIDDEN", "Only students can confirm conflict reports.");
  }
  return db.transaction(async (tx) => {
    const [report] = await tx
      .select()
      .from(conflictReports)
      .where(eq(conflictReports.id, reportId))
      .limit(1)
      .for("update");
    if (!report) throw new ApiError(404, "NOT_FOUND", "Conflict report not found.");

    const activityMap = await loadReportActivities(
      [report.pairLowActivityId, report.pairHighActivityId],
      tx,
    );
    const low = activityMap.get(report.pairLowActivityId);
    const high = activityMap.get(report.pairHighActivityId);
    if (!low || !high) throw new ApiError(404, "NOT_FOUND", "Conflict report not found.");

    const enrolled = new Set(await getStudentEnrolledOfferingIds(student.id, tx));
    if (!enrolled.has(low.offeringId) && !enrolled.has(high.offeringId)) {
      throw new ApiError(404, "NOT_FOUND", "Conflict report not found.");
    }
    if (report.status !== "OPEN" && report.status !== "UNDER_REVIEW") {
      throw new ApiError(409, "REPORT_CLOSED", "This report is closed and can no longer be confirmed.");
    }
    if (report.reporterId === student.id) {
      throw new ApiError(422, "OWN_REPORT", "You submitted this report, so no confirmation is needed.");
    }

    const inserted = await tx
      .insert(conflictReportConfirmations)
      .values({ reportId: report.id, studentId: student.id })
      .onConflictDoNothing()
      .returning({ id: conflictReportConfirmations.id });
    if (inserted.length === 0) {
      throw new ApiError(409, "ALREADY_CONFIRMED", "You have already confirmed this report.");
    }
    const count = await confirmationsCount(report.id, tx);
    return { ok: true, reportId: report.id, confirmationCount: count };
  });
}

export async function updateConflictReportStatus(
  actor: SessionUser,
  reportId: string,
  input: { status: "UNDER_REVIEW" | "RESOLVED" | "DISMISSED"; resolutionNote?: string | null },
) {
  if (actor.role !== "ADMIN" && actor.role !== "COORDINATOR") {
    throw new ApiError(403, "FORBIDDEN", "Only administrators and coordinators can update conflict reports.");
  }
  const now = new Date();

  await db.transaction(async (tx) => {
    const { report, low, high, isCoordinatorForReport } = await loadReportForViewer(
      actor,
      reportId,
      tx,
    );
    if (actor.role === "COORDINATOR" && !isCoordinatorForReport) {
      throw new ApiError(403, "FORBIDDEN", "This report is outside the programmes you coordinate.");
    }
    const [locked] = await tx
      .select()
      .from(conflictReports)
      .where(eq(conflictReports.id, report.id))
      .limit(1)
      .for("update");
    if (!locked) throw new ApiError(404, "NOT_FOUND", "Conflict report not found.");

    const next = input.status;
    const from = locked.status;
    const allowed =
      (from === "OPEN" && (next === "UNDER_REVIEW" || next === "RESOLVED" || next === "DISMISSED")) ||
      (from === "UNDER_REVIEW" && (next === "RESOLVED" || next === "DISMISSED"));
    if (!allowed) {
      throw new ApiError(
        409,
        "INVALID_TRANSITION",
        from === "RESOLVED" || from === "DISMISSED"
          ? "Resolved or dismissed reports cannot be changed."
          : `A report that is ${REPORT_STATUS_LABELS[from]?.toLowerCase() ?? from} cannot be changed to ${REPORT_STATUS_LABELS[next]?.toLowerCase() ?? next}.`,
      );
    }

    const terminal = next === "RESOLVED" || next === "DISMISSED";
    const note = input.resolutionNote?.trim() ?? "";
    if (terminal && (note.length < 3 || note.length > 500)) {
      throw new ApiError(
        422,
        "VALIDATION_ERROR",
        "A resolution note (3–500 characters) is required to resolve or dismiss a report.",
        { resolutionNote: ["A resolution note (3–500 characters) is required."] },
      );
    }

    await tx
      .update(conflictReports)
      .set({
        status: next,
        resolutionNote: terminal ? note : null,
        resolvedBy: terminal ? actor.id : null,
        resolvedAt: terminal ? now : null,
        updatedAt: now,
      })
      .where(eq(conflictReports.id, locked.id));

    await writeAudit({
      userId: actor.id,
      action: "REPORT_STATUS_CHANGED",
      entityType: "conflict_report",
      entityId: locked.id,
      details: { from, to: next },
    });

    // Notify the reporter and all confirming students (FR-G5, FR-I2).
    const confRows = await tx
      .select({ studentId: conflictReportConfirmations.studentId })
      .from(conflictReportConfirmations)
      .where(eq(conflictReportConfirmations.reportId, locked.id));
    const recipients = new Set<string>([locked.reporterId, ...confRows.map((r) => r.studentId)]);
    const label = (REPORT_STATUS_LABELS[next] ?? next).toLowerCase();
    const message =
      `Your conflict report about "${low.title}" (${low.courseCode}) and "${high.title}" (${high.courseCode}) is now ${label}.` +
      (terminal ? ` Resolution note: ${note}` : "");
    const rows: NewNotification[] = [...recipients].map((userId) => ({
      userId,
      type: "CONFLICT_REPORT_UPDATED",
      title: `Conflict report ${label}`,
      message,
      link: "/reports",
      createdAt: now,
    }));
    await insertNotifications(tx, rows, { excludeUserId: actor.id });
  });

  return getConflictReport(actor, reportId);
}
