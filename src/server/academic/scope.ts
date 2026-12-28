/**
 * Role, ownership and coordinator-scope authorization helpers (FR-A8,
 * FR-C10, permission matrix in SRS §2.2). Every API route and page calls
 * these on the server.
 */
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  courseOfferings,
  courses,
  offeringLecturers,
  programmeCoordinators,
  programmes,
  terms,
  users,
} from "@/db/schema";
import type { SessionUser } from "@/server/auth/session";
import { ApiError } from "@/server/http";
import type { DbClient } from "@/server/tx";

export type OfferingContext = {
  id: string;
  courseId: string;
  termId: string;
  section: string;
  courseCode: string;
  courseTitle: string;
  credits: number;
  programmeId: string;
  programmeCode: string;
  programmeName: string;
  termName: string;
  termIsActive: boolean;
  termStartDate: string;
  termEndDate: string;
};

export async function loadOfferingContext(
  offeringId: string,
  client: DbClient = db,
): Promise<OfferingContext | null> {
  const rows = await client
    .select({
      id: courseOfferings.id,
      courseId: courseOfferings.courseId,
      termId: courseOfferings.termId,
      section: courseOfferings.section,
      courseCode: courses.code,
      courseTitle: courses.title,
      credits: courses.credits,
      programmeId: programmes.id,
      programmeCode: programmes.code,
      programmeName: programmes.name,
      termName: terms.name,
      termIsActive: terms.isActive,
      termStartDate: terms.startDate,
      termEndDate: terms.endDate,
    })
    .from(courseOfferings)
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .innerJoin(programmes, eq(programmes.id, courses.programmeId))
    .innerJoin(terms, eq(terms.id, courseOfferings.termId))
    .where(eq(courseOfferings.id, offeringId))
    .limit(1);
  return rows[0] ?? null;
}

export async function requireOfferingContext(
  offeringId: string,
  client: DbClient = db,
): Promise<OfferingContext> {
  const offering = await loadOfferingContext(offeringId, client);
  if (!offering) throw new ApiError(404, "NOT_FOUND", "Offering not found.");
  return offering;
}

/**
 * Programme ids coordinated by the user. Only active COORDINATOR accounts
 * with a mapping in programme_coordinators have scope.
 */
export async function getCoordinatedProgrammeIds(
  userId: string,
  client: DbClient = db,
): Promise<string[]> {
  const rows = await client
    .select({ programmeId: programmeCoordinators.programmeId })
    .from(programmeCoordinators)
    .innerJoin(users, eq(users.id, programmeCoordinators.userId))
    .where(
      and(
        eq(programmeCoordinators.userId, userId),
        eq(users.role, "COORDINATOR"),
        eq(users.isActive, true),
      ),
    );
  return rows.map((r) => r.programmeId);
}

export function coordinatedScopeFor(
  user: Pick<SessionUser, "role">,
  coordinatedProgrammeIds: readonly string[],
): string[] {
  return user.role === "COORDINATOR" ? [...coordinatedProgrammeIds] : [];
}

export async function isOfferingLecturer(
  userId: string,
  offeringId: string,
  client: DbClient = db,
): Promise<boolean> {
  const rows = await client
    .select({ lecturerId: offeringLecturers.lecturerId })
    .from(offeringLecturers)
    .where(
      and(
        eq(offeringLecturers.offeringId, offeringId),
        eq(offeringLecturers.lecturerId, userId),
      ),
    )
    .limit(1);
  return rows.length > 0;
}

export async function getOfferingLecturerIds(
  offeringId: string,
  client: DbClient = db,
): Promise<string[]> {
  const rows = await client
    .select({ lecturerId: offeringLecturers.lecturerId })
    .from(offeringLecturers)
    .where(eq(offeringLecturers.offeringId, offeringId));
  return rows.map((r) => r.lecturerId);
}

export async function getLecturerOfferingIds(
  userId: string,
  client: DbClient = db,
): Promise<string[]> {
  const rows = await client
    .select({ offeringId: offeringLecturers.offeringId })
    .from(offeringLecturers)
    .where(eq(offeringLecturers.lecturerId, userId));
  return rows.map((r) => r.offeringId);
}

function assertActiveTermForStaff(user: SessionUser, offering: OfferingContext): void {
  if (user.role !== "ADMIN" && !offering.termIsActive) {
    throw new ApiError(
      422,
      "TERM_ARCHIVED",
      "This offering belongs to an archived term. Only an administrator can change it.",
    );
  }
}

/**
 * Managing an offering's activities (create/edit/publish): ADMIN, or a
 * LECTURER/COORDINATOR assigned to the offering in the active term.
 */
