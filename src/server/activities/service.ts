/**
 * Activity lifecycle service: drafts, weekly series, publishing, rescheduling,
 * cancellation, history and notifications (FR-C, FR-E5, FR-F4, FR-I, FR-J).
 *
 * Every state change runs in a transaction. Publish-like operations take a
 * per-term Postgres advisory lock so conflict checks and writes are atomic
 * (BR-22, NFR-P3). Row updates also check the optimistic `version` column.
 */
import "server-only";
import {
  and,
  asc,
  count,
  desc,
  eq,
  getTableColumns,
  ilike,
  inArray,
  or,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  activities,
  activityHistory,
  activitySeries,
  conflictOverrides,
  courseOfferings,
  courses,
  enrollments,
  offeringLecturers,
  users,
  type ActivityType,
} from "@/db/schema";
import {
  ACTIVITY_TYPE_LABELS,
  SCHEDULING_KIND_BY_TYPE,
  STATUS_LABELS,
} from "@/lib/constants";
import {
  colomboDateString,
  colomboToUtc,
  eachDateInclusive,
  formatColomboDateRange,
  formatColomboDateTime,
  formatMinutes,
  isoWeekdayFromDateString,
  isValidDateString,
  parseTimeToMinutes,
  startOfColomboDay,
} from "@/lib/time";
import type {
  CreateActivityInput,
  CreateSeriesInput,
  PublishInput,
  RescheduleInput,
  UpdateActivityInput,
} from "@/lib/activity-schemas";
import {
  assertCanManageOffering,
  assertCanRescheduleOrCancel,
  getCoordinatedProgrammeIds,
  getOfferingAccess,
  isOfferingLecturer,
  requireOfferingContext,
  type OfferingContext,
} from "@/server/academic/scope";
import { writeAudit } from "@/server/audit";
import type { SessionUser } from "@/server/auth/session";
import { ApiError } from "@/server/http";
import {
  deleteUnsentReminders,
  getAdminIds,
  getCoordinatorIdsForProgrammes,
  getEnrolledStudentIds,
  getOfferingLecturerUserIds,
  insertNotifications,
  regenerateRemindersForDeadline,
  type NewNotification,
} from "@/server/notifications/service";
import type { ConflictDetail } from "@/server/scheduling/conflict";
import {
  checkSessionConflicts,
  checkWorkloadImpact,
  getWorkloadRules,
  type WorkloadWarning,
} from "@/server/scheduling/service";
import type { DbClient, Transaction } from "@/server/tx";

type ActivityRow = typeof activities.$inferSelect;
const actorUser = alias(users, "actor_user");

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function staleError(): ApiError {
  return new ApiError(
    409,
    "STALE_VERSION",
    "This activity was changed by another session — reload and try again.",
  );
}

function notFound(): ApiError {
  return new ApiError(404, "NOT_FOUND", "Activity not found.");
}

function invalidState(message: string): ApiError {
  return new ApiError(409, "INVALID_STATE", message);
}

function overrideRequired(message: string, details: unknown): ApiError {
  return new ApiError(422, "OVERRIDE_REQUIRED", message, undefined, details);
}

