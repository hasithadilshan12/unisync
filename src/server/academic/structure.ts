/**
 * Academic structure administration: programmes, terms, courses, offerings,
 * lecturers, coordinators and enrolments (FR-B1..B8, FR-B11, FR-K2).
 * All write functions require ADMIN (enforced here, not only in the UI).
 */
import "server-only";
import { and, asc, count, desc, eq, ilike, inArray, or } from "drizzle-orm";
import { db } from "@/db";
import {
  activities,
  courseOfferings,
  courses,
  enrollments,
  offeringLecturers,
  programmeCoordinators,
  programmes,
  terms,
  users,
  workloadSettings,
} from "@/db/schema";
import { ROLE_LABELS } from "@/lib/constants";
import type {
  courseCreateSchema,
  courseUpdateSchema,
  offeringCreateSchema,
  offeringUpdateSchema,
  programmeCreateSchema,
  programmeUpdateSchema,
  termCreateSchema,
  termUpdateSchema,
} from "@/lib/admin-schemas";
import type { z } from "zod";
import {
  getCoordinatedProgrammeIds,
  getLecturerOfferingIds,
  getOfferingAccess,
} from "@/server/academic/scope";
import { writeAudit } from "@/server/audit";
import { requireRole } from "@/server/auth/guards";
import type { SessionUser } from "@/server/auth/session";
import { isUniqueViolation } from "@/server/db-errors";
import { ApiError } from "@/server/http";
import type { DbClient } from "@/server/tx";

function requireAdmin(user: SessionUser): void {
  requireRole(user, "ADMIN");
}

function duplicate(message: string): ApiError {
  return new ApiError(409, "DUPLICATE", message);
}

function notFound(what: string): ApiError {
  return new ApiError(404, "NOT_FOUND", `${what} not found.`);
}

// ---------------------------------------------------------------------------
// Programmes
// ---------------------------------------------------------------------------

export async function listProgrammes(includeInactive = true) {
  const rows = await db
    .select()
    .from(programmes)
    .where(includeInactive ? undefined : eq(programmes.isActive, true))
    .orderBy(asc(programmes.code));

  const [courseCounts, coordinatorRows] = await Promise.all([
    db
      .select({ programmeId: courses.programmeId, n: count() })
      .from(courses)
      .groupBy(courses.programmeId),
    db
      .select({
        programmeId: programmeCoordinators.programmeId,
        userId: programmeCoordinators.userId,
        fullName: users.fullName,
        email: users.email,
      })
      .from(programmeCoordinators)
      .innerJoin(users, eq(users.id, programmeCoordinators.userId)),
  ]);
  const courseCountMap = new Map(courseCounts.map((c) => [c.programmeId, Number(c.n)]));
  const coordMap = new Map<string, { id: string; fullName: string; email: string }[]>();
  for (const row of coordinatorRows) {
    const list = coordMap.get(row.programmeId) ?? [];
    list.push({ id: row.userId, fullName: row.fullName, email: row.email });
    coordMap.set(row.programmeId, list);
  }
  return {
    data: rows.map((p) => ({
      ...p,
      courseCount: courseCountMap.get(p.id) ?? 0,
      coordinators: coordMap.get(p.id) ?? [],
    })),
  };
}

export async function createProgramme(
  actor: SessionUser,
  input: z.infer<typeof programmeCreateSchema>,
) {
  requireAdmin(actor);
  const [existing] = await db
    .select({ id: programmes.id })
    .from(programmes)
    .where(eq(programmes.code, input.code))
    .limit(1);
  if (existing) throw duplicate("A programme with this code already exists.");
  try {
    const [created] = await db
      .insert(programmes)
      .values({ code: input.code, name: input.name })
      .returning();
    await writeAudit({
      userId: actor.id,
      action: "PROGRAMME_CREATED",
      entityType: "programme",
      entityId: created!.id,
      details: { code: created!.code, name: created!.name },
    });
    return { programme: created };
  } catch (error) {
    if (isUniqueViolation(error)) throw duplicate("A programme with this code already exists.");
    throw error;
  }
}

export async function updateProgramme(
  actor: SessionUser,
  id: string,
  input: z.infer<typeof programmeUpdateSchema>,
) {
  requireAdmin(actor);
  const [existing] = await db.select().from(programmes).where(eq(programmes.id, id)).limit(1);
  if (!existing) throw notFound("Programme");
  if (input.code && input.code !== existing.code) {
    const [clash] = await db
      .select({ id: programmes.id })
      .from(programmes)
      .where(eq(programmes.code, input.code))
      .limit(1);
    if (clash) throw duplicate("A programme with this code already exists.");
  }
  try {
    const [updated] = await db
      .update(programmes)
      .set({
        code: input.code ?? existing.code,
        name: input.name ?? existing.name,
        isActive: input.isActive ?? existing.isActive,
        updatedAt: new Date(),
      })
      .where(eq(programmes.id, id))
      .returning();
    await writeAudit({
      userId: actor.id,
      action: "PROGRAMME_UPDATED",
      entityType: "programme",
      entityId: id,
      details: { code: updated!.code, isActive: updated!.isActive },
    });
    return { programme: updated };
  } catch (error) {
    if (isUniqueViolation(error)) throw duplicate("A programme with this code already exists.");
    throw error;
  }
}

