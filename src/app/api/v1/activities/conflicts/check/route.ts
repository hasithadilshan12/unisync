import { conflictCheckSchema } from "@/lib/activity-schemas";
import { colomboDateString } from "@/lib/time";
import { getOfferingAccess, getOfferingLecturerIds } from "@/server/academic/scope";
import { requireUser } from "@/server/auth/guards";
import { ApiError, assertSameOrigin, handleApi, parseJson } from "@/server/http";
import { checkSessionConflicts } from "@/server/scheduling/service";

/**
 * Conflict preview for a proposed session (FR-E4, FR-E6).
 * Staff only; returns conflicting published sessions with overlap, kind and
 * the affected students preview (first 10 + total).
 */
export async function POST(request: Request) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const user = await requireUser();
    const input = await parseJson(request, conflictCheckSchema);

    const access = await getOfferingAccess(user, input.offeringId);
    const offering = access.offering;

    if (input.endAt.getTime() <= input.startAt.getTime()) {
      throw new ApiError(422, "INVALID_TIME", "End time must be after start time.");
    }
    if (input.endAt.getTime() - input.startAt.getTime() > 24 * 60 * 60 * 1000) {
      throw new ApiError(422, "INVALID_TIME", "A session cannot be longer than 24 hours.");
    }
    const startDate = colomboDateString(input.startAt);
    const endDate = colomboDateString(input.endAt);
    if (startDate < offering.termStartDate || endDate > offering.termEndDate) {
      throw new ApiError(
        422,
        "OUTSIDE_TERM",
        `Sessions must be scheduled within the term dates (${offering.termStartDate} to ${offering.termEndDate}).`,
      );
    }

    const assignedIds = await getOfferingLecturerIds(offering.id);
    let lecturerId: string | null;
    if (input.lecturerId !== undefined) {
      if (input.lecturerId !== null && !assignedIds.includes(input.lecturerId)) {
        throw new ApiError(
          422,
          "INVALID_LECTURER",
          "The conducting lecturer must be an active lecturer assigned to this offering.",
        );
      }
      lecturerId = input.lecturerId;
    } else {
      lecturerId = assignedIds.includes(user.id) ? user.id : null;
    }

    // Only exclude an activity that belongs to this offering.
    let excludeActivityId: string | null = input.excludeActivityId ?? null;
    if (excludeActivityId) {
      const { db } = await import("@/db");
      const { activities } = await import("@/db/schema");
      const { eq } = await import("drizzle-orm");
      const [row] = await db
        .select({ offeringId: activities.offeringId })
        .from(activities)
        .where(eq(activities.id, excludeActivityId))
        .limit(1);
      if (!row || row.offeringId !== offering.id) excludeActivityId = null;
    }

    const conflicts = await checkSessionConflicts({
      offeringId: offering.id,
      termId: offering.termId,
      lecturerId,
      startAt: input.startAt,
      endAt: input.endAt,
      excludeActivityId,
    });

    return {
      offeringId: offering.id,
      startAt: input.startAt.toISOString(),
      endAt: input.endAt.toISOString(),
      lecturerId,
      hasConflicts: conflicts.length > 0,
      conflictCount: conflicts.length,
      studentConflictCount: conflicts.filter((c) => c.kind === "STUDENT" || c.kind === "BOTH").length,
      lecturerClashCount: conflicts.filter((c) => c.kind === "LECTURER" || c.kind === "BOTH").length,
      maxOverlapMinutes: conflicts.reduce((max, c) => Math.max(max, c.overlapMinutes), 0),
      conflicts,
    };
  });
}
