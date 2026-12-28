/**
 * Role-adaptive dashboard data (FR-K1, FR-D8).
 *  - STUDENT: next 7 days, current workload level, open reports, enrolled offerings.
 *  - LECTURER/COORDINATOR: own offerings summary, pending drafts, clash summary,
 *    workload hotspots, open reports, coordinator programmes.
 *  - ADMIN: global term snapshot.
 */
import "server-only";
import { and, asc, count, desc, eq, gte, inArray, lt, or, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  activities,
  auditLogs,
  conflictOverrides,
  conflictReports,
  courseOfferings,
  courses,
  enrollments,
  notifications,
  programmeCoordinators,
  programmes,
  terms,
  users,
} from "@/db/schema";
import { ACTIVITY_TYPE_LABELS, STATUS_LABELS } from "@/lib/constants";
import { formatColomboDateRange, formatColomboDateTime } from "@/lib/time";
import type { SessionUser } from "@/server/auth/session";
import { getCoordinatedProgrammeIds } from "@/server/academic/scope";
import { resolveTermOrActive, findClashPairs, listOverrides } from "@/server/admin/service";
import { listConflictReports } from "@/server/reports/service";
import { getMyWorkload, getWorkloadOverview } from "@/server/workload/service";

const DAY_MS = 24 * 60 * 60 * 1000;

export async function getUnreadNotificationCount(userId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), eq(notifications.isRead, false)));
  return Number(row?.n ?? 0);
}

async function getUpcomingSevenDays(offeringIds: string[], termId: string | null) {
  if (offeringIds.length === 0) return [];
  const now = new Date();
  const end = new Date(now.getTime() + 7 * DAY_MS);
  const conditions = [
    inArray(activities.offeringId, offeringIds),
    eq(activities.status, "PUBLISHED"),
    or(
      and(
        eq(activities.schedulingKind, "SESSION"),
        gte(activities.startAt, now),
        lt(activities.startAt, end),
      ),
      and(
        eq(activities.schedulingKind, "DEADLINE"),
        gte(activities.dueAt, now),
        lt(activities.dueAt, end),
      ),
    )!,
  ];
  if (termId) conditions.push(eq(courseOfferings.termId, termId));

  const rows = await db
    .select({
      id: activities.id,
      offeringId: activities.offeringId,
      type: activities.type,
      schedulingKind: activities.schedulingKind,
      title: activities.title,
      location: activities.location,
      startAt: activities.startAt,
      endAt: activities.endAt,
      dueAt: activities.dueAt,
      estimatedHours: activities.estimatedHours,
      status: activities.status,
      courseCode: courses.code,
      courseTitle: courses.title,
      section: courseOfferings.section,
      lecturerName: users.fullName,
    })
    .from(activities)
    .innerJoin(courseOfferings, eq(courseOfferings.id, activities.offeringId))
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .leftJoin(users, eq(users.id, activities.lecturerId))
    .where(and(...conditions))
    .orderBy(asc(sql`coalesce(${activities.startAt}, ${activities.dueAt})`), asc(activities.id))
    .limit(50);

  return rows.map((r) => ({
    id: r.id,
    offeringId: r.offeringId,
    type: r.type,
    typeLabel: ACTIVITY_TYPE_LABELS[r.type] ?? r.type,
    schedulingKind: r.schedulingKind,
    title: r.title,
    location: r.location,
    startAt: r.startAt,
    endAt: r.endAt,
    dueAt: r.dueAt,
    estimatedHours: r.estimatedHours,
    status: r.status,
    statusLabel: STATUS_LABELS[r.status] ?? r.status,
    courseCode: r.courseCode,
    courseTitle: r.courseTitle,
    section: r.section,
    lecturerName: r.lecturerName,
    whenLabel: r.schedulingKind === "SESSION" && r.startAt && r.endAt
      ? formatColomboDateRange(r.startAt, r.endAt)
      : r.dueAt
        ? `Due ${formatColomboDateTime(r.dueAt)}`
        : "",
  }));
}