export async function deactivateProgramme(actor: SessionUser, id: string) {
  requireAdmin(actor);
  const [updated] = await db
    .update(programmes)
    .set({ isActive: false, updatedAt: new Date() })
    .where(eq(programmes.id, id))
    .returning();
  if (!updated) throw notFound("Programme");
  await writeAudit({
    userId: actor.id,
    action: "PROGRAMME_DEACTIVATED",
    entityType: "programme",
    entityId: id,
  });
  return { programme: updated };
}

// ---------------------------------------------------------------------------
// Terms
// ---------------------------------------------------------------------------

export async function listTerms() {
  const rows = await db.select().from(terms).orderBy(desc(terms.startDate));
  const counts = await db
    .select({ termId: courseOfferings.termId, n: count() })
    .from(courseOfferings)
    .groupBy(courseOfferings.termId);
  const countMap = new Map(counts.map((c) => [c.termId, Number(c.n)]));
  return {
    data: rows.map((t) => ({ ...t, offeringCount: countMap.get(t.id) ?? 0 })),
  };
}

export async function createTerm(
  actor: SessionUser,
  input: z.infer<typeof termCreateSchema>,
) {
  requireAdmin(actor);
  if (input.endDate <= input.startDate) {
    throw new ApiError(422, "INVALID_DATES", "End date must be after the start date.", {
      endDate: ["End date must be after the start date."],
    });
  }
  const [existing] = await db
    .select({ id: terms.id })
    .from(terms)
    .where(eq(terms.name, input.name))
    .limit(1);
  if (existing) throw duplicate("A term with this name already exists.");
  try {
    const term = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(terms)
        .values({
          name: input.name,
          startDate: input.startDate,
          endDate: input.endDate,
          isActive: false,
        })
        .returning();
      // Default workload settings are created together with the term (FR-K2).
      await tx.insert(workloadSettings).values({ termId: created!.id, updatedBy: actor.id });
      await writeAudit({
        userId: actor.id,
        action: "TERM_CREATED",
        entityType: "term",
        entityId: created!.id,
        details: { name: created!.name, startDate: created!.startDate, endDate: created!.endDate },
      });
      return created!;
    });
    return { term };
  } catch (error) {
    if (isUniqueViolation(error)) throw duplicate("A term with this name already exists.");
    throw error;
  }
}

export async function updateTerm(
  actor: SessionUser,
  id: string,
  input: z.infer<typeof termUpdateSchema>,
) {
  requireAdmin(actor);
  const [existing] = await db.select().from(terms).where(eq(terms.id, id)).limit(1);
  if (!existing) throw notFound("Term");
  const startDate = input.startDate ?? existing.startDate;
  const endDate = input.endDate ?? existing.endDate;
  const name = input.name ?? existing.name;
  if (endDate <= startDate) {
    throw new ApiError(422, "INVALID_DATES", "End date must be after the start date.", {
      endDate: ["End date must be after the start date."],
    });
  }
  if (name !== existing.name) {
    const [clash] = await db
      .select({ id: terms.id })
      .from(terms)
      .where(eq(terms.name, name))
      .limit(1);
    if (clash) throw duplicate("A term with this name already exists.");
  }
  try {
    const [updated] = await db
      .update(terms)
      .set({ name, startDate, endDate, updatedAt: new Date() })
      .where(eq(terms.id, id))
      .returning();
    await writeAudit({
      userId: actor.id,
      action: "TERM_UPDATED",
      entityType: "term",
      entityId: id,
      details: { name, startDate, endDate },
    });
    return { term: updated };
  } catch (error) {
    if (isUniqueViolation(error)) throw duplicate("A term with this name already exists.");
    throw error;
  }
}

export async function activateTerm(actor: SessionUser, id: string) {
  requireAdmin(actor);
  const term = await db.transaction(async (tx) => {
    const [target] = await tx.select().from(terms).where(eq(terms.id, id)).limit(1).for("update");
    if (!target) throw notFound("Term");
    const now = new Date();
    await tx
      .update(terms)
      .set({ isActive: false, updatedAt: now })
      .where(eq(terms.isActive, true));
    const [updated] = await tx
      .update(terms)
      .set({ isActive: true, updatedAt: now })
      .where(eq(terms.id, id))
      .returning();
    await writeAudit({
      userId: actor.id,
      action: "TERM_ACTIVATED",
      entityType: "term",
      entityId: id,
      details: { name: target.name },
    });
    return updated!;
  });
  return { term };
}