function cleanText(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function minutesToHHMM(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

async function lockTerm(tx: Transaction, termId: string): Promise<void> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext('unisync_publish'), hashtext(${termId}))`,
  );
}

async function loadActivityRow(client: DbClient, id: string): Promise<ActivityRow | null> {
  const rows = await client.select().from(activities).where(eq(activities.id, id)).limit(1);
  return rows[0] ?? null;
}

async function lockActivityRow(client: DbClient, id: string): Promise<ActivityRow> {
  const rows = await client
    .select()
    .from(activities)
    .where(eq(activities.id, id))
    .limit(1)
    .for("update");
  const row = rows[0];
  if (!row) throw notFound();
  return row;
}

async function assertOfferingLecturer(
  offeringId: string,
  lecturerId: string | null,
  client: DbClient,
): Promise<void> {
  if (!lecturerId) return;
  const rows = await client
    .select({ userId: offeringLecturers.lecturerId })
    .from(offeringLecturers)
    .innerJoin(users, eq(users.id, offeringLecturers.lecturerId))
    .where(
      and(
        eq(offeringLecturers.offeringId, offeringId),
        eq(offeringLecturers.lecturerId, lecturerId),
        eq(users.isActive, true),
        inArray(users.role, ["LECTURER", "COORDINATOR"]),
      ),
    )
    .limit(1);
  if (rows.length === 0) {
    throw new ApiError(
      422,
      "INVALID_LECTURER",
      "The conducting lecturer must be an active lecturer assigned to this offering.",
    );
  }
}

function validateSessionWindow(offering: OfferingContext, startAt: Date, endAt: Date): void {
  if (Number.isNaN(startAt.getTime()) || Number.isNaN(endAt.getTime())) {
    throw new ApiError(422, "INVALID_TIME", "Enter a valid start and end time.");
  }
  if (endAt.getTime() <= startAt.getTime()) {
    throw new ApiError(422, "INVALID_TIME", "End time must be after start time.");
  }
  if (endAt.getTime() - startAt.getTime() > 24 * 60 * 60 * 1000) {
    throw new ApiError(422, "INVALID_TIME", "A session cannot be longer than 24 hours.");
  }
  const startDate = colomboDateString(startAt);
  const endDate = colomboDateString(endAt);
  if (startDate < offering.termStartDate || endDate > offering.termEndDate) {
    throw new ApiError(
      422,
      "OUTSIDE_TERM",
      `Sessions must be scheduled within the term dates (${offering.termStartDate} to ${offering.termEndDate}).`,
    );
  }
}

function validateDeadlineDue(offering: OfferingContext, dueAt: Date): void {
  if (Number.isNaN(dueAt.getTime())) {
    throw new ApiError(422, "INVALID_TIME", "Enter a valid due date and time.");
  }
  const dueDate = colomboDateString(dueAt);
  if (dueDate < offering.termStartDate || dueDate > offering.termEndDate) {
    throw new ApiError(
      422,
      "OUTSIDE_TERM",
      `Deadlines must fall within the term dates (${offering.termStartDate} to ${offering.termEndDate}).`,
    );
  }
}

function validateHours(hours: number | null | undefined): number {
  if (typeof hours !== "number" || !Number.isFinite(hours) || hours <= 0 || hours > 200) {
    throw new ApiError(422, "INVALID_HOURS", "Estimated hours must be between 0 and 200.");
  }
  return Math.round(hours * 100) / 100;
}

function describeTiming(activity: {
  schedulingKind: "SESSION" | "DEADLINE";
  startAt?: Date | null;
  endAt?: Date | null;
  dueAt?: Date | null;
}): string {
  if (activity.schedulingKind === "SESSION" && activity.startAt && activity.endAt) {
    return formatColomboDateRange(activity.startAt, activity.endAt);
  }
  if (activity.dueAt) return `due ${formatColomboDateTime(activity.dueAt)}`;
  return "";
}

async function getProgrammeIdsForOfferings(
  offeringIds: readonly string[],
  client: DbClient,
): Promise<string[]> {
  if (offeringIds.length === 0) return [];
  const rows = await client
    .select({ programmeId: courses.programmeId })
    .from(courseOfferings)
    .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
    .where(inArray(courseOfferings.id, [...new Set(offeringIds)]));
  return rows.map((r) => r.programmeId);
}

/**
 * Notifies ADMIN and coordinators of the programmes of the activity and any
 * conflicting activities about an override (FR-E5, FR-E11, FR-I2).
 */
async function notifyOverride(
  client: DbClient,
  opts: {
    actor: SessionUser;
    activity: ActivityRow;
    offering: OfferingContext;
    conflicts: ConflictDetail[];
    workload: WorkloadWarning | null;
    reason: string;
    action: "published" | "rescheduled";
    now: Date;
  },
): Promise<void> {
  const programmeIds = await getProgrammeIdsForOfferings(
    [opts.offering.id, ...opts.conflicts.map((c) => c.offeringId)],
    client,
  );
  const [adminIds, coordinatorIds] = await Promise.all([
    getAdminIds(client),
    getCoordinatorIdsForProgrammes(programmeIds, client),
  ]);

  const type = ACTIVITY_TYPE_LABELS[opts.activity.type] ?? "Activity";
  const when = describeTiming(opts.activity);
  let title: string;
  let message: string;
  if (opts.conflicts.length > 0) {
    title = "Conflict override used";
    const parts = opts.conflicts.map(
      (c) =>
        `"${c.title}" (${c.courseCode}) — ${formatMinutes(c.overlapMinutes)} overlap, ${c.affectedStudentCount} affected student(s)`,
    );
    message =
      `${opts.actor.fullName} ${opts.action} ${type.toLowerCase()} "${opts.activity.title}" (${opts.offering.courseCode}) on ${when} with a clash override. ` +
      `Overlaps: ${parts.join("; ")}. Reason: ${opts.reason}`;
  } else if (opts.workload) {
    const w = opts.workload;
    title = "Workload override used";
    message =
      `${opts.actor.fullName} ${opts.action} deadline "${opts.activity.title}" (${opts.offering.courseCode}) due ${formatColomboDateTime(w.dueAt)} with a workload override. ` +
      `${w.affectedStudentCount} student(s) would reach ${w.maxLevel} (up to ${w.worstCount} deadlines / ${w.worstEffort} h in the window ${w.worstWindowStart} to ${w.worstWindowEnd}). Reason: ${opts.reason}`;
  } else {
    return;
  }

  const rows: NewNotification[] = [];
  for (const userId of adminIds) {
    rows.push({
      userId,
      type: "CONFLICT_OVERRIDE",
      title,
      message,
      link: "/admin/overrides",
      createdAt: opts.now,
    });
  }
  for (const userId of coordinatorIds) {
    rows.push({
      userId,
      type: "CONFLICT_OVERRIDE",
      title,
      message,
      link: "/overrides",
      createdAt: opts.now,
    });
  }
  await insertNotifications(client, rows, { excludeUserId: opts.actor.id });
}

/** Notifies enrolled students and the offering's lecturers (actor excluded). */
async function notifyStudentsAndLecturers(
  client: DbClient,
  opts: {
    offering: OfferingContext;
    actor: SessionUser;
    type: string;
    title: string;
    message: string;
    now: Date;
  },
): Promise<void> {
  const [studentIds, lecturerIds] = await Promise.all([
    getEnrolledStudentIds(opts.offering.id, client),
    getOfferingLecturerUserIds(opts.offering.id, client),
  ]);
  const rows: NewNotification[] = [];
  for (const userId of studentIds) {
    rows.push({
      userId,
      type: opts.type,
      title: opts.title,
      message: opts.message,
      link: "/calendar",
      createdAt: opts.now,
    });
  }
  for (const userId of lecturerIds) {
    rows.push({
      userId,
      type: opts.type,
      title: opts.title,
      message: opts.message,
      link: `/offerings/${opts.offering.id}`,
      createdAt: opts.now,
    });
  }
  await insertNotifications(client, rows, { excludeUserId: opts.actor.id });
}

async function writeHistory(
  client: DbClient,
  rows: (typeof activityHistory.$inferInsert)[],
): Promise<void> {
  if (rows.length > 0) await client.insert(activityHistory).values(rows);
}

// ---------------------------------------------------------------------------
// Create / update / delete drafts and weekly series
// ---------------------------------------------------------------------------

export async function createActivity(
  actor: SessionUser,
  input: CreateActivityInput,
): Promise<{ id: string }> {
  const now = new Date();
  const schedulingKind = SCHEDULING_KIND_BY_TYPE[input.type];
  if (!schedulingKind) throw new ApiError(422, "INVALID_TYPE", "Unknown activity type.");

  return db.transaction(async (tx) => {
    const offering = await assertCanManageOffering(actor, input.offeringId, tx);
    const rules = await getWorkloadRules(offering.termId, tx);

    let lecturerId: string | null;
    if (input.lecturerId !== undefined) {
      lecturerId = input.lecturerId;
    } else if (actor.role === "LECTURER" || actor.role === "COORDINATOR") {
      lecturerId = actor.id;
    } else {
      lecturerId = null;
    }
    await assertOfferingLecturer(offering.id, lecturerId, tx);

    let startAt: Date | null = null;
    let endAt: Date | null = null;
    let dueAt: Date | null = null;
    let estimatedHours: number | null = null;

    if (schedulingKind === "SESSION") {
      if (!input.startAt || !input.endAt) {
        throw new ApiError(422, "INVALID_TIME", "Start and end time are required for a session.");
      }
      validateSessionWindow(offering, input.startAt, input.endAt);
      startAt = input.startAt;
      endAt = input.endAt;
    } else {
      if (!input.dueAt) {
        throw new ApiError(422, "INVALID_TIME", "A due date and time is required for a deadline.");
      }
      validateDeadlineDue(offering, input.dueAt);
      dueAt = input.dueAt;
      const fallback =
        input.type === "OTHER_DEADLINE"
          ? rules.defaultHoursOtherDeadline
          : rules.defaultHoursAssignment;
      estimatedHours = validateHours(input.estimatedHours ?? fallback);
    }

    const [created] = await tx
      .insert(activities)
      .values({
        offeringId: offering.id,
        type: input.type,
        schedulingKind,
        title: input.title.trim(),
        description: cleanText(input.description),
        location: cleanText(input.location),
        startAt,
        endAt,
        dueAt,
        estimatedHours,
        lecturerId,
        status: "DRAFT",
        createdBy: actor.id,
        updatedBy: actor.id,
        version: 0,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: activities.id });
    if (!created) throw new ApiError(500, "INTERNAL_ERROR", "Could not create the activity.");

    await writeHistory(tx, [
      {
        activityId: created.id,
        action: "CREATED",
        newStartAt: startAt,
        newEndAt: endAt,
        newDueAt: dueAt,
        newStatus: "DRAFT",
        newLocation: cleanText(input.location),
        changedBy: actor.id,
        changedAt: now,
      },
    ]);
    return { id: created.id };
  });
}

export async function createSeries(
  actor: SessionUser,
  offeringId: string,
  input: CreateSeriesInput,
): Promise<{ seriesId: string; instanceCount: number; activityIds: string[] }> {
  const now = new Date();

  return db.transaction(async (tx) => {
    const offering = await assertCanManageOffering(actor, offeringId, tx);
    if (SCHEDULING_KIND_BY_TYPE[input.type] !== "SESSION") {
      throw new ApiError(422, "INVALID_TYPE", "Weekly series can only be created for session types.");
    }

    const startMinutes = parseTimeToMinutes(input.startTime);
    if (startMinutes === null) {
      throw new ApiError(422, "INVALID_TIME", "Enter a valid start time (HH:MM).");
    }
    if (!Number.isInteger(input.durationMinutes) || input.durationMinutes < 15 || input.durationMinutes > 1440) {
      throw new ApiError(422, "INVALID_DURATION", "Duration must be between 15 and 1440 minutes.");
    }
    if (startMinutes + input.durationMinutes > 24 * 60) {
      throw new ApiError(422, "INVALID_TIME", "The session would run past midnight Asia/Colombo time.");
    }
    if (!isValidDateString(input.startDate) || !isValidDateString(input.endDate)) {
      throw new ApiError(422, "INVALID_DATE", "Enter valid start and end dates.");
    }
    if (input.endDate < input.startDate) {
      throw new ApiError(422, "INVALID_DATE", "End date must be on or after the start date.");
    }
    if (input.startDate < offering.termStartDate || input.endDate > offering.termEndDate) {
      throw new ApiError(
        422,
        "OUTSIDE_TERM",
        `Series dates must fall within the term dates (${offering.termStartDate} to ${offering.termEndDate}).`,
      );
    }
    const days = [...new Set(input.daysOfWeek)].sort((a, b) => a - b);
    if (days.length === 0 || days.some((d) => d < 1 || d > 7)) {
      throw new ApiError(422, "INVALID_DAYS", "Select at least one weekday.");
    }

    let lecturerId: string | null;
    if (input.lecturerId !== undefined) {
      lecturerId = input.lecturerId;
    } else if (actor.role === "LECTURER" || actor.role === "COORDINATOR") {
      lecturerId = actor.id;
    } else {
      lecturerId = null;
    }
    await assertOfferingLecturer(offering.id, lecturerId, tx);

    const dates = eachDateInclusive(input.startDate, input.endDate).filter((d) =>
      days.includes(isoWeekdayFromDateString(d)),
    );
    if (dates.length === 0) {
      throw new ApiError(
        422,
        "NO_INSTANCES",
        "The selected weekdays do not occur between those dates.",
      );
    }

    const endMinutes = startMinutes + input.durationMinutes;
    const endTime = minutesToHHMM(endMinutes);
    const [series] = await tx
      .insert(activitySeries)
      .values({
        offeringId: offering.id,
        createdBy: actor.id,
        type: input.type,
        title: input.title.trim(),
        description: cleanText(input.description),
        location: cleanText(input.location),
        startTime: `${input.startTime}:00`,
        durationMinutes: input.durationMinutes,
        daysOfWeek: days,
        startDate: input.startDate,
        endDate: input.endDate,
        lecturerId,
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: activitySeries.id });
    if (!series) throw new ApiError(500, "INTERNAL_ERROR", "Could not create the series.");

    const rows = dates.map((date) => {
      const startAt = colomboToUtc(date, input.startTime);
      return {
        offeringId: offering.id,
        seriesId: series.id,
        type: input.type,
        schedulingKind: "SESSION" as const,
        title: input.title.trim(),
        description: cleanText(input.description),
        location: cleanText(input.location),
        startAt,
        endAt: colomboToUtc(date, endTime),
        lecturerId,
        status: "DRAFT" as const,
        createdBy: actor.id,
        updatedBy: actor.id,
        version: 0,
        createdAt: now,
        updatedAt: now,
      };
    });
    const inserted = await tx.insert(activities).values(rows).returning({
      id: activities.id,
      startAt: activities.startAt,
      endAt: activities.endAt,
      location: activities.location,
    });

    await writeHistory(
      tx,
      inserted.map((a) => ({
        activityId: a.id,
        action: "CREATED" as const,
        newStartAt: a.startAt,
        newEndAt: a.endAt,
        newStatus: "DRAFT" as const,
        newLocation: a.location,
        changedBy: actor.id,
        changedAt: now,
      })),
    );

    return {
      seriesId: series.id,
      instanceCount: inserted.length,
      activityIds: inserted.map((a) => a.id),
    };
  });
}

export async function updateActivity(
  actor: SessionUser,
  activityId: string,
  input: UpdateActivityInput,
): Promise<{ id: string }> {
  const now = new Date();
  await db.transaction(async (tx) => {
    const act = await lockActivityRow(tx, activityId);
    const offering = await requireOfferingContext(act.offeringId, tx);

    if (actor.role !== "ADMIN") {
      if (actor.role !== "LECTURER" && actor.role !== "COORDINATOR") {
        throw new ApiError(403, "FORBIDDEN", "You do not have permission to edit this activity.");
      }
      if (!offering.termIsActive) {
        throw new ApiError(422, "TERM_ARCHIVED", "This offering belongs to an archived term. Only an administrator can change it.");
      }
      if (!(await isOfferingLecturer(actor.id, offering.id, tx))) {
        throw new ApiError(403, "FORBIDDEN", "You are not assigned to this offering.");
      }
    }
    if (act.status !== "DRAFT") {
      throw invalidState("Only draft activities can be edited. Use reschedule for published activities.");
    }
    if (input.version !== act.version) throw staleError();

    const title = input.title !== undefined ? input.title.trim() : act.title;
    const description =
      input.description !== undefined ? cleanText(input.description) : act.description;
    const location = input.location !== undefined ? cleanText(input.location) : act.location;

    let lecturerId = act.lecturerId;
    if (input.lecturerId !== undefined) {
      if (input.lecturerId === null && act.lecturerId !== null && actor.role !== "ADMIN") {
        throw new ApiError(422, "INVALID_LECTURER", "Only an administrator can unassign the conducting lecturer.");
      }
      await assertOfferingLecturer(offering.id, input.lecturerId, tx);
      lecturerId = input.lecturerId;
    }

    let startAt = act.startAt;
    let endAt = act.endAt;
    let dueAt = act.dueAt;
    let estimatedHours = act.estimatedHours;

    if (act.schedulingKind === "SESSION") {
      startAt = input.startAt ?? act.startAt;
      endAt = input.endAt ?? act.endAt;
      if (!startAt || !endAt) throw new ApiError(422, "INVALID_TIME", "Start and end time are required.");
      validateSessionWindow(offering, startAt, endAt);
    } else {
      dueAt = input.dueAt ?? act.dueAt;
      if (!dueAt) throw new ApiError(422, "INVALID_TIME", "A due date and time is required.");
      validateDeadlineDue(offering, dueAt);
      if (input.estimatedHours !== undefined) {
        estimatedHours = validateHours(input.estimatedHours);
      }
    }

    const updated = await tx
      .update(activities)
      .set({
        title,
        description,
        location,
        lecturerId,
        startAt,
        endAt,
        dueAt,
        estimatedHours,
        updatedBy: actor.id,
        updatedAt: now,
        version: act.version + 1,
      })
      .where(and(eq(activities.id, act.id), eq(activities.version, act.version)))
      .returning({ id: activities.id });
    if (updated.length === 0) throw staleError();

    await writeHistory(tx, [
      {
        activityId: act.id,
        action: "UPDATED",
        oldStartAt: act.startAt,
        oldEndAt: act.endAt,
        oldDueAt: act.dueAt,
        newStartAt: startAt,
        newEndAt: endAt,
        newDueAt: dueAt,
        oldStatus: "DRAFT",
        newStatus: "DRAFT",
        oldLocation: act.location,
        newLocation: location,
        changedBy: actor.id,
        changedAt: now,
      },
    ]);
  });
  return { id: activityId };
}

export async function deleteDraftActivity(
  actor: SessionUser,
  activityId: string,
): Promise<{ ok: true }> {
  await db.transaction(async (tx) => {
    const act = await lockActivityRow(tx, activityId);
    if (act.status !== "DRAFT") {
      throw invalidState("Only draft activities can be deleted. Cancel a published activity instead.");
    }
    if (actor.role !== "ADMIN" && act.createdBy !== actor.id) {
      throw new ApiError(403, "FORBIDDEN", "Only the creator of a draft or an administrator can delete it.");
    }
    const seriesId = act.seriesId;
    await tx.delete(activities).where(eq(activities.id, act.id));
    if (seriesId) {
      const remaining = await tx
        .select({ id: activities.id })
        .from(activities)
        .where(eq(activities.seriesId, seriesId))
        .limit(1);
      if (remaining.length === 0) {
        await tx.delete(activitySeries).where(eq(activitySeries.id, seriesId));
      }
    }
    await writeAudit({
      userId: actor.id,
      action: "DRAFT_DELETED",
      entityType: "activity",
      entityId: act.id,
      details: { title: act.title, offeringId: act.offeringId, type: act.type },
    });
  });
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Publish
// ---------------------------------------------------------------------------

export async function publishActivity(
  actor: SessionUser,
  activityId: string,
  input: PublishInput,
): Promise<{ id: string }> {
  const now = new Date();
  const overrideReason = cleanText(input.overrideReason);
  if (overrideReason !== null && overrideReason.length < 3) {
    throw new ApiError(422, "VALIDATION_ERROR", "Override reason must be at least 3 characters.", {
      overrideReason: ["Override reason must be at least 3 characters."],
    });
  }

  const initial = await loadActivityRow(db, activityId);
  if (!initial) throw notFound();
  const initialOffering = await requireOfferingContext(initial.offeringId);

  await db.transaction(async (tx) => {
    await lockTerm(tx, initialOffering.termId);
    const act = await lockActivityRow(tx, activityId);
    const offering = await assertCanManageOffering(actor, act.offeringId, tx);
    if (act.status !== "DRAFT") {
      throw invalidState(
        act.status === "PUBLISHED"
          ? "This activity is already published."
          : "This activity was cancelled and cannot be published again.",
      );
    }

    let conflicts: ConflictDetail[] = [];
    let workloadWarning: WorkloadWarning | null = null;

    if (act.schedulingKind === "SESSION") {
      if (!act.startAt || !act.endAt) {
        throw new ApiError(422, "INVALID_TIME", "This draft session has no valid time.");
      }
      validateSessionWindow(offering, act.startAt, act.endAt);
      conflicts = await checkSessionConflicts(
        {
          offeringId: offering.id,
          termId: offering.termId,
          lecturerId: act.lecturerId,
          startAt: act.startAt,
          endAt: act.endAt,
          excludeActivityId: act.id,
        },
        tx,
      );
      if (conflicts.length > 0 && !overrideReason) {
        throw overrideRequired(
          `This session clashes with ${conflicts.length} published session(s). Add an override reason to publish anyway, or choose another slot.`,
          { conflicts, workload: null },
        );
      }
    } else {
      if (!act.dueAt || act.estimatedHours === null) {
        throw new ApiError(422, "INVALID_TIME", "This draft deadline is missing its due date or effort hours.");
      }
      validateDeadlineDue(offering, act.dueAt);
      const result = await checkWorkloadImpact(
        {
          offeringId: offering.id,
          termId: offering.termId,
          dueAt: act.dueAt,
          hours: act.estimatedHours,
          excludeActivityId: act.id,
        },
        tx,
      );
      workloadWarning = result.warning;
      if (workloadWarning && !overrideReason) {
        throw overrideRequired(
          `Publishing this deadline would push ${workloadWarning.affectedStudentCount} student(s) to a ${workloadWarning.maxLevel.toLowerCase()} workload (up to ${workloadWarning.worstCount} deadlines / ${workloadWarning.worstEffort} h in a ${(await getWorkloadRules(offering.termId, tx)).windowDays}-day window). Add an override reason to publish anyway, or pick a suggested date.`,
          { conflicts: [], workload: workloadWarning },
        );
      }
    }

    const updated = await tx
      .update(activities)
      .set({
        status: "PUBLISHED",
        publishedAt: now,
        updatedBy: actor.id,
        updatedAt: now,
        version: act.version + 1,
      })
      .where(and(eq(activities.id, act.id), eq(activities.version, act.version)))
      .returning({ id: activities.id });
    if (updated.length === 0) throw staleError();

    const overrideIds: string[] = [];
    if (conflicts.length > 0 && overrideReason) {
      const rows = await tx
        .insert(conflictOverrides)
        .values(
          conflicts.map((c) => ({
            activityId: act.id,
            conflictingActivityId: c.activityId,
            kind: "CONFLICT" as const,
            reason: overrideReason,
            overriddenBy: actor.id,
            createdAt: now,
          })),
        )
        .returning({ id: conflictOverrides.id });
      overrideIds.push(...rows.map((r) => r.id));
    } else if (workloadWarning && overrideReason) {
      const rows = await tx
        .insert(conflictOverrides)
        .values({
          activityId: act.id,
          conflictingActivityId: null,
          kind: "WORKLOAD",
          reason: overrideReason,
          overriddenBy: actor.id,
          createdAt: now,
        })
        .returning({ id: conflictOverrides.id });
      overrideIds.push(...rows.map((r) => r.id));
    }

    await writeHistory(tx, [
      {
        activityId: act.id,
        action: "PUBLISHED",
        newStartAt: act.startAt,
        newEndAt: act.endAt,
        newDueAt: act.dueAt,
        newStatus: "PUBLISHED",
        newLocation: act.location,
        reason: overrideIds.length > 0 ? overrideReason : null,
        overrideId: overrideIds[0] ?? null,
        changedBy: actor.id,
        changedAt: now,
      },
    ]);

    // Notify enrolled students.
    const label = (ACTIVITY_TYPE_LABELS[act.type] ?? "Activity").toLowerCase();
    const timing = describeTiming(act);
    const message = `${label.charAt(0).toUpperCase()}${label.slice(1)}: "${act.title}" (${offering.courseCode} ${offering.courseTitle}) — ${timing}${act.location ? `, ${act.location}` : ""}.`;
    const studentIds = await getEnrolledStudentIds(offering.id, tx);
    await insertNotifications(
      tx,
      studentIds.map((userId) => ({
        userId,
        type: "ACTIVITY_PUBLISHED",
        title: `New ${label}: ${act.title}`,
        message,
        link: "/calendar",
        createdAt: now,
      })),
    );

    if (overrideIds.length > 0 && overrideReason) {
      await notifyOverride(tx, {
        actor,
        activity: act,
        offering,
        conflicts,
        workload: workloadWarning,
        reason: overrideReason,
        action: "published",
        now,
      });
    }

    if (act.schedulingKind === "DEADLINE" && act.dueAt) {
      await regenerateRemindersForDeadline(tx, {
        activityId: act.id,
        dueAt: act.dueAt,
        studentIds,
        now,
      });
    }
  });

  return { id: activityId };
}

export async function publishSeries(
  actor: SessionUser,
  seriesId: string,
  input: PublishInput,
): Promise<{ seriesId: string; publishedCount: number; activityIds: string[] }> {
  const now = new Date();
  const overrideReason = cleanText(input.overrideReason);
  if (overrideReason !== null && overrideReason.length < 3) {
    throw new ApiError(422, "VALIDATION_ERROR", "Override reason must be at least 3 characters.", {
      overrideReason: ["Override reason must be at least 3 characters."],
    });
  }

  const [initialSeries] = await db
    .select()
    .from(activitySeries)
    .where(eq(activitySeries.id, seriesId))
    .limit(1);
  if (!initialSeries) throw new ApiError(404, "NOT_FOUND", "Series not found.");
  const initialOffering = await requireOfferingContext(initialSeries.offeringId);

  return db.transaction(async (tx) => {
    await lockTerm(tx, initialOffering.termId);
    const [series] = await tx
      .select()
      .from(activitySeries)
      .where(eq(activitySeries.id, seriesId))
      .limit(1);
    if (!series) throw new ApiError(404, "NOT_FOUND", "Series not found.");
    const offering = await assertCanManageOffering(actor, series.offeringId, tx);

    const drafts = await tx
      .select()
      .from(activities)
      .where(and(eq(activities.seriesId, seriesId), eq(activities.status, "DRAFT")))
      .orderBy(asc(activities.startAt))
      .for("update");
    if (drafts.length === 0) {
      throw invalidState("This series has no draft sessions left to publish.");
    }

    const conflictMap = new Map<string, ConflictDetail[]>();
    const requiredProblems: {
      activityId: string;
      title: string;
      startAt: string | null;
      endAt: string | null;
      conflicts: ConflictDetail[];
    }[] = [];

    for (const draft of drafts) {
      if (!draft.startAt || !draft.endAt) {
        throw new ApiError(422, "INVALID_TIME", `Draft "${draft.title}" has no valid time.`);
      }
      validateSessionWindow(offering, draft.startAt, draft.endAt);
      const conflicts = await checkSessionConflicts(
        {
          offeringId: offering.id,
          termId: offering.termId,
          lecturerId: draft.lecturerId,
          startAt: draft.startAt,
          endAt: draft.endAt,
          excludeActivityId: draft.id,
        },
        tx,
      );
      if (conflicts.length > 0) {
        conflictMap.set(draft.id, conflicts);
        requiredProblems.push({
          activityId: draft.id,
          title: draft.title,
          startAt: draft.startAt.toISOString(),
          endAt: draft.endAt.toISOString(),
          conflicts,
        });
      }
    }

    if (requiredProblems.length > 0 && !overrideReason) {
      throw overrideRequired(
        `${requiredProblems.length} draft session(s) in this series clash with published sessions. Add an override reason to publish the whole series anyway, or edit/delete the clashing drafts first.`,
        { seriesId, instances: requiredProblems, workload: null },
      );
    }

    const publishedIds: string[] = [];
    const historyRows: (typeof activityHistory.$inferInsert)[] = [];

    for (const draft of drafts) {
      const conflicts = conflictMap.get(draft.id) ?? [];
      const updated = await tx
        .update(activities)
        .set({
          status: "PUBLISHED",
          publishedAt: now,
          updatedBy: actor.id,
          updatedAt: now,
          version: draft.version + 1,
        })
        .where(and(eq(activities.id, draft.id), eq(activities.version, draft.version)))
        .returning({ id: activities.id });
      if (updated.length === 0) throw staleError();
      publishedIds.push(draft.id);

      let firstOverrideId: string | null = null;
      if (conflicts.length > 0 && overrideReason) {
        const rows = await tx
          .insert(conflictOverrides)
          .values(
            conflicts.map((c) => ({
              activityId: draft.id,
              conflictingActivityId: c.activityId,
              kind: "CONFLICT" as const,
              reason: overrideReason,
              overriddenBy: actor.id,
              createdAt: now,
            })),
          )
          .returning({ id: conflictOverrides.id });
        firstOverrideId = rows[0]?.id ?? null;
      }

      historyRows.push({
        activityId: draft.id,
        action: "PUBLISHED",
        newStartAt: draft.startAt,
        newEndAt: draft.endAt,
        newStatus: "PUBLISHED",
        newLocation: draft.location,
        reason: firstOverrideId ? overrideReason : null,
        overrideId: firstOverrideId,
        changedBy: actor.id,
        changedAt: now,
      });

      if (firstOverrideId && overrideReason) {
        await notifyOverride(tx, {
          actor,
          activity: draft,
          offering,
          conflicts,
          workload: null,
          reason: overrideReason,
          action: "published",
          now,
        });
      }
    }

    await writeHistory(tx, historyRows);

    // One student notification per series per offering (FR-I2).
    const sorted = [...drafts].sort(
      (a, b) => (a.startAt?.getTime() ?? 0) - (b.startAt?.getTime() ?? 0),
    );
    const first = sorted[0]!;
    const last = sorted[sorted.length - 1]!;
    const message = `${sorted.length} session(s) of "${series.title}" (${offering.courseCode} ${offering.courseTitle}) have been published, from ${formatColomboDateRange(first.startAt!, first.endAt!)} to ${formatColomboDateRange(last.startAt!, last.endAt!)}.${series.location ? ` Location: ${series.location}.` : ""}`;
    const studentIds = await getEnrolledStudentIds(offering.id, tx);
    await insertNotifications(
      tx,
      studentIds.map((userId) => ({
        userId,
        type: "ACTIVITY_PUBLISHED",
        title: `New sessions: ${series.title} (${offering.courseCode})`,
        message,
        link: "/calendar",
        createdAt: now,
      })),
    );

    return { seriesId, publishedCount: publishedIds.length, activityIds: publishedIds };
  });
}

// ---------------------------------------------------------------------------
// Reschedule / cancel
// ---------------------------------------------------------------------------

export async function rescheduleActivity(
  actor: SessionUser,
  activityId: string,
  input: RescheduleInput,
): Promise<{ id: string }> {
  const now = new Date();
  const reason = input.reason.trim();
  if (!reason) throw new ApiError(422, "REASON_REQUIRED", "A reason is required to reschedule an activity.");
  const overrideReason = cleanText(input.overrideReason);
  if (overrideReason !== null && overrideReason.length < 3) {
    throw new ApiError(422, "VALIDATION_ERROR", "Override reason must be at least 3 characters.", {
      overrideReason: ["Override reason must be at least 3 characters."],
    });
  }

  const initial = await loadActivityRow(db, activityId);
  if (!initial) throw notFound();
  const initialOffering = await requireOfferingContext(initial.offeringId);

  await db.transaction(async (tx) => {
    await lockTerm(tx, initialOffering.termId);
    const act = await lockActivityRow(tx, activityId);
    const offering = await requireOfferingContext(act.offeringId, tx);
    await assertCanRescheduleOrCancel(actor, offering, { client: tx });

    if (act.status !== "PUBLISHED") {
      throw invalidState(
        act.status === "DRAFT"
          ? "Draft activities cannot be rescheduled. Edit the draft instead."
          : "Cancelled activities cannot be rescheduled.",
      );
    }
    if (input.version !== undefined && input.version !== act.version) throw staleError();

    if (act.schedulingKind === "SESSION") {
      const oldStart = act.startAt!;
      const oldEnd = act.endAt!;
      const newStart = input.startAt ?? oldStart;
      const newEnd = input.endAt ?? oldEnd;
      validateSessionWindow(offering, newStart, newEnd);

      let newLecturerId = act.lecturerId;
      if (input.lecturerId !== undefined) {
        if (input.lecturerId === null && act.lecturerId !== null && actor.role !== "ADMIN") {
          throw new ApiError(422, "INVALID_LECTURER", "Only an administrator can unassign the conducting lecturer.");
        }
        await assertOfferingLecturer(offering.id, input.lecturerId, tx);
        newLecturerId = input.lecturerId;
      }
      const newLocation =
        input.location !== undefined ? cleanText(input.location) : act.location;

      const changed =
        newStart.getTime() !== oldStart.getTime() ||
        newEnd.getTime() !== oldEnd.getTime() ||
        newLecturerId !== act.lecturerId ||
        (newLocation ?? null) !== (act.location ?? null);
      if (!changed) {
        throw new ApiError(422, "NO_CHANGES", "Change the date/time, conducting lecturer or location before rescheduling.");
      }

      const conflicts = await checkSessionConflicts(
        {
          offeringId: offering.id,
          termId: offering.termId,
          lecturerId: newLecturerId,
          startAt: newStart,
          endAt: newEnd,
          excludeActivityId: act.id,
        },
        tx,
      );
      if (conflicts.length > 0 && !overrideReason) {
        throw overrideRequired(
          `The new time clashes with ${conflicts.length} published session(s). Add an override reason to reschedule anyway, or choose a suggested slot.`,
          { conflicts, workload: null },
        );
      }

      const updated = await tx
        .update(activities)
        .set({
          startAt: newStart,
          endAt: newEnd,
          lecturerId: newLecturerId,
          location: newLocation,
          updatedBy: actor.id,
          updatedAt: now,
          version: act.version + 1,
        })
        .where(and(eq(activities.id, act.id), eq(activities.version, act.version)))
        .returning({ id: activities.id });
      if (updated.length === 0) throw staleError();

      let firstOverrideId: string | null = null;
      if (conflicts.length > 0 && overrideReason) {
        const rows = await tx
          .insert(conflictOverrides)
          .values(
            conflicts.map((c) => ({
              activityId: act.id,
              conflictingActivityId: c.activityId,
              kind: "CONFLICT" as const,
              reason: overrideReason,
              overriddenBy: actor.id,
              createdAt: now,
            })),
          )
          .returning({ id: conflictOverrides.id });
        firstOverrideId = rows[0]?.id ?? null;
      }

      await writeHistory(tx, [
        {
          activityId: act.id,
          action: "RESCHEDULED",
          oldStartAt: oldStart,
          oldEndAt: oldEnd,
          newStartAt: newStart,
          newEndAt: newEnd,
          oldStatus: "PUBLISHED",
          newStatus: "PUBLISHED",
          oldLocation: act.location,
          newLocation,
          reason,
          overrideId: firstOverrideId,
          changedBy: actor.id,
          changedAt: now,
        },
      ]);

      const message = `"${act.title}" (${offering.courseCode}) was moved from ${formatColomboDateRange(oldStart, oldEnd)} to ${formatColomboDateRange(newStart, newEnd)}. Reason: ${reason}`;
      await notifyStudentsAndLecturers(tx, {
        offering,
        actor,
        type: "ACTIVITY_RESCHEDULED",
        title: `Rescheduled: ${act.title} (${offering.courseCode})`,
        message,
        now,
      });

      if (firstOverrideId && overrideReason) {
        await notifyOverride(tx, {
          actor,
          activity: { ...act, startAt: newStart, endAt: newEnd, location: newLocation, lecturerId: newLecturerId },
          offering,
          conflicts,
          workload: null,
          reason: overrideReason,
          action: "rescheduled",
          now,
        });
      }
    } else {
      const oldDue = act.dueAt!;
      const oldHours = act.estimatedHours ?? 0;
      const newDue = input.dueAt ?? oldDue;
      validateDeadlineDue(offering, newDue);
      if (newDue.getTime() === oldDue.getTime()) {
        throw new ApiError(422, "NO_CHANGES", "Choose a new due date or time before rescheduling.");
      }

      const result = await checkWorkloadImpact(
        {
          offeringId: offering.id,
          termId: offering.termId,
          dueAt: newDue,
          hours: oldHours,
          excludeActivityId: act.id,
        },
        tx,
      );
      const warning = result.warning;
      if (warning && !overrideReason) {
        throw overrideRequired(
          `Moving this deadline to ${formatColomboDateTime(newDue)} would push ${warning.affectedStudentCount} student(s) to a ${warning.maxLevel.toLowerCase()} workload (up to ${warning.worstCount} deadlines / ${warning.worstEffort} h in a 7-day window). Add an override reason to reschedule anyway, or pick a suggested date.`,
          { conflicts: [], workload: warning },
        );
      }

      const updated = await tx
        .update(activities)
        .set({
          dueAt: newDue,
          updatedBy: actor.id,
          updatedAt: now,
          version: act.version + 1,
        })
        .where(and(eq(activities.id, act.id), eq(activities.version, act.version)))
        .returning({ id: activities.id });
      if (updated.length === 0) throw staleError();

      let overrideId: string | null = null;
      if (warning && overrideReason) {
        const rows = await tx
          .insert(conflictOverrides)
          .values({
            activityId: act.id,
            conflictingActivityId: null,
            kind: "WORKLOAD",
            reason: overrideReason,
            overriddenBy: actor.id,
            createdAt: now,
          })
          .returning({ id: conflictOverrides.id });
        overrideId = rows[0]?.id ?? null;
      }

      await writeHistory(tx, [
        {
          activityId: act.id,
          action: "RESCHEDULED",
          oldDueAt: oldDue,
          newDueAt: newDue,
          oldStatus: "PUBLISHED",
          newStatus: "PUBLISHED",
          reason,
          overrideId,
          changedBy: actor.id,
          changedAt: now,
        },
      ]);

      const message = `Deadline "${act.title}" (${offering.courseCode}) was moved from ${formatColomboDateTime(oldDue)} to ${formatColomboDateTime(newDue)}. Reason: ${reason}`;
      await notifyStudentsAndLecturers(tx, {
        offering,
        actor,
        type: "ACTIVITY_RESCHEDULED",
        title: `Rescheduled: ${act.title} (${offering.courseCode})`,
        message,
        now,
      });

      const studentIds = await getEnrolledStudentIds(offering.id, tx);
      await regenerateRemindersForDeadline(tx, {
        activityId: act.id,
        dueAt: newDue,
        studentIds,
        now,
      });

      if (overrideId && overrideReason) {
        await notifyOverride(tx, {
          actor,
          activity: { ...act, dueAt: newDue },
          offering,
          conflicts: [],
          workload: warning,
          reason: overrideReason,
          action: "rescheduled",
          now,
        });
      }
    }
  });

  return { id: activityId };
}

export async function cancelActivity(
  actor: SessionUser,
  activityId: string,
  input: { reason: string },
): Promise<{ id: string }> {
  const now = new Date();
  const reason = input.reason.trim();
  if (!reason) throw new ApiError(422, "REASON_REQUIRED", "A reason is required to cancel an activity.");

  const initial = await loadActivityRow(db, activityId);
  if (!initial) throw notFound();
  const initialOffering = await requireOfferingContext(initial.offeringId);

  await db.transaction(async (tx) => {
    await lockTerm(tx, initialOffering.termId);
    const act = await lockActivityRow(tx, activityId);
    const offering = await requireOfferingContext(act.offeringId, tx);
    await assertCanRescheduleOrCancel(actor, offering, { client: tx });

    if (act.status !== "PUBLISHED") {
      throw invalidState(
        act.status === "CANCELLED"
          ? "This activity is already cancelled."
          : "Draft activities cannot be cancelled. Delete the draft instead.",
      );
    }

    const updated = await tx
      .update(activities)
      .set({
        status: "CANCELLED",
        updatedBy: actor.id,
        updatedAt: now,
        version: act.version + 1,
      })
      .where(and(eq(activities.id, act.id), eq(activities.version, act.version)))
      .returning({ id: activities.id });
    if (updated.length === 0) throw staleError();

    await writeHistory(tx, [
      {
        activityId: act.id,
        action: "CANCELLED",
        oldStartAt: act.startAt,
        oldEndAt: act.endAt,
        oldDueAt: act.dueAt,
        oldStatus: "PUBLISHED",
        newStatus: "CANCELLED",
        oldLocation: act.location,
        newLocation: null,
        reason,
        changedBy: actor.id,
        changedAt: now,
      },
    ]);

    if (act.schedulingKind === "DEADLINE") {
      await deleteUnsentReminders(tx, act.id);
    }

    const label = (ACTIVITY_TYPE_LABELS[act.type] ?? "Activity").toLowerCase();
    const message = `${label.charAt(0).toUpperCase()}${label.slice(1)} "${act.title}" (${offering.courseCode}) scheduled for ${describeTiming(act)} has been cancelled. Reason: ${reason}`;
    await notifyStudentsAndLecturers(tx, {
      offering,
      actor,
      type: "ACTIVITY_CANCELLED",
      title: `Cancelled: ${act.title} (${offering.courseCode})`,
      message,
      now,
    });
  });

  return { id: activityId };
}

export async function cancelSeries(
  actor: SessionUser,
  seriesId: string,
  input: { fromDate: string; reason: string },
): Promise<{ seriesId: string; cancelledCount: number; activityIds: string[] }> {
  const now = new Date();
  const reason = input.reason.trim();
  if (!reason) throw new ApiError(422, "REASON_REQUIRED", "A reason is required to cancel sessions.");
  if (!isValidDateString(input.fromDate)) {
    throw new ApiError(422, "INVALID_DATE", "Enter a valid cancellation start date.");
  }
  const fromInstant = startOfColomboDay(input.fromDate);

  const [initialSeries] = await db
    .select()
    .from(activitySeries)
    .where(eq(activitySeries.id, seriesId))
    .limit(1);
  if (!initialSeries) throw new ApiError(404, "NOT_FOUND", "Series not found.");
  const initialOffering = await requireOfferingContext(initialSeries.offeringId);

  return db.transaction(async (tx) => {
    await lockTerm(tx, initialOffering.termId);
    const [series] = await tx
      .select()
      .from(activitySeries)
      .where(eq(activitySeries.id, seriesId))
      .limit(1);
    if (!series) throw new ApiError(404, "NOT_FOUND", "Series not found.");
    const offering = await requireOfferingContext(series.offeringId, tx);
    await assertCanRescheduleOrCancel(actor, offering, { client: tx });

    const instances = await tx
      .select()
      .from(activities)
      .where(
        and(
          eq(activities.seriesId, seriesId),
          eq(activities.status, "PUBLISHED"),
          sql`${activities.startAt} >= ${fromInstant.toISOString()}::timestamptz`,
        ),
      )
      .orderBy(asc(activities.startAt))
      .for("update");

    if (instances.length === 0) {
      throw new ApiError(
        422,
        "NO_INSTANCES",
        "No published sessions of this series fall on or after that date.",
      );
    }

    const ids = instances.map((a) => a.id);
    await tx
      .update(activities)
      .set({
        status: "CANCELLED",
        updatedBy: actor.id,
        updatedAt: now,
        version: sql`${activities.version} + 1`,
      })
      .where(inArray(activities.id, ids));

    await writeHistory(
      tx,
      instances.map((a) => ({
        activityId: a.id,
        action: "CANCELLED" as const,
        oldStartAt: a.startAt,
        oldEndAt: a.endAt,
        oldStatus: "PUBLISHED" as const,
        newStatus: "CANCELLED" as const,
        oldLocation: a.location,
        newLocation: null,
        reason,
        changedBy: actor.id,
        changedAt: now,
      })),
    );

    // Notify students and lecturers once per cancelled instance.
    const [studentIds, lecturerIds] = await Promise.all([
      getEnrolledStudentIds(offering.id, tx),
      getOfferingLecturerUserIds(offering.id, tx),
    ]);
    const rows: NewNotification[] = [];
    for (const a of instances) {
      const message = `"${a.title}" (${offering.courseCode}) on ${formatColomboDateRange(a.startAt!, a.endAt!)} has been cancelled. Reason: ${reason}`;
      const title = `Cancelled: ${a.title} (${offering.courseCode})`;
      for (const userId of studentIds) {
        rows.push({ userId, type: "ACTIVITY_CANCELLED", title, message, link: "/calendar", createdAt: now });
      }
      for (const userId of lecturerIds) {
        rows.push({ userId, type: "ACTIVITY_CANCELLED", title, message, link: `/offerings/${offering.id}`, createdAt: now });
      }
    }
    await insertNotifications(tx, rows, { excludeUserId: actor.id });

    return { seriesId, cancelledCount: ids.length, activityIds: ids };
  });
}

// ---------------------------------------------------------------------------
// Read side: detail, history, listing
// ---------------------------------------------------------------------------

export type ActivityAccessContext = {
  activity: ActivityRow;
  offering: OfferingContext;
  isAdmin: boolean;
  isAssigned: boolean;
  isCoordScoped: boolean;
  isEnrolled: boolean;
};

/** Loads an activity and checks whether the actor may view it. */
export async function loadActivityForViewer(
  actor: SessionUser,
  activityId: string,
  client: DbClient = db,
): Promise<ActivityAccessContext> {
  if (!/^[0-9a-f-]{36}$/i.test(activityId)) throw notFound();
  const act = await loadActivityRow(client, activityId);
  if (!act) throw notFound();
  const offering = await requireOfferingContext(act.offeringId, client);

  if (actor.role === "ADMIN") {
    return { activity: act, offering, isAdmin: true, isAssigned: false, isCoordScoped: false, isEnrolled: false };
  }

  if (actor.role === "STUDENT") {
    if (act.status !== "PUBLISHED") throw notFound();
    const enrolled = await client
      .select({ id: enrollments.id })
      .from(enrollments)
      .where(and(eq(enrollments.offeringId, act.offeringId), eq(enrollments.studentId, actor.id)))
      .limit(1);
    if (enrolled.length === 0) throw notFound();
    return { activity: act, offering, isAdmin: false, isAssigned: false, isCoordScoped: false, isEnrolled: true };
  }

  // LECTURER / COORDINATOR
  const isAssigned = await isOfferingLecturer(actor.id, act.offeringId, client);
  let isCoordScoped = false;
  if (!isAssigned && actor.role === "COORDINATOR") {
    const programmeIds = await getCoordinatedProgrammeIds(actor.id, client);
    isCoordScoped = programmeIds.includes(offering.programmeId);
  }
  if (!isAssigned && !isCoordScoped) throw notFound();
  // Coordinators only see published activities for coordinated programmes.
  if (!isAssigned && isCoordScoped && act.status === "DRAFT") throw notFound();

  return { activity: act, offering, isAdmin: false, isAssigned, isCoordScoped, isEnrolled: false };
}

export type HistoryView = {
  id: string;
  action: string;
  oldStartAt: Date | null;
  oldEndAt: Date | null;
  oldDueAt: Date | null;
  newStartAt: Date | null;
  newEndAt: Date | null;
  newDueAt: Date | null;
  oldStatus: string | null;
  newStatus: string | null;
  oldLocation: string | null;
  newLocation: string | null;
  reason: string | null;
  changedBy: string;
  changedByName: string;
  changedAt: Date;
};

async function loadHistory(
  client: DbClient,
  activityId: string,
  options: { studentView: boolean },
): Promise<HistoryView[]> {
  const rows = await client
    .select({
      id: activityHistory.id,
      action: activityHistory.action,
      oldStartAt: activityHistory.oldStartAt,
      oldEndAt: activityHistory.oldEndAt,
      oldDueAt: activityHistory.oldDueAt,
      newStartAt: activityHistory.newStartAt,
      newEndAt: activityHistory.newEndAt,
      newDueAt: activityHistory.newDueAt,
      oldStatus: activityHistory.oldStatus,
      newStatus: activityHistory.newStatus,
      oldLocation: activityHistory.oldLocation,
      newLocation: activityHistory.newLocation,
      reason: activityHistory.reason,
      changedBy: activityHistory.changedBy,
      changedByName: actorUser.fullName,
      changedAt: activityHistory.changedAt,
    })
    .from(activityHistory)
    .leftJoin(actorUser, eq(actorUser.id, activityHistory.changedBy))
    .where(eq(activityHistory.activityId, activityId))
    .orderBy(desc(activityHistory.changedAt), desc(activityHistory.id));

  return rows
    .filter((row) =>
      options.studentView
        ? row.action === "PUBLISHED" || row.action === "RESCHEDULED" || row.action === "CANCELLED"
        : true,
    )
    .map((row) => ({ ...row, changedByName: row.changedByName ?? "Unknown user" }));
}

export async function getActivityDetail(actor: SessionUser, activityId: string) {
  const ctx = await loadActivityForViewer(actor, activityId, db);
  const { activity, offering, isAdmin, isAssigned, isCoordScoped, isEnrolled } = ctx;
  const studentView = actor.role === "STUDENT";

  const [history, lecturerRows, seriesRows] = await Promise.all([
    loadHistory(db, activity.id, { studentView }),
    activity.lecturerId
      ? db
          .select({ id: users.id, fullName: users.fullName })
          .from(users)
          .where(eq(users.id, activity.lecturerId))
          .limit(1)
      : Promise.resolve([]),
    activity.seriesId
      ? db
          .select({ id: activitySeries.id, title: activitySeries.title })
          .from(activitySeries)
          .where(eq(activitySeries.id, activity.seriesId))
          .limit(1)
      : Promise.resolve([]),
  ]);

  const reschedules = history.filter((h) => h.action === "RESCHEDULED");
  const lastReschedule = reschedules[0] ?? null;

  const activeTerm = offering.termIsActive;
  const canManageDraft =
    activity.status === "DRAFT" && (isAdmin || (isAssigned && activeTerm));
  const canRescheduleOrCancel =
    activity.status === "PUBLISHED" &&
    (isAdmin || ((isAssigned || isCoordScoped) && activeTerm));

  return {
    activity: {
      id: activity.id,
      offeringId: activity.offeringId,
      seriesId: activity.seriesId,
      seriesTitle: seriesRows[0]?.title ?? null,
      type: activity.type,
      typeLabel: ACTIVITY_TYPE_LABELS[activity.type] ?? activity.type,
      schedulingKind: activity.schedulingKind,
      title: activity.title,
      description: activity.description,
      location: activity.location,
      startAt: activity.startAt,
      endAt: activity.endAt,
      dueAt: activity.dueAt,
      estimatedHours: activity.estimatedHours,
      lecturerId: activity.lecturerId,
      lecturerName: lecturerRows[0]?.fullName ?? null,
      status: activity.status,
      statusLabel: STATUS_LABELS[activity.status] ?? activity.status,
      publishedAt: activity.publishedAt,
      version: activity.version,
      createdAt: activity.createdAt,
      updatedAt: activity.updatedAt,
      courseCode: offering.courseCode,
      courseTitle: offering.courseTitle,
      offeringSection: offering.section,
      programmeId: offering.programmeId,
      programmeCode: offering.programmeCode,
      programmeName: offering.programmeName,
      termId: offering.termId,
      termName: offering.termName,
      termIsActive: activeTerm,
      isRescheduled: reschedules.length > 0,
      isPast:
        activity.schedulingKind === "SESSION"
          ? !!activity.startAt && activity.startAt.getTime() < Date.now()
          : !!activity.dueAt && activity.dueAt.getTime() < Date.now(),
    },
    history: history.map((h) => ({
      id: h.id,
      action: h.action,
      oldStartAt: h.oldStartAt,
      oldEndAt: h.oldEndAt,
      oldDueAt: h.oldDueAt,
      newStartAt: h.newStartAt,
      newEndAt: h.newEndAt,
      newDueAt: h.newDueAt,
      oldStatus: h.oldStatus,
      newStatus: h.newStatus,
      oldLocation: h.oldLocation,
      newLocation: h.newLocation,
      reason: h.reason,
      changedBy: studentView ? undefined : h.changedBy,
      changedByName: h.changedByName,
      changedAt: h.changedAt,
    })),
    previousSchedule: lastReschedule
      ? {
          oldStartAt: lastReschedule.oldStartAt,
          oldEndAt: lastReschedule.oldEndAt,
          oldDueAt: lastReschedule.oldDueAt,
          newStartAt: lastReschedule.newStartAt,
          newEndAt: lastReschedule.newEndAt,
          newDueAt: lastReschedule.newDueAt,
          oldLocation: lastReschedule.oldLocation,
          newLocation: lastReschedule.newLocation,
          reason: lastReschedule.reason,
          changedByName: lastReschedule.changedByName,
          changedAt: lastReschedule.changedAt,
        }
      : null,
    permissions: studentView
      ? {
          canEdit: false,
          canDelete: false,
          canPublish: false,
          canReschedule: false,
          canCancel: false,
          canViewHistory: true,
          isEnrolled,
        }
      : {
          canEdit: canManageDraft,
          canDelete: activity.status === "DRAFT" && (isAdmin || activity.createdBy === actor.id),
          canPublish: canManageDraft,
          canReschedule: canRescheduleOrCancel,
          canCancel: canRescheduleOrCancel,
          canViewHistory: true,
        },
  };
}

export async function getActivityHistoryForViewer(actor: SessionUser, activityId: string) {
  const ctx = await loadActivityForViewer(actor, activityId, db);
  const history = await loadHistory(db, ctx.activity.id, {
    studentView: actor.role === "STUDENT",
  });
  return {
    activityId: ctx.activity.id,
    history: history.map((h) => ({
      ...h,
      changedBy: actor.role === "STUDENT" ? undefined : h.changedBy,
      overrideId: undefined,
    })),
  };
}

export type OfferingActivityFilters = {
  status?: string | null;
  includeCancelled?: boolean;
  type?: string | null;
  from?: Date | null;
  to?: Date | null;
  q?: string | null;
  seriesId?: string | null;
  page?: number;
  pageSize?: number;
};

export async function listOfferingActivities(
  actor: SessionUser,
  offeringId: string,
  filters: OfferingActivityFilters = {},
) {
  const access = await getOfferingAccess(actor, offeringId, db);
  const onlyPublished = actor.role !== "ADMIN" && !access.isLecturer;

  const page = Math.max(1, Math.floor(filters.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(filters.pageSize ?? 20)));

  const conditions = [eq(activities.offeringId, offeringId)];

  if (onlyPublished) {
    conditions.push(eq(activities.status, "PUBLISHED"));
  } else if (filters.status) {
    const statuses = filters.status
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter((s): s is "DRAFT" | "PUBLISHED" | "CANCELLED" =>
        s === "DRAFT" || s === "PUBLISHED" || s === "CANCELLED",
      );
    if (statuses.length > 0) conditions.push(inArray(activities.status, statuses));
  } else if (!filters.includeCancelled) {
    conditions.push(inArray(activities.status, ["DRAFT", "PUBLISHED"]));
  }

  if (filters.type) {
    const types = filters.type
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter((s): s is ActivityType => s in ACTIVITY_TYPE_LABELS);
    if (types.length > 0) conditions.push(inArray(activities.type, types));
  }
  if (filters.from) {
    conditions.push(sql`coalesce(${activities.endAt}, ${activities.dueAt}) > ${filters.from.toISOString()}::timestamptz`);
  }
  if (filters.to) {
    conditions.push(sql`coalesce(${activities.startAt}, ${activities.dueAt}) < ${filters.to.toISOString()}::timestamptz`);
  }
  if (filters.q && filters.q.trim()) {
    const pattern = `%${filters.q.trim().replace(/[%_\\]/g, "\\$&")}%`;
    conditions.push(
      or(ilike(activities.title, pattern), ilike(activities.description, pattern))!,
    );
  }
  if (filters.seriesId) conditions.push(eq(activities.seriesId, filters.seriesId));

  const where = and(...conditions);
  const orderExpr = sql`coalesce(${activities.startAt}, ${activities.dueAt}) asc`;

  const [rows, [totalRow]] = await Promise.all([
    db
      .select({ ...getTableColumns(activities), lecturerName: users.fullName })
      .from(activities)
      .leftJoin(users, eq(users.id, activities.lecturerId))
      .where(where)
      .orderBy(orderExpr, asc(activities.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ n: count() }).from(activities).where(where),
  ]);

  const ids = rows.map((r) => r.id);
  const rescheduleMap = new Map<string, (typeof activityHistory.$inferSelect)>();
  if (ids.length > 0) {
    const historyRows = await db
      .select()
      .from(activityHistory)
      .where(
        and(
          inArray(activityHistory.activityId, ids),
          eq(activityHistory.action, "RESCHEDULED"),
        ),
      )
      .orderBy(desc(activityHistory.changedAt), desc(activityHistory.id));
    for (const h of historyRows) {
      if (!rescheduleMap.has(h.activityId)) rescheduleMap.set(h.activityId, h);
    }
  }

  return {
    data: rows.map((row) => {
      const reschedule = rescheduleMap.get(row.id);
      return {
        ...row,
        typeLabel: ACTIVITY_TYPE_LABELS[row.type] ?? row.type,
        statusLabel: STATUS_LABELS[row.status] ?? row.status,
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
      };
    }),
    page,
    pageSize,
    total: Number(totalRow?.n ?? 0),
    access: {
      canManage: actor.role === "ADMIN" || (access.isLecturer && access.offering.termIsActive),
    },
  };
}