export async function getDashboard(actor: SessionUser, termId?: string | null) {
  const term = await resolveTermOrActive(termId);
  const unread = await getUnreadNotificationCount(actor.id);
  const now = new Date();

  // -------------------------------------------------------------------------
  // STUDENT
  // -------------------------------------------------------------------------
  if (actor.role === "STUDENT") {
    const enrolled = await db
      .select({
        offeringId: courseOfferings.id,
        courseCode: courses.code,
        courseTitle: courses.title,
        section: courseOfferings.section,
        termId: courseOfferings.termId,
        termName: terms.name,
        lecturerNames: sql<string>`coalesce((select string_agg(u.full_name, ', ' order by u.full_name) from offering_lecturers ol join users u on u.id = ol.lecturer_id where ol.offering_id = ${courseOfferings.id}), '')`,
      })
      .from(enrollments)
      .innerJoin(courseOfferings, eq(courseOfferings.id, enrollments.offeringId))
      .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
      .innerJoin(terms, eq(terms.id, courseOfferings.termId))
      .where(
        and(eq(enrollments.studentId, actor.id), term ? eq(courseOfferings.termId, term.id) : undefined),
      )
      .orderBy(asc(courses.code));
    const offeringIds = enrolled.map((e) => e.offeringId);
    const upcoming = await getUpcomingSevenDays(offeringIds, term?.id ?? null);

    const workload = await getMyWorkload(actor, term?.id ?? null);
    const reports = await listConflictReports(actor, {
      status: "OPEN,UNDER_REVIEW",
      termId: term?.id ?? null,
      pageSize: 10,
    });

    const nextDeadlines = workload.deadlines.filter(
      (d) => new Date(d.dueAt).getTime() >= now.getTime(),
    ).slice(0, 5);

    return {
      role: actor.role,
      term,
      unreadNotifications: unread,
      student: {
        enrolledOfferings: enrolled,
        upcoming,
        currentWorkload: workload.current,
        workloadRules: workload.rules,
        currentWeek: workload.weeks.find((w) => workload.today >= w.weekStart && workload.today <= w.weekEnd) ?? null,
        nextDeadlines,
        openReports: reports.data,
        openReportCount: reports.total,
      },
    };
  }

  // -------------------------------------------------------------------------
  // ADMIN
  // -------------------------------------------------------------------------
  if (actor.role === "ADMIN") {
    if (!term) {
      return {
        role: actor.role,
        term: null,
        unreadNotifications: unread,
        admin: {
          counts: {
            programmes: 0,
            courses: 0,
            offerings: 0,
            students: 0,
            lecturers: 0,
            coordinators: 0,
            publishedSessions: 0,
            upcomingDeadlines: 0,
            drafts: 0,
            clashPairs: 0,
            overrides: 0,
            openReports: 0,
          },
          clashSummary: { total: 0, studentPairs: 0, lecturerPairs: 0 },
          clashes: [],
          recentOverrides: [],
          openReports: [],
          workload: null,
          recentAudit: [],
          activeTermMissing: true,
        },
      };
    }

    const [
      programmeCount,
      courseCount,
      offeringCount,
      studentCount,
      lecturerCount,
      coordinatorCount,
      publishedSessionCount,
      upcomingDeadlineCount,
      draftCount,
      overrideCount,
      openReportCount,
      clashSummary,
      openReports,
      recentAudit,
      activeCoordinatorCount,
    ] = await Promise.all([
      db.select({ n: count() }).from(programmes).where(eq(programmes.isActive, true)),
      db.select({ n: count() }).from(courses).where(eq(courses.isActive, true)),
      db
        .select({ n: count() })
        .from(courseOfferings)
        .where(eq(courseOfferings.termId, term.id)),
      db
        .select({ n: count() })
        .from(users)
        .where(and(eq(users.role, "STUDENT"), eq(users.isActive, true))),
      db
        .select({ n: count() })
        .from(users)
        .where(and(inArray(users.role, ["LECTURER", "COORDINATOR"]), eq(users.isActive, true))),
      db
        .select({ n: count() })
        .from(programmeCoordinators)
        .innerJoin(users, eq(users.id, programmeCoordinators.userId))
        .where(and(eq(users.isActive, true), eq(users.role, "COORDINATOR"))),
      db
        .select({ n: count() })
        .from(activities)
        .innerJoin(courseOfferings, eq(courseOfferings.id, activities.offeringId))
        .where(
          and(
            eq(courseOfferings.termId, term.id),
            eq(activities.status, "PUBLISHED"),
            eq(activities.schedulingKind, "SESSION"),
          ),
        ),
      db
        .select({ n: count() })
        .from(activities)
        .innerJoin(courseOfferings, eq(courseOfferings.id, activities.offeringId))
        .where(
          and(
            eq(courseOfferings.termId, term.id),
            eq(activities.status, "PUBLISHED"),
            eq(activities.schedulingKind, "DEADLINE"),
            gte(activities.dueAt, now),
          ),
        ),
      db
        .select({ n: count() })
        .from(activities)
        .innerJoin(courseOfferings, eq(courseOfferings.id, activities.offeringId))
        .where(and(eq(courseOfferings.termId, term.id), eq(activities.status, "DRAFT"))),
      db
        .select({ n: count() })
        .from(conflictOverrides)
        .innerJoin(activities, eq(activities.id, conflictOverrides.activityId))
        .innerJoin(courseOfferings, eq(courseOfferings.id, activities.offeringId))
        .where(eq(courseOfferings.termId, term.id)),
      db
        .select({ n: count() })
        .from(conflictReports)
        .where(inArray(conflictReports.status, ["OPEN", "UNDER_REVIEW"])),
      findClashPairs(term.id),
      listConflictReports(actor, {
        status: "OPEN,UNDER_REVIEW",
        termId: term.id,
        pageSize: 5,
      }),
      db
        .select({
          id: auditLogs.id,
          action: auditLogs.action,
          entityType: auditLogs.entityType,
          entityId: auditLogs.entityId,
          createdAt: auditLogs.createdAt,
          userName: users.fullName,
        })
        .from(auditLogs)
        .leftJoin(users, eq(users.id, auditLogs.userId))
        .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
        .limit(6),
      db
        .select({ n: count() })
        .from(users)
        .where(and(eq(users.role, "COORDINATOR"), eq(users.isActive, true))),
    ]);

    const overview = await getWorkloadOverview(actor, { termId: term.id });
    const overrides = await listOverrides(actor, { termId: term.id, pageSize: 5 });

    const n = (rows: { n: unknown }[]) => Number(rows[0]?.n ?? 0);

    return {
      role: actor.role,
      term,
      unreadNotifications: unread,
      admin: {
        counts: {
          programmes: n(programmeCount),
          courses: n(courseCount),
          offerings: n(offeringCount),
          students: n(studentCount),
          lecturers: n(lecturerCount),
          coordinators: n(activeCoordinatorCount),
          coordinatorMappings: n(coordinatorCount),
          publishedSessions: n(publishedSessionCount),
          upcomingDeadlines: n(upcomingDeadlineCount),
          drafts: n(draftCount),
          overrides: n(overrideCount),
          openReports: n(openReportCount),
          clashPairs: clashSummary.total,
        },
        clashSummary: {
          total: clashSummary.total,
          studentPairs: clashSummary.studentPairs,
          lecturerPairs: clashSummary.lecturerPairs,
        },
        clashes: clashSummary.pairs.slice(0, 5).map((p) => ({
          ...p,
          affectedStudents: [],
        })),
        recentOverrides: overrides.data.slice(0, 5),
        openReports: openReports.data,
        workload: {
          summary: overview.summary,
          hotWeeks: overview.weeks
            .filter((w) => w.maxLevel !== "OK")
            .slice(0, 6)
            .map((w) => ({
              weekStart: w.weekStart,
              weekEnd: w.weekEnd,
              maxLevel: w.maxLevel,
              deadlineCount: w.deadlineCount,
              effortHours: w.effortHours,
              cellCount: w.cellCount,
            })),
          hotspots: overview.hotspots.slice(0, 5),
        },
        recentAudit,
        activeTermMissing: false,
      },
    };
  }

  // -------------------------------------------------------------------------
  // LECTURER / COORDINATOR
  // -------------------------------------------------------------------------
  const coordinatedProgrammeIds =
    actor.role === "COORDINATOR" ? await getCoordinatedProgrammeIds(actor.id) : [];

  const offeringRows = term
    ? await db
        .select({
          id: courseOfferings.id,
          courseCode: courses.code,
          courseTitle: courses.title,
          section: courseOfferings.section,
          programmeId: programmes.id,
          programmeCode: programmes.code,
          programmeName: programmes.name,
          isOwn: sql<boolean>`exists (select 1 from offering_lecturers ol where ol.offering_id = ${courseOfferings.id} and ol.lecturer_id = ${actor.id})`,
        })
        .from(courseOfferings)
        .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
        .innerJoin(programmes, eq(programmes.id, courses.programmeId))
        .where(eq(courseOfferings.termId, term.id))
        .orderBy(asc(courses.code), asc(courseOfferings.section))
    : [];

  const visibleOfferings = offeringRows.filter(
    (o) =>
      o.isOwn ||
      (actor.role === "COORDINATOR" && coordinatedProgrammeIds.includes(o.programmeId)),
  );
  const visibleOfferingIds = visibleOfferings.map((o) => o.id);
  const ownOfferingIds = visibleOfferings.filter((o) => o.isOwn).map((o) => o.id);

  const activityCounts = visibleOfferingIds.length
    ? await db
        .select({
          offeringId: activities.offeringId,
          status: activities.status,
          n: count(),
        })
        .from(activities)
        .where(inArray(activities.offeringId, visibleOfferingIds))
        .groupBy(activities.offeringId, activities.status)
    : [];
  const studentCounts = visibleOfferingIds.length
    ? await db
        .select({ offeringId: enrollments.offeringId, n: count() })
        .from(enrollments)
        .where(inArray(enrollments.offeringId, visibleOfferingIds))
        .groupBy(enrollments.offeringId)
    : [];

  const countKey = (offeringId: string, status: string) =>
    activityCounts.find((c) => c.offeringId === offeringId && c.status === status)?.n ?? 0;

  const upcoming = await getUpcomingSevenDays(visibleOfferingIds, term?.id ?? null);

  const reports = await listConflictReports(actor, {
    status: "OPEN,UNDER_REVIEW",
    termId: term?.id ?? null,
    pageSize: 5,
  });

  let clashes: Awaited<ReturnType<typeof findClashPairs>> = {
    pairs: [],
    total: 0,
    studentPairs: 0,
    lecturerPairs: 0,
  };
  let overview: Awaited<ReturnType<typeof getWorkloadOverview>> | null = null;
  let coordinatedProgrammes: { id: string; code: string; name: string }[] = [];

  if (term) {
    if (actor.role === "COORDINATOR" && coordinatedProgrammeIds.length > 0) {
      clashes = await findClashPairs(term.id, { programmeIds: coordinatedProgrammeIds });
      coordinatedProgrammes = await db
        .select({ id: programmes.id, code: programmes.code, name: programmes.name })
        .from(programmes)
        .where(inArray(programmes.id, coordinatedProgrammeIds))
        .orderBy(asc(programmes.code));
    } else {
      // Lecturer: clashes involving own offerings only.
      const allPairs = await findClashPairs(term.id);
      const own = new Set(ownOfferingIds);
      const pairs = allPairs.pairs.filter((p) => own.has(p.a.offeringId) || own.has(p.b.offeringId));
      clashes = {
        pairs,
        total: pairs.length,
        studentPairs: pairs.filter((p) => p.kind === "STUDENT" || p.kind === "BOTH").length,
        lecturerPairs: pairs.filter((p) => p.kind === "LECTURER" || p.kind === "BOTH").length,
      };
    }
    overview = await getWorkloadOverview(actor, { termId: term.id });
  }

  const ownDrafts = visibleOfferings
    .filter((o) => o.isOwn)
    .reduce((sum, o) => sum + Number(countKey(o.id, "DRAFT")), 0);
  const publishedCount = visibleOfferings.reduce(
    (sum, o) => sum + Number(countKey(o.id, "PUBLISHED")),
    0,
  );

  return {
    role: actor.role,
    term,
    unreadNotifications: unread,
    staff: {
      coordinatedProgrammes,
      offerings: visibleOfferings.map((o) => ({
        id: o.id,
        courseCode: o.courseCode,
        courseTitle: o.courseTitle,
        section: o.section,
        programmeId: o.programmeId,
        programmeCode: o.programmeCode,
        programmeName: o.programmeName,
        isOwn: o.isOwn,
        isCoordinatorScoped:
          !o.isOwn && actor.role === "COORDINATOR" && coordinatedProgrammeIds.includes(o.programmeId),
        counts: {
          draft: Number(countKey(o.id, "DRAFT")),
          published: Number(countKey(o.id, "PUBLISHED")),
          cancelled: Number(countKey(o.id, "CANCELLED")),
          students: Number(studentCounts.find((s) => s.offeringId === o.id)?.n ?? 0),
        },
      })),
      totals: {
        offerings: visibleOfferings.length,
        ownOfferings: ownOfferingIds.length,
        published: Number(publishedCount),
        drafts: Number(ownDrafts),
        clashPairs: clashes.total,
        studentPairs: clashes.studentPairs,
        lecturerPairs: clashes.lecturerPairs,
        openReports: reports.total,
      },
      upcoming,
      clashes: clashes.pairs.slice(0, 5),
      openReports: reports.data,
      workload: overview
        ? {
            summary: overview.summary,
            hotWeeks: overview.weeks
              .filter((w) => w.maxLevel !== "OK")
              .slice(0, 6)
              .map((w) => ({
                weekStart: w.weekStart,
                weekEnd: w.weekEnd,
                maxLevel: w.maxLevel,
                deadlineCount: w.deadlineCount,
                effortHours: w.effortHours,
                cellCount: w.cellCount,
              })),
            hotspots: overview.hotspots.slice(0, 5),
          }
        : null,
    },
  };
}