// ---------------------------------------------------------------------------
// Courses
// ---------------------------------------------------------------------------

export async function listCourses(filters: { programmeId?: string | null; q?: string | null } = {}) {
  const conditions = [];
  if (filters.programmeId) conditions.push(eq(courses.programmeId, filters.programmeId));
  if (filters.q && filters.q.trim()) {
    const pattern = `%${filters.q.trim().replace(/[%_\\]/g, "\\$&")}%`;
    conditions.push(or(ilike(courses.code, pattern), ilike(courses.title, pattern))!);
  }
  const rows = await db
    .select({
      id: courses.id,
      programmeId: courses.programmeId,
      code: courses.code,
      title: courses.title,
      credits: courses.credits,
      isActive: courses.isActive,
      createdAt: courses.createdAt,
      updatedAt: courses.updatedAt,
      programmeCode: programmes.code,
      programmeName: programmes.name,
    })
    .from(courses)
    .innerJoin(programmes, eq(programmes.id, courses.programmeId))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(asc(courses.code));

  const offeringCounts = await db
    .select({ courseId: courseOfferings.courseId, n: count() })
    .from(courseOfferings)
    .groupBy(courseOfferings.courseId);
  const countMap = new Map(offeringCounts.map((c) => [c.courseId, Number(c.n)]));
  return {
    data: rows.map((c) => ({ ...c, offeringCount: countMap.get(c.id) ?? 0 })),
  };
}

export async function createCourse(
  actor: SessionUser,
  input: z.infer<typeof courseCreateSchema>,
) {
  requireAdmin(actor);
  const [programme] = await db
    .select()
    .from(programmes)
    .where(eq(programmes.id, input.programmeId))
    .limit(1);
  if (!programme) {
    throw new ApiError(422, "INVALID_PROGRAMME", "Select a valid programme.", {
      programmeId: ["Select a valid programme."],
    });
  }
  const [existing] = await db
    .select({ id: courses.id })
    .from(courses)
    .where(eq(courses.code, input.code))
    .limit(1);
  if (existing) throw duplicate("A course with this code already exists.");
  try {
    const [created] = await db
      .insert(courses)
      .values({
        programmeId: input.programmeId,
        code: input.code,
        title: input.title,
        credits: input.credits,
      })
      .returning();
    await writeAudit({
      userId: actor.id,
      action: "COURSE_CREATED",
      entityType: "course",
      entityId: created!.id,
      details: { code: created!.code, title: created!.title },
    });
    return { course: created };
  } catch (error) {
    if (isUniqueViolation(error)) throw duplicate("A course with this code already exists.");
    throw error;
  }
}

export async function updateCourse(
  actor: SessionUser,
  id: string,
  input: z.infer<typeof courseUpdateSchema>,
) {
  requireAdmin(actor);
  const [existing] = await db.select().from(courses).where(eq(courses.id, id)).limit(1);
  if (!existing) throw notFound("Course");
  if (input.code && input.code !== existing.code) {
    const [clash] = await db
      .select({ id: courses.id })
      .from(courses)
      .where(eq(courses.code, input.code))
      .limit(1);
    if (clash) throw duplicate("A course with this code already exists.");
  }
  if (input.programmeId && input.programmeId !== existing.programmeId) {
    const [programme] = await db
      .select({ id: programmes.id })
      .from(programmes)
      .where(eq(programmes.id, input.programmeId))
      .limit(1);
    if (!programme) {
      throw new ApiError(422, "INVALID_PROGRAMME", "Select a valid programme.", {
        programmeId: ["Select a valid programme."],
      });
    }
  }
  try {
    const [updated] = await db
      .update(courses)
      .set({
        programmeId: input.programmeId ?? existing.programmeId,
        code: input.code ?? existing.code,
        title: input.title ?? existing.title,
        credits: input.credits ?? existing.credits,
        isActive: input.isActive ?? existing.isActive,
        updatedAt: new Date(),
      })
      .where(eq(courses.id, id))
      .returning();
    await writeAudit({
      userId: actor.id,
      action: "COURSE_UPDATED",
      entityType: "course",
      entityId: id,
      details: { code: updated!.code, isActive: updated!.isActive },
    });
    return { course: updated };
  } catch (error) {
    if (isUniqueViolation(error)) throw duplicate("A course with this code already exists.");
    throw error;
  }
}

// ---------------------------------------------------------------------------
// Offerings
// ---------------------------------------------------------------------------