export async function assertCanManageOffering(
  user: SessionUser,
  offeringId: string,
  client: DbClient = db,
): Promise<OfferingContext> {
  const offering = await requireOfferingContext(offeringId, client);
  if (user.role === "ADMIN") return offering;
  if (user.role !== "LECTURER" && user.role !== "COORDINATOR") {
    throw new ApiError(403, "FORBIDDEN", "You do not have permission to manage this offering.");
  }
  assertActiveTermForStaff(user, offering);
  if (!(await isOfferingLecturer(user.id, offeringId, client))) {
    throw new ApiError(403, "FORBIDDEN", "You are not assigned to this offering.");
  }
  return offering;
}

/**
 * Reschedule/cancel authorization for a PUBLISHED activity:
 * ADMIN (any term); assigned lecturer in the active term; COORDINATOR for any
 * published activity of an offering in a coordinated programme (active term).
 */
export async function assertCanRescheduleOrCancel(
  user: SessionUser,
  offering: OfferingContext,
  options: { coordinatedProgrammeIds?: string[]; client?: DbClient } = {},
): Promise<{ viaCoordinatorScope: boolean }> {
  if (user.role === "ADMIN") return { viaCoordinatorScope: false };

  assertActiveTermForStaff(user, offering);
  const client = options.client ?? db;

  if (
    (user.role === "LECTURER" || user.role === "COORDINATOR") &&
    (await isOfferingLecturer(user.id, offering.id, client))
  ) {
    return { viaCoordinatorScope: false };
  }

  if (user.role === "COORDINATOR") {
    const ids =
      options.coordinatedProgrammeIds ??
      (await getCoordinatedProgrammeIds(user.id, client));
    if (ids.includes(offering.programmeId)) {
      return { viaCoordinatorScope: true };
    }
  }

  throw new ApiError(
    403,
    "FORBIDDEN",
    "You do not have permission to change this activity. Only the offering's lecturers, a coordinator of its programme in the active term, or an administrator can.",
  );
}

/**
 * Read access to an offering workspace: ADMIN, assigned lecturer (any term),
 * or COORDINATOR for offerings in coordinated programmes.
 */
export async function getOfferingAccess(
  user: SessionUser,
  offeringId: string,
  client: DbClient = db,
): Promise<{
  offering: OfferingContext;
  isLecturer: boolean;
  isCoordinator: boolean;
  canManage: boolean;
}> {
  const offering = await requireOfferingContext(offeringId, client);
  if (user.role === "ADMIN") {
    return { offering, isLecturer: false, isCoordinator: false, canManage: true };
  }
  if (user.role !== "LECTURER" && user.role !== "COORDINATOR") {
    throw new ApiError(403, "FORBIDDEN", "You do not have access to this offering.");
  }
  const isLecturer = await isOfferingLecturer(user.id, offeringId, client);
  let isCoordinator = false;
  if (user.role === "COORDINATOR" && !isLecturer) {
    const ids = await getCoordinatedProgrammeIds(user.id, client);
    isCoordinator = ids.includes(offering.programmeId);
  }
  if (!isLecturer && !isCoordinator) {
    throw new ApiError(403, "FORBIDDEN", "You do not have access to this offering.");
  }
  return {
    offering,
    isLecturer,
    isCoordinator,
    canManage: isLecturer && offering.termIsActive,
  };
}

/**
 * Offering ids visible in the staff calendar "mine" and offering list:
 * own offerings plus, for coordinators, offerings of coordinated programmes.
 */
export async function getStaffVisibleOfferingIds(
  user: SessionUser,
  client: DbClient = db,
): Promise<{ own: string[]; coordinated: string[] }> {
  if (user.role === "ADMIN") {
    const all = await client.select({ id: courseOfferings.id }).from(courseOfferings);
    return { own: all.map((r) => r.id), coordinated: [] };
  }
  const own = await getLecturerOfferingIds(user.id, client);
  let coordinated: string[] = [];
  if (user.role === "COORDINATOR") {
    const programmeIds = await getCoordinatedProgrammeIds(user.id, client);
    if (programmeIds.length > 0) {
      const rows = await client
        .select({ id: courseOfferings.id })
        .from(courseOfferings)
        .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
        .where(inArray(courses.programmeId, programmeIds));
      coordinated = rows.map((r) => r.id).filter((id) => !own.includes(id));
    }
  }
  return { own, coordinated };
}

/** True when the user can see aggregate workload for the offering. */
export async function getWorkloadScopeProgrammes(
  user: SessionUser,
  client: DbClient = db,
): Promise<{ all: boolean; programmeIds: string[]; offeringIds: string[] }> {
  if (user.role === "ADMIN") return { all: true, programmeIds: [], offeringIds: [] };
  const own = user.role === "LECTURER" || user.role === "COORDINATOR"
    ? await getLecturerOfferingIds(user.id, client)
    : [];
  const programmeIds = await getCoordinatedProgrammeIds(user.id, client);
  return { all: false, programmeIds, offeringIds: own };
}
