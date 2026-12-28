/**
 * In-app notification fan-out helpers and the deadline reminder job
 * (FR-I1..FR-I5, FR-I3, BR-17).
 */
import { and, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  activities,
  courseOfferings,
  courses,
  enrollments,
  notifications,
  offeringLecturers,
  programmeCoordinators,
  reminders,
  users,
} from "@/db/schema";
import {
  addDays,
  colomboDateString,
  colomboToUtc,
  formatColomboDateTime,
} from "@/lib/time";
import type { DbClient } from "@/server/tx";

export type NewNotification = typeof notifications.$inferInsert;

export const REMINDER_OFFSET_DAYS = [3, 1] as const;
export const REMINDER_HOUR = "08:00";

/** Inserts notification rows, skipping any whose recipient is `excludeUserId`. */
export async function insertNotifications(
  client: DbClient,
  rows: NewNotification[],
  options: { excludeUserId?: string | null } = {},
): Promise<number> {
  const seen = new Set<string>();
  const filtered = rows.filter((row) => {
    if (options.excludeUserId && row.userId === options.excludeUserId) return false;
    const key = `${row.userId}|${row.type}|${row.title}|${row.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (filtered.length === 0) return 0;
  await client.insert(notifications).values(filtered);
  return filtered.length;
}

export async function getEnrolledStudentIds(
  offeringId: string,
  client: DbClient = db,
): Promise<string[]> {
  const rows = await client
    .select({ studentId: enrollments.studentId })
    .from(enrollments)
    .innerJoin(users, eq(users.id, enrollments.studentId))
    .where(and(eq(enrollments.offeringId, offeringId), eq(users.isActive, true)));
  return rows.map((r) => r.studentId);
}

export async function getOfferingLecturerUserIds(
  offeringId: string,
  client: DbClient = db,
): Promise<string[]> {
  const rows = await client
    .select({ userId: offeringLecturers.lecturerId })
    .from(offeringLecturers)
    .innerJoin(users, eq(users.id, offeringLecturers.lecturerId))
    .where(and(eq(offeringLecturers.offeringId, offeringId), eq(users.isActive, true)));
  return rows.map((r) => r.userId);
}

export async function getAdminIds(client: DbClient = db): Promise<string[]> {
  const rows = await client
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, "ADMIN"), eq(users.isActive, true)));
  return rows.map((r) => r.id);
}

/** Active COORDINATOR users mapped to any of the given programmes. */
export async function getCoordinatorIdsForProgrammes(
  programmeIds: readonly string[],
  client: DbClient = db,
): Promise<string[]> {
  if (programmeIds.length === 0) return [];
  const rows = await client
    .select({ userId: programmeCoordinators.userId })
    .from(programmeCoordinators)
    .innerJoin(users, eq(users.id, programmeCoordinators.userId))
    .where(
      and(
        inArray(programmeCoordinators.programmeId, [...new Set(programmeIds)]),
        eq(users.role, "COORDINATOR"),
        eq(users.isActive, true),
      ),
    );
  return [...new Set(rows.map((r) => r.userId))];
}

// ---------------------------------------------------------------------------
// Deadline reminders (FR-I3, BR-17)
// ---------------------------------------------------------------------------

/** Scheduled reminder moments for a deadline: 08:00 Colombo, 3 days and 1 day before. */
export function reminderMomentsFor(dueAt: Date): Date[] {
  const dueDate = colomboDateString(dueAt);
  return REMINDER_OFFSET_DAYS.map((offset) =>
    colomboToUtc(addDays(dueDate, -offset), REMINDER_HOUR),
  );
}

/**
 * Deletes unsent reminders for a deadline and schedules pending reminders for
 * the new due date. Used on publish and reschedule (FR-I3).
 */
export async function regenerateRemindersForDeadline(
  client: DbClient,
  input: {
    activityId: string;
    dueAt: Date;
    studentIds: readonly string[];
    now?: Date;
  },
): Promise<{ deleted: number; scheduled: number }> {
  const now = input.now ?? new Date();
  const deleted = await client
    .delete(reminders)
    .where(and(eq(reminders.activityId, input.activityId), isNull(reminders.sentAt)))
    .returning({ id: reminders.id });

  const moments = reminderMomentsFor(input.dueAt).filter(
    (m) => m.getTime() > now.getTime(),
  );
  if (moments.length === 0 || input.studentIds.length === 0) {
    return { deleted: deleted.length, scheduled: 0 };
  }

  const rows = input.studentIds.flatMap((userId) =>
    moments.map((remindAt) => ({ activityId: input.activityId, userId, remindAt })),
  );
  const inserted = await client
    .insert(reminders)
    .values(rows)
    .onConflictDoNothing()
    .returning({ id: reminders.id });
  return { deleted: deleted.length, scheduled: inserted.length };
}

/** Deletes unsent reminders for a cancelled deadline. */
export async function deleteUnsentReminders(
  client: DbClient,
  activityId: string,
): Promise<number> {
  const deleted = await client
    .delete(reminders)
    .where(and(eq(reminders.activityId, activityId), isNull(reminders.sentAt)))
    .returning({ id: reminders.id });
  return deleted.length;
}

export type ReminderJobResult = {
  runAt: string;
  newlyScheduled: number;
  sent: number;
};

/**
 * Daily reminder job (idempotent):
 *  1. ensures pending reminders exist for upcoming PUBLISHED deadlines
 *     (self-healing for late enrolments and first runs);
 *  2. sends every reminder whose scheduled moment is due, marking it sent.
 * If the job runs late, reminders still owed are sent (catch-up).
 */
export async function runReminderJob(now: Date = new Date()): Promise<ReminderJobResult> {
  return db.transaction(async (tx) => {
    // Step 1: self-heal pending reminder rows.
    const upcoming = await tx
      .select({
        id: activities.id,
        dueAt: activities.dueAt,
      })
      .from(activities)
      .where(
        and(
          eq(activities.status, "PUBLISHED"),
          eq(activities.schedulingKind, "DEADLINE"),
          sql`${activities.dueAt} > ${now.toISOString()}::timestamptz`,
        ),
      );

    let newlyScheduled = 0;
    for (const deadline of upcoming) {
      if (!deadline.dueAt) continue;
      const moments = reminderMomentsFor(deadline.dueAt).filter(
        (m) => m.getTime() > now.getTime(),
      );
      if (moments.length === 0) continue;
      const studentIds = await getEnrolledStudentIds(deadline.id, tx);
      if (studentIds.length === 0) continue;
      const rows = studentIds.flatMap((userId) =>
        moments.map((remindAt) => ({
          activityId: deadline.id,
          userId,
          remindAt,
        })),
      );
      const inserted = await tx
        .insert(reminders)
        .values(rows)
        .onConflictDoNothing()
        .returning({ id: reminders.id });
      newlyScheduled += inserted.length;
    }

    // Step 2: send due reminders (row-locked so concurrent runs are safe).
    const due = await tx
      .select({
        reminderId: reminders.id,
        userId: reminders.userId,
        activityId: reminders.activityId,
        remindAt: reminders.remindAt,
        title: activities.title,
        dueAt: activities.dueAt,
        hours: activities.estimatedHours,
        courseCode: courses.code,
        courseTitle: courses.title,
      })
      .from(reminders)
      .innerJoin(activities, eq(activities.id, reminders.activityId))
      .innerJoin(courseOfferings, eq(courseOfferings.id, activities.offeringId))
      .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
      .where(
        and(
          isNull(reminders.sentAt),
          lte(reminders.remindAt, now),
          eq(activities.status, "PUBLISHED"),
          eq(activities.schedulingKind, "DEADLINE"),
        ),
      )
      .for("update", { of: reminders, skipLocked: true });

    let sent = 0;
    const sentIds: string[] = [];
    const rows: NewNotification[] = [];
    for (const row of due) {
      if (!row.dueAt) continue;
      sentIds.push(row.reminderId);
      const hours = row.hours ?? 0;
      rows.push({
        userId: row.userId,
        type: "DEADLINE_REMINDER",
        title: `Deadline reminder: ${row.title} (${row.courseCode})`,
        message: `"${row.title}" (${row.courseCode} ${row.courseTitle}) is due on ${formatColomboDateTime(row.dueAt)}. Estimated effort: ${hours} h.`,
        link: "/calendar",
        createdAt: now,
      });
    }
    if (rows.length > 0) {
      await tx.insert(notifications).values(rows);
      sent = rows.length;
    }
    if (sentIds.length > 0) {
      await tx
        .update(reminders)
        .set({ sentAt: now })
        .where(inArray(reminders.id, sentIds));
    }

    return { runAt: now.toISOString(), newlyScheduled, sent };
  });
}