async function loadOfferingBase(id: string, client: DbClient = db) {
  const [row] = await client.select().from(courseOfferings).where(eq(courseOfferings.id, id)).limit(1);
  return row ?? null;
}

async function offeringSummaryMaps(offeringIds: string[], client: DbClient = db) {
  if (offeringIds.length === 0) {
    return {
      lecturers: new Map<string, { id: string; fullName: string; email: string; role: string }[]>(),
      studentCounts: new Map<string, number>(),
      activityCounts: new Map<string, { DRAFT: number; PUBLISHED: number; CANCELLED: number }>(),
    };
  }
  const [lecturerRows, enrolmentCounts, activityCounts] = await Promise.all([
    client
      .select({
        offeringId: offeringLecturers.offeringId,
        id: users.id,
        fullName: users.fullName,
        email: users.email,
        role: users.role,
      })
      .from(offeringLecturers)
      .innerJoin(users, eq(users.id, offeringLecturers.lecturerId))
      .where(inArray(offeringLecturers.offeringId, offeringIds)),
    client
      .select({ offeringId: enrollments.offeringId, n: count() })
      .from(enrollments)
      .where(inArray(enrollments.offeringId, offeringIds))
      .groupBy(enrollments.offeringId),
    client
      .select({
        offeringId: activities.offeringId,
        status: activities.status,
        n: count(),
      })
      .from(activities)
      .where(inArray(activities.offeringId, offeringIds))
      .groupBy(activities.offeringId, activities.status),
  ]);

  const lecturers = new Map<string, { id: string; fullName: string; email: string; role: string }[]>();
  for (const row of lecturerRows) {
    const list = lecturers.get(row.offeringId) ?? [];
    list.push({ id: row.id, fullName: row.fullName, email: row.email, role: row.role });
    lecturers.set(row.offeringId, list);
  }
  const studentCounts = new Map(enrolmentCounts.map((r) => [r.offeringId, Number(r.n)]));
  const activityMap = new Map<string, { DRAFT: number; PUBLISHED: number; CANCELLED: number }>();
  for (const row of activityCounts) {
    const entry = activityMap.get(row.offeringId) ?? { DRAFT: 0, PUBLISHED: 0, CANCELLED: 0 };
    entry[row.status] = Number(row.n);
    activityMap.set(row.offeringId, entry);
  }
  return { lecturers, studentCounts, activityCounts: activityMap };
}

export async function listOfferings(
  actor: SessionUser,
  filters: {
    termId?: string | null;
    programmeId?: string | null;
    courseId?: string | null;
    q?: string | null;
    page?: number;
    pageSize?: number;
  } = {},
) {
  if (actor.role === "STUDENT") {
    throw new ApiError(403, "FORBIDDEN", "Students do not have access to offering management data.");
  }
  const page = Math.max(1, Math.floor(filters.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(filters.pageSize ?? 20)));
  const conditions = [];

  if (actor.role !== "ADMIN") {
    const own = await getLecturerOfferingIds(actor.id);
    const programmeIds =
      actor.role === "COORDINATOR" ? await getCoordinatedProgrammeIds(actor.id) : [];
    let coordinated: string[] = [];
    if (programmeIds.length > 0) {
      const rows = await db
        .select({ id: courseOfferings.id })
        .from(courseOfferings)
        .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
        .where(inArray(courses.programmeId, programmeIds));
      coordinated = rows.map((r) => r.id);
    }
    const visible = [...new Set([...own, ...coordinated])];
    if (visible.length === 0) {
      return { data: [], page, pageSize, total: 0 };
    }
    conditions.push(inArray(courseOfferings.id, visible));
  }

  if (filters.termId) conditions.push(eq(courseOfferings.termId, filters.termId));
  if (filters.programmeId) conditions.push(eq(courses.programmeId, filters.programmeId));
  if (filters.courseId) conditions.push(eq(courseOfferings.courseId, filters.courseId));
  if (filters.q && filters.q.trim()) {
    const pattern = `%${filters.q.trim().replace(/[%_\\]/g, "\\$&")}%`;
    conditions.push(
      or(
        ilike(courses.code, pattern),
        ilike(courses.title, pattern),
        ilike(programmes.code, pattern),
        ilike(courseOfferings.section, pattern),
        ilike(terms.name, pattern),
      )!,
    );
  }
  const where = conditions.length ? and(...conditions) : undefined;

  const [rows, [totalRow]] = await Promise.all([
    db
      .select({
        id: courseOfferings.id,
        courseId: courseOfferings.courseId,
        termId: courseOfferings.termId,
        section: courseOfferings.section,
        createdAt: courseOfferings.createdAt,
        courseCode: courses.code,
        courseTitle: courses.title,
        credits: courses.credits,
        programmeId: programmes.id,
        programmeCode: programmes.code,
        programmeName: programmes.name,
        termName: terms.name,
        termStartDate: terms.startDate,
        termEndDate: terms.endDate,
        termIsActive: terms.isActive,
      })
      .from(courseOfferings)
      .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
      .innerJoin(programmes, eq(programmes.id, courses.programmeId))
      .innerJoin(terms, eq(terms.id, courseOfferings.termId))
      .where(where)
      .orderBy(desc(terms.isActive), asc(courses.code), asc(courseOfferings.section))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db
      .select({ n: count() })
      .from(courseOfferings)
      .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
      .innerJoin(programmes, eq(programmes.id, courses.programmeId))
      .innerJoin(terms, eq(terms.id, courseOfferings.termId))
      .where(where),
  ]);

  const ids = rows.map((r) => r.id);
  const maps = await offeringSummaryMaps(ids);
  const ownIds = new Set(
    actor.role === "ADMIN" ? [] : await getLecturerOfferingIds(actor.id),
  );
  const coordinatedIds = new Set<string>();
  if (actor.role === "COORDINATOR") {
    const programmeIds = new Set(await getCoordinatedProgrammeIds(actor.id));
    for (const row of rows) {
      if (programmeIds.has(row.programmeId) && !ownIds.has(row.id)) coordinatedIds.add(row.id);
    }
  }

  return {
    data: rows.map((row) => ({
      ...row,
      lecturers: maps.lecturers.get(row.id) ?? [],
      counts: {
        students: maps.studentCounts.get(row.id) ?? 0,
        ...(maps.activityCounts.get(row.id) ?? { DRAFT: 0, PUBLISHED: 0, CANCELLED: 0 }),
      },
      isLecturer: actor.role === "ADMIN" ? false : ownIds.has(row.id),
      isCoordinatorScoped: coordinatedIds.has(row.id),
    })),
    page,
    pageSize,
    total: Number(totalRow?.n ?? 0),
  };
}

export async function getOfferingDetail(actor: SessionUser, offeringId: string) {
  const access = await getOfferingAccess(actor, offeringId);
  const offering = access.offering;
  const maps = await offeringSummaryMaps([offeringId]);
  const coordinatorRows = await db
    .select({ id: users.id, fullName: users.fullName, email: users.email })
    .from(programmeCoordinators)
    .innerJoin(users, eq(users.id, programmeCoordinators.userId))
    .where(
      and(
        eq(programmeCoordinators.programmeId, offering.programmeId),
        eq(users.role, "COORDINATOR"),
        eq(users.isActive, true),
      ),
    );

  return {
    offering: {
      ...offering,
      lecturers: maps.lecturers.get(offeringId) ?? [],
      counts: {
        students: maps.studentCounts.get(offeringId) ?? 0,
        ...(maps.activityCounts.get(offeringId) ?? { DRAFT: 0, PUBLISHED: 0, CANCELLED: 0 }),
      },
      coordinators: coordinatorRows,
    },
    access: {
      isAdmin: actor.role === "ADMIN",
      isLecturer: access.isLecturer,
      isCoordinatorScoped: access.isCoordinator,
      canManage: actor.role === "ADMIN" || (access.isLecturer && offering.termIsActive),
    },
  };
}

export async function createOffering(
  actor: SessionUser,
  input: z.infer<typeof offeringCreateSchema>,
) {
  requireAdmin(actor);
  const [course] = await db.select().from(courses).where(eq(courses.id, input.courseId)).limit(1);
  if (!course) {
    throw new ApiError(422, "INVALID_COURSE", "Select a valid course.", {
      courseId: ["Select a valid course."],
    });
  }
  let termId = input.termId ?? null;
  if (!termId) {
    const [active] = await db.select({ id: terms.id }).from(terms).where(eq(terms.isActive, true)).limit(1);
    if (!active) {
      throw new ApiError(422, "NO_ACTIVE_TERM", "No active term exists. Create and activate a term, or choose a term explicitly.", {
        termId: ["Select a term."],
      });
    }
    termId = active.id;
  } else {
    const [term] = await db.select({ id: terms.id }).from(terms).where(eq(terms.id, termId)).limit(1);
    if (!term) {
      throw new ApiError(422, "INVALID_TERM", "Select a valid term.", {
        termId: ["Select a valid term."],
      });
    }
  }

  const section = (input.section ?? "Main").trim() || "Main";
  const [clash] = await db
    .select({ id: courseOfferings.id })
    .from(courseOfferings)
    .where(
      and(
        eq(courseOfferings.courseId, course.id),
        eq(courseOfferings.termId, termId),
        eq(courseOfferings.section, section),
      ),
    )
    .limit(1);
  if (clash) throw duplicate("This course already has an offering with that section in the term.");

  const lecturerIds = [...new Set(input.lecturerIds ?? [])];
  if (lecturerIds.length > 0) {
    await assertValidLecturers(lecturerIds);
  }

  try {
    const offering = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(courseOfferings)
        .values({ courseId: course.id, termId: termId!, section })
        .returning();
      if (lecturerIds.length > 0) {
        await tx.insert(offeringLecturers).values(
          lecturerIds.map((lecturerId) => ({ offeringId: created!.id, lecturerId })),
        );
      }
      await writeAudit({
        userId: actor.id,
        action: "OFFERING_CREATED",
        entityType: "course_offering",
        entityId: created!.id,
        details: { courseCode: course.code, termId, section, lecturerIds },
      });
      return created!;
    });
    return { offering };
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw duplicate("This course already has an offering with that section in the term.");
    }
    throw error;
  }
}

async function assertValidLecturers(lecturerIds: string[]): Promise<void> {
  const rows = await db
    .select({ id: users.id, role: users.role, isActive: users.isActive })
    .from(users)
    .where(inArray(users.id, lecturerIds));
  const valid = new Set(
    rows
      .filter((u) => u.isActive && (u.role === "LECTURER" || u.role === "COORDINATOR"))
      .map((u) => u.id),
  );
  const invalid = lecturerIds.filter((id) => !valid.has(id));
  if (invalid.length > 0) {
    throw new ApiError(
      422,
      "INVALID_LECTURER",
      "Only active lecturers or coordinators can be assigned to an offering.",
      { lecturerIds: ["Only active lecturers or coordinators can be assigned."] },
    );
  }
}

export async function updateOffering(
  actor: SessionUser,
  offeringId: string,
  input: z.infer<typeof offeringUpdateSchema>,
) {
  requireAdmin(actor);
  const existing = await loadOfferingBase(offeringId);
  if (!existing) throw notFound("Offering");
  const section = input.section?.trim();
  if (!section) throw new ApiError(422, "VALIDATION_ERROR", "Section label is required.", { section: ["Section label is required."] });
  if (section !== existing.section) {
    const [clash] = await db
      .select({ id: courseOfferings.id })
      .from(courseOfferings)
      .where(
        and(
          eq(courseOfferings.courseId, existing.courseId),
          eq(courseOfferings.termId, existing.termId),
          eq(courseOfferings.section, section),
        ),
      )
      .limit(1);
    if (clash) throw duplicate("This course already has an offering with that section in the term.");
    const [updated] = await db
      .update(courseOfferings)
      .set({ section, updatedAt: new Date() })
      .where(eq(courseOfferings.id, offeringId))
      .returning();
    await writeAudit({
      userId: actor.id,
      action: "OFFERING_UPDATED",
      entityType: "course_offering",
      entityId: offeringId,
      details: { section },
    });
    return { offering: updated };
  }
  return { offering: existing };
}

export async function listOfferingLecturers(actor: SessionUser, offeringId: string) {
  await getOfferingAccess(actor, offeringId);
  const rows = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
      role: users.role,
      assignedAt: offeringLecturers.assignedAt,
    })
    .from(offeringLecturers)
    .innerJoin(users, eq(users.id, offeringLecturers.lecturerId))
    .where(eq(offeringLecturers.offeringId, offeringId))
    .orderBy(asc(users.fullName));
  return { data: rows };
}

export async function addOfferingLecturer(
  actor: SessionUser,
  offeringId: string,
  lecturerId: string,
) {
  requireAdmin(actor);
  const offering = await loadOfferingBase(offeringId);
  if (!offering) throw notFound("Offering");
  await assertValidLecturers([lecturerId]);
  const inserted = await db
    .insert(offeringLecturers)
    .values({ offeringId, lecturerId })
    .onConflictDoNothing()
    .returning({ lecturerId: offeringLecturers.lecturerId });
  if (inserted.length > 0) {
    await writeAudit({
      userId: actor.id,
      action: "OFFERING_LECTURER_ASSIGNED",
      entityType: "course_offering",
      entityId: offeringId,
      details: { lecturerId },
    });
  }
  return { added: inserted.length > 0, ...(await listOfferingLecturers(actor, offeringId)) };
}

export async function removeOfferingLecturer(
  actor: SessionUser,
  offeringId: string,
  lecturerId: string,
) {
  requireAdmin(actor);
  const deleted = await db
    .delete(offeringLecturers)
    .where(
      and(
        eq(offeringLecturers.offeringId, offeringId),
        eq(offeringLecturers.lecturerId, lecturerId),
      ),
    )
    .returning({ lecturerId: offeringLecturers.lecturerId });
  if (deleted.length === 0) throw new ApiError(404, "NOT_FOUND", "Lecturer assignment not found.");
  await writeAudit({
    userId: actor.id,
    action: "OFFERING_LECTURER_REMOVED",
    entityType: "course_offering",
    entityId: offeringId,
    details: { lecturerId },
  });
  return { ok: true, ...(await listOfferingLecturers(actor, offeringId)) };
}

// ---------------------------------------------------------------------------
// Enrolments
// ---------------------------------------------------------------------------

export async function listOfferingEnrolments(
  actor: SessionUser,
  offeringId: string,
  filters: { q?: string | null; page?: number; pageSize?: number } = {},
) {
  requireAdmin(actor);
  const offering = await loadOfferingBase(offeringId);
  if (!offering) throw notFound("Offering");
  const page = Math.max(1, Math.floor(filters.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(filters.pageSize ?? 20)));
  const conditions = [eq(enrollments.offeringId, offeringId)];
  if (filters.q && filters.q.trim()) {
    const pattern = `%${filters.q.trim().replace(/[^A-Za-z0-9/@.\- ]/g, "").slice(0, 60).replace(/[%_\\]/g, "\\$&")}%`;
    if (pattern !== "%%") {
      conditions.push(
        or(
          ilike(users.fullName, pattern),
          ilike(users.email, pattern),
          ilike(users.registrationNo, pattern),
        )!,
      );
    }
  }
  const where = and(...conditions);
  const [rows, [totalRow], [activeRow]] = await Promise.all([
    db
      .select({
        studentId: users.id,
        fullName: users.fullName,
        email: users.email,
        registrationNo: users.registrationNo,
        isActive: users.isActive,
        enrolledAt: enrollments.createdAt,
      })
      .from(enrollments)
      .innerJoin(users, eq(users.id, enrollments.studentId))
      .where(where)
      .orderBy(asc(users.registrationNo), asc(users.fullName))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db
      .select({ n: count() })
      .from(enrollments)
      .innerJoin(users, eq(users.id, enrollments.studentId))
      .where(where),
    db
      .select({ n: count() })
      .from(enrollments)
      .where(eq(enrollments.offeringId, offeringId)),
  ]);
  return {
    data: rows,
    page,
    pageSize,
    total: Number(totalRow?.n ?? 0),
    totalEnrolled: Number(activeRow?.n ?? 0),
  };
}

export async function addEnrolments(
  actor: SessionUser,
  offeringId: string,
  input: { studentId?: string; studentIds?: string[] },
) {
  requireAdmin(actor);
  const offering = await loadOfferingBase(offeringId);
  if (!offering) throw notFound("Offering");
  const ids = [...new Set([...(input.studentIds ?? []), ...(input.studentId ? [input.studentId] : [])])];
  if (ids.length === 0) {
    throw new ApiError(422, "VALIDATION_ERROR", "Select at least one student.", {
      studentIds: ["Select at least one student."],
    });
  }
  const rows = await db
    .select({ id: users.id, role: users.role, isActive: users.isActive, fullName: users.fullName })
    .from(users)
    .where(inArray(users.id, ids));
  const valid = new Set(
    rows.filter((u) => u.role === "STUDENT" && u.isActive).map((u) => u.id),
  );
  const invalid = ids.filter((id) => !valid.has(id));
  if (invalid.length > 0) {
    throw new ApiError(
      422,
      "INVALID_STUDENT",
      "Only active student accounts can be enrolled.",
      { studentIds: ["Only active student accounts can be enrolled."] },
    );
  }
  const inserted = await db
    .insert(enrollments)
    .values(ids.map((studentId) => ({ offeringId, studentId })))
    .onConflictDoNothing()
    .returning({ studentId: enrollments.studentId });
  if (inserted.length > 0) {
    await writeAudit({
      userId: actor.id,
      action: "ENROLMENTS_ADDED",
      entityType: "course_offering",
      entityId: offeringId,
      details: { studentIds: inserted.map((r) => r.studentId), count: inserted.length },
    });
  }
  return { added: inserted.length, skipped: ids.length - inserted.length, totalRequested: ids.length };
}

export async function removeEnrolment(
  actor: SessionUser,
  offeringId: string,
  studentId: string,
) {
  requireAdmin(actor);
  const deleted = await db
    .delete(enrollments)
    .where(and(eq(enrollments.offeringId, offeringId), eq(enrollments.studentId, studentId)))
    .returning({ id: enrollments.id });
  if (deleted.length === 0) throw new ApiError(404, "NOT_FOUND", "Enrolment not found.");
  await writeAudit({
    userId: actor.id,
    action: "ENROLMENT_REMOVED",
    entityType: "course_offering",
    entityId: offeringId,
    details: { studentId, offeringId },
  });
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Programme coordinators
// ---------------------------------------------------------------------------

export async function listProgrammeCoordinators(actor: SessionUser, programmeId: string) {
  requireRole(actor, "ADMIN", "LECTURER", "COORDINATOR");
  const [programme] = await db.select().from(programmes).where(eq(programmes.id, programmeId)).limit(1);
  if (!programme) throw notFound("Programme");
  const rows = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
      role: users.role,
      assignedAt: programmeCoordinators.assignedAt,
    })
    .from(programmeCoordinators)
    .innerJoin(users, eq(users.id, programmeCoordinators.userId))
    .where(eq(programmeCoordinators.programmeId, programmeId))
    .orderBy(asc(users.fullName));
  return { programmeId, data: rows };
}

export async function assignCoordinator(
  actor: SessionUser,
  programmeId: string,
  userId: string,
) {
  requireAdmin(actor);
  const [programme] = await db.select().from(programmes).where(eq(programmes.id, programmeId)).limit(1);
  if (!programme) throw notFound("Programme");
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw new ApiError(422, "INVALID_USER", "Select a valid user.");
  if (user.role !== "COORDINATOR" || !user.isActive) {
    throw new ApiError(
      422,
      "INVALID_USER",
      "Only an active user with the Coordinator role can be assigned as a programme coordinator. Change their role first.",
    );
  }
  const inserted = await db
    .insert(programmeCoordinators)
    .values({ programmeId, userId })
    .onConflictDoNothing()
    .returning({ userId: programmeCoordinators.userId });
  if (inserted.length > 0) {
    await writeAudit({
      userId: actor.id,
      action: "COORDINATOR_ASSIGNED",
      entityType: "programme",
      entityId: programmeId,
      details: { userId, programmeCode: programme.code },
    });
  }
  return { added: inserted.length > 0, ...(await listProgrammeCoordinators(actor, programmeId)) };
}

export async function removeCoordinator(
  actor: SessionUser,
  programmeId: string,
  userId: string,
) {
  requireAdmin(actor);
  const deleted = await db
    .delete(programmeCoordinators)
    .where(
      and(
        eq(programmeCoordinators.programmeId, programmeId),
        eq(programmeCoordinators.userId, userId),
      ),
    )
    .returning({ userId: programmeCoordinators.userId });
  if (deleted.length === 0) throw new ApiError(404, "NOT_FOUND", "Coordinator assignment not found.");
  await writeAudit({
    userId: actor.id,
    action: "COORDINATOR_REMOVED",
    entityType: "programme",
    entityId: programmeId,
    details: { userId },
  });
  return { ok: true, ...(await listProgrammeCoordinators(actor, programmeId)) };
}

// ---------------------------------------------------------------------------
// Lightweight dropdown data
// ---------------------------------------------------------------------------

export async function getStructureOptions() {
  const [programmeRows, termRows, courseRows, activeOfferingRows, lecturerRows] = await Promise.all([
    db.select().from(programmes).orderBy(asc(programmes.code)),
    db.select().from(terms).orderBy(desc(terms.startDate)),
    db
      .select({
        id: courses.id,
        code: courses.code,
        title: courses.title,
        credits: courses.credits,
        programmeId: courses.programmeId,
        isActive: courses.isActive,
      })
      .from(courses)
      .orderBy(asc(courses.code)),
    db
      .select({
        id: courseOfferings.id,
        courseId: courseOfferings.courseId,
        termId: courseOfferings.termId,
        section: courseOfferings.section,
        courseCode: courses.code,
        courseTitle: courses.title,
        programmeId: courses.programmeId,
        termIsActive: terms.isActive,
      })
      .from(courseOfferings)
      .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
      .innerJoin(terms, eq(terms.id, courseOfferings.termId))
      .where(eq(terms.isActive, true))
      .orderBy(asc(courses.code), asc(courseOfferings.section)),
    db
      .select({
        id: users.id,
        fullName: users.fullName,
        email: users.email,
        role: users.role,
      })
      .from(users)
      .where(
        and(
          inArray(users.role, ["LECTURER", "COORDINATOR"]),
          eq(users.isActive, true),
        ),
      )
      .orderBy(asc(users.fullName)),
  ]);

  const activeTerm = termRows.find((t) => t.isActive) ?? null;
  return {
    activeTermId: activeTerm?.id ?? null,
    programmes: programmeRows.map((p) => ({
      id: p.id,
      code: p.code,
      name: p.name,
      isActive: p.isActive,
    })),
    terms: termRows.map((t) => ({
      id: t.id,
      name: t.name,
      startDate: t.startDate,
      endDate: t.endDate,
      isActive: t.isActive,
    })),
    courses: courseRows,
    offerings: activeOfferingRows,
    lecturers: lecturerRows.map((l) => ({ ...l, roleLabel: ROLE_LABELS[l.role] ?? l.role })),
  };
}
