/**
 * UniSync demo seed.
 *
 * Creates a complete, realistic demo dataset around "today" (Asia/Colombo):
 *  - programme, active term, workload settings
 *  - coordinator (also lecturer), 3 lecturers, 30 students, enrolments
 *  - 4 course offerings with weekly published sessions
 *  - the proposal's clash scenario: IT2010 Mon 10:00-12:00 vs IT2020 Mon 11:00-13:00
 *    (shared students S10-S25)
 *  - a harmless overlap with no shared students (IT2030 vs IT2040 labs)
 *  - a rescheduled tutorial with history + notifications
 *  - an override log entry + admin/coordinator notification
 *  - upcoming deadlines arranged to trigger WORKLOAD medium/high
 *  - draft activities ready for conflict-warning demos
 *  - a student conflict report with confirmations
 *
 * WARNING: this script truncates all UniSync tables before inserting.
 * It refuses to run when NODE_ENV=production unless ALLOW_PROD_SEED=true.
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import { sql } from "drizzle-orm";
import { db, pgClient } from "./index";
import * as t from "./schema";
import type { ActivityType } from "./schema";
import {
  addDays,
  colomboDateString,
  colomboToUtc,
  eachDateInclusive,
  isoWeekdayFromDateString,
  startOfWeekDateString,
  formatColomboDateRange,
} from "../lib/time";

const DEMO_PASSWORD = "Password@123";

const STUDENT_NAMES = [
  "Tharindu Perera",
  "Nethmi Silva",
  "Kavindu Fernando",
  "Sachini Wijesuriya",
  "Dulanjana Bandara",
  "Imesha Rathnayake",
  "Chamath Kumara",
  "Piumi Dissanayake",
  "Ravindu Herath",
  "Shanika Gunasekara",
  "Isuru Weerasinghe",
  "Hasini Jayawardena",
  "Lahiru Mendis",
  "Tharushi Karunaratne",
  "Nuwan Abeysekara",
  "Anjali Ekanayake",
  "Pasindu Senanayake",
  "Dinesha Rajapaksha",
  "Kavishka Madushan",
  "Ruwani Peiris",
  "Malith De Alwis",
  "Sanduni Wickramasinghe",
  "Ashen Rodrigo",
  "Dilini Samaraweera",
  "Janith Ranasinghe",
  "Thilini Amarasinghe",
  "Supun Kularatne",
  "Nirasha Pathirana",
  "Yasiru Liyanage",
  "Udari Attanayake",
];

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Seed failed: ${message}`);
}

async function main() {
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_PROD_SEED !== "true") {
    throw new Error(
      "Refusing to seed in production without ALLOW_PROD_SEED=true",
    );
  }

  console.log("Clearing existing data...");
  await db.execute(sql`
    TRUNCATE TABLE
      audit_logs, workload_settings, reminders, notifications,
      conflict_report_confirmations, conflict_reports,
      activity_history, conflict_overrides, activities, activity_series,
      enrollments, programme_coordinators, offering_lecturers, sessions,
      users, course_offerings, courses, terms, programmes
    RESTART IDENTITY CASCADE
  `);

  const passwordHash = bcrypt.hashSync(DEMO_PASSWORD, 10);

  // -------------------------------------------------------------------------
  // Dates (all relative to today in Asia/Colombo so the demo never goes stale)
  // -------------------------------------------------------------------------
  const today = colomboDateString();
  const thisMonday = startOfWeekDateString(today);
  const termStart = addDays(thisMonday, -21); // 3 weeks ago
  const termEnd = addDays(termStart, 104); // 15 weeks total
  const nextMonday = addDays(thisMonday, 7);
  const seededPublishMoment = colomboToUtc(addDays(termStart, -2), "09:00");

  // -------------------------------------------------------------------------
  // Programme, term, users
  // -------------------------------------------------------------------------
  const [programme] = await db
    .insert(t.programmes)
    .values({ code: "BSIT", name: "BSc (Hons) Information Technology" })
    .returning();

  const [term] = await db
    .insert(t.terms)
    .values({
      name: `${today.slice(0, 4)} Semester 1`,
      startDate: termStart,
      endDate: termEnd,
      isActive: true,
    })
    .returning();

  const staffRows = await db
    .insert(t.users)
    .values([
      { email: "admin@unisync.test", fullName: "Academic Admin", role: "ADMIN" as const },
      { email: "nimal@unisync.test", fullName: "Dr. Nimal Perera", role: "COORDINATOR" as const },
      { email: "kasun@unisync.test", fullName: "Dr. Kasun Silva", role: "LECTURER" as const },
      { email: "amaya@unisync.test", fullName: "Ms. Amaya Fernando", role: "LECTURER" as const },
      { email: "ruwan@unisync.test", fullName: "Dr. Ruwan Jayasuriya", role: "LECTURER" as const },
    ].map((u) => ({ ...u, passwordHash, mustChangePassword: false })))
    .returning();

  const staffByEmail = new Map(staffRows.map((u) => [u.email, u]));
  const admin = staffByEmail.get("admin@unisync.test")!;
  const nimal = staffByEmail.get("nimal@unisync.test")!;
  const kasun = staffByEmail.get("kasun@unisync.test")!;
  const amaya = staffByEmail.get("amaya@unisync.test")!;
  const ruwan = staffByEmail.get("ruwan@unisync.test")!;
  check(admin && nimal && kasun && amaya && ruwan, "staff accounts");

  const studentRowsRaw = await db
    .insert(t.users)
    .values(
      STUDENT_NAMES.map((fullName, i) => ({
        email: `student${i + 1}@unisync.test`,
        passwordHash,
        fullName,
        role: "STUDENT" as const,
        registrationNo: `IT/2023/${String(i + 1).padStart(3, "0")}`,
        programmeId: programme.id,
        mustChangePassword: false,
      })),
    )
    .returning();
  const students = [...studentRowsRaw].sort((a, b) =>
    (a.registrationNo ?? "").localeCompare(b.registrationNo ?? ""),
  );
  /** 1-based inclusive slice of students, e.g. studentsRange(10, 25). */
  const studentsRange = (from: number, to: number) => students.slice(from - 1, to);

  await db.insert(t.programmeCoordinators).values({
    programmeId: programme.id,
    userId: nimal.id,
  });

  await db.insert(t.workloadSettings).values({
    termId: term.id,
    updatedBy: admin.id,
  });

  // -------------------------------------------------------------------------
  // Courses, offerings, lecturers, enrolments
  // -------------------------------------------------------------------------
  const courseRows = await db
    .insert(t.courses)
    .values([
      { programmeId: programme.id, code: "IT2010", title: "Data Structures & Algorithms", credits: 3 },
      { programmeId: programme.id, code: "IT2020", title: "Database Management Systems", credits: 3 },
      { programmeId: programme.id, code: "IT2030", title: "Software Engineering", credits: 3 },
      { programmeId: programme.id, code: "IT2040", title: "Computer Networks", credits: 3 },
    ])
    .returning();
  const courseByCode = new Map(courseRows.map((c) => [c.code, c]));

  const offeringRows = await db
    .insert(t.courseOfferings)
    .values(
      ["IT2010", "IT2020", "IT2030", "IT2040"].map((code) => ({
        courseId: courseByCode.get(code)!.id,
        termId: term.id,
        section: "Main",
      })),
    )
    .returning();
  const offeringByCode = new Map(
    offeringRows.map((o) => [
      courseRows.find((c) => c.id === o.courseId)!.code,
      o,
    ]),
  );
  const off = (code: string) => offeringByCode.get(code)!;

  await db.insert(t.offeringLecturers).values([
    { offeringId: off("IT2010").id, lecturerId: nimal.id },
    { offeringId: off("IT2020").id, lecturerId: kasun.id },
    { offeringId: off("IT2030").id, lecturerId: amaya.id },
    { offeringId: off("IT2040").id, lecturerId: ruwan.id },
  ]);

  const enrollmentValues: { offeringId: string; studentId: string }[] = [];
  for (const s of studentsRange(1, 25)) {
    enrollmentValues.push({ offeringId: off("IT2010").id, studentId: s.id });
  }
  for (const s of studentsRange(10, 30)) {
    enrollmentValues.push({ offeringId: off("IT2020").id, studentId: s.id });
  }
  for (const s of studentsRange(1, 15)) {
    enrollmentValues.push({ offeringId: off("IT2030").id, studentId: s.id });
  }
  for (const s of studentsRange(16, 30)) {
    enrollmentValues.push({ offeringId: off("IT2040").id, studentId: s.id });
  }
  await db.insert(t.enrollments).values(enrollmentValues);

  // -------------------------------------------------------------------------
  // Helpers for activities
  // -------------------------------------------------------------------------
  const historyRows: (typeof t.activityHistory.$inferInsert)[] = [];
  const notificationRows: (typeof t.notifications.$inferInsert)[] = [];

  type PublishedSeriesResult = {
    seriesId: string;
    activities: (typeof t.activities.$inferSelect)[];
  };

  async function createPublishedSeries(input: {
    offeringId: string;
    type: ActivityType;
    title: string;
    location?: string;
    description?: string;
    weekday: number; // 1 = Monday ... 7 = Sunday
    startTime: string;
    endTime: string;
    lecturerId: string;
    createdBy: string;
    startDate?: string;
    endDate?: string;
  }): Promise<PublishedSeriesResult> {
    const seriesStart = input.startDate ?? termStart;
    const seriesEnd = input.endDate ?? termEnd;
    const dates = eachDateInclusive(seriesStart, seriesEnd).filter(
      (d) => isoWeekdayFromDateString(d) === input.weekday,
    );
    check(dates.length > 0, `no dates generated for series ${input.title}`);

    const [series] = await db
      .insert(t.activitySeries)
      .values({
        offeringId: input.offeringId,
        createdBy: input.createdBy,
        type: input.type,
        title: input.title,
        description: input.description ?? null,
        location: input.location ?? null,
        startTime: input.startTime,
        durationMinutes:
          Math.round(
            (colomboToUtc(seriesStart, input.endTime).getTime() -
              colomboToUtc(seriesStart, input.startTime).getTime()) /
              60_000,
          ),
        daysOfWeek: [input.weekday],
        startDate: seriesStart,
        endDate: seriesEnd,
        lecturerId: input.lecturerId,
      })
      .returning();

    const rows = dates.map((d) => ({
      offeringId: input.offeringId,
      seriesId: series.id,
      type: input.type,
      schedulingKind: "SESSION" as const,
      title: input.title,
      description: input.description ?? null,
      location: input.location ?? null,
      startAt: colomboToUtc(d, input.startTime),
      endAt: colomboToUtc(d, input.endTime),
      lecturerId: input.lecturerId,
      status: "PUBLISHED" as const,
      createdBy: input.createdBy,
      updatedBy: input.createdBy,
      publishedAt: seededPublishMoment,
      createdAt: seededPublishMoment,
      updatedAt: seededPublishMoment,
    }));
    const inserted = await db.insert(t.activities).values(rows).returning();

    for (const a of inserted) {
      historyRows.push({
        activityId: a.id,
        action: "PUBLISHED",
        newStartAt: a.startAt,
        newEndAt: a.endAt,
        newStatus: "PUBLISHED",
        newLocation: a.location,
        changedBy: input.createdBy,
        changedAt: seededPublishMoment,
      });
    }

    return { seriesId: series.id, activities: inserted };
  }

  async function createPublishedDeadline(input: {
    offeringId: string;
    title: string;
    dueDate: string;
    dueTime?: string;
    estimatedHours: number;
    lecturerId: string;
    createdBy: string;
    description?: string;
    type?: ActivityType;
  }) {
    const dueAt = colomboToUtc(input.dueDate, input.dueTime ?? "23:59");
    const [activity] = await db
      .insert(t.activities)
      .values({
        offeringId: input.offeringId,
        type: input.type ?? "ASSIGNMENT",
        schedulingKind: "DEADLINE",
        title: input.title,
        description: input.description ?? null,
        dueAt,
        estimatedHours: input.estimatedHours,
        lecturerId: input.lecturerId,
        status: "PUBLISHED",
        createdBy: input.createdBy,
        updatedBy: input.createdBy,
        publishedAt: seededPublishMoment,
        createdAt: seededPublishMoment,
        updatedAt: seededPublishMoment,
      })
      .returning();

    historyRows.push({
      activityId: activity.id,
      action: "PUBLISHED",
      newDueAt: dueAt,
      newStatus: "PUBLISHED",
      changedBy: input.createdBy,
      changedAt: seededPublishMoment,
    });
    return activity;
  }

  // -------------------------------------------------------------------------
  // Published sessions (weekly series)
  // -------------------------------------------------------------------------
  // IT2010 - Data Structures (Nimal): Mon 10:00-12:00, Thu 14:00-15:00
  const dsLecture = await createPublishedSeries({
    offeringId: off("IT2010").id,
    type: "LECTURE",
    title: "Data Structures Lecture",
    location: "Lecture Hall A301",
    weekday: 1,
    startTime: "10:00",
    endTime: "12:00",
    lecturerId: nimal.id,
    createdBy: nimal.id,
  });
  await createPublishedSeries({
    offeringId: off("IT2010").id,
    type: "TUTORIAL",
    title: "Data Structures Tutorial",
    location: "Room A305",
    weekday: 4,
    startTime: "14:00",
    endTime: "15:00",
    lecturerId: nimal.id,
    createdBy: nimal.id,
  });

  // IT2020 - Databases (Kasun): Mon 11:00-13:00 (clashes with IT2010), Fri 10:00-12:00 lab
  const dbLecture = await createPublishedSeries({
    offeringId: off("IT2020").id,
    type: "LECTURE",
    title: "Database Systems Lecture",
    location: "Lecture Hall A301",
    weekday: 1,
    startTime: "11:00",
    endTime: "13:00",
    lecturerId: kasun.id,
    createdBy: kasun.id,
  });
  await createPublishedSeries({
    offeringId: off("IT2020").id,
    type: "LAB",
    title: "Database Lab",
    location: "Computer Lab 2",
    weekday: 5,
    startTime: "10:00",
    endTime: "12:00",
    lecturerId: kasun.id,
    createdBy: kasun.id,
  });

  // IT2030 - Software Engineering (Amaya): Wed 09:00-11:00, Wed 14:00-15:00 tutorial
  await createPublishedSeries({
    offeringId: off("IT2030").id,
    type: "LECTURE",
    title: "Software Engineering Lecture",
    location: "Lecture Hall B201",
    weekday: 3,
    startTime: "09:00",
    endTime: "11:00",
    lecturerId: amaya.id,
    createdBy: amaya.id,
  });
  const seTutorial = await createPublishedSeries({
    offeringId: off("IT2030").id,
    type: "TUTORIAL",
    title: "Software Engineering Tutorial",
    location: "Room B204",
    weekday: 3,
    startTime: "14:00",
    endTime: "15:00",
    lecturerId: amaya.id,
    createdBy: amaya.id,
  });

  // IT2040 - Networks (Ruwan): Tue 09:00-11:00 lecture, Wed 10:00-12:00 lab
  // (Wed lab overlaps IT2030 lecture but shares no students and has a different lecturer.)
  await createPublishedSeries({
    offeringId: off("IT2040").id,
    type: "LECTURE",
    title: "Computer Networks Lecture",
    location: "Lecture Hall C101",
    weekday: 2,
    startTime: "09:00",
    endTime: "11:00",
    lecturerId: ruwan.id,
    createdBy: ruwan.id,
  });
  await createPublishedSeries({
    offeringId: off("IT2040").id,
    type: "LAB",
    title: "Networks Lab",
    location: "Lab 3",
    weekday: 3,
    startTime: "10:00",
    endTime: "12:00",
    lecturerId: ruwan.id,
    createdBy: ruwan.id,
  });

  // -------------------------------------------------------------------------
  // Rescheduled tutorial with history + notifications
  // -------------------------------------------------------------------------
  const thisWednesday = addDays(thisMonday, 2);
  const rescheduledFrom = seTutorial.activities.find(
    (a) => colomboDateString(a.startAt!) === thisWednesday,
  );
  check(rescheduledFrom, "IT2030 tutorial instance for this week");
  const newTutorialStart = colomboToUtc(addDays(thisMonday, 4), "13:00"); // Friday 13:00
  const newTutorialEnd = colomboToUtc(addDays(thisMonday, 4), "14:00");
  const rescheduleReason = "Room B204 unavailable due to a faculty meeting";

  await db
    .update(t.activities)
    .set({
      startAt: newTutorialStart,
      endAt: newTutorialEnd,
      updatedBy: amaya.id,
      updatedAt: new Date(),
      version: rescheduledFrom.version + 1,
    })
    .where(sql`${t.activities.id} = ${rescheduledFrom.id}`);

  rescheduledFrom.startAt = newTutorialStart;
  rescheduledFrom.endAt = newTutorialEnd;

  historyRows.push({
    activityId: rescheduledFrom.id,
    action: "RESCHEDULED",
    oldStartAt: colomboToUtc(thisWednesday, "14:00"),
    oldEndAt: colomboToUtc(thisWednesday, "15:00"),
    newStartAt: newTutorialStart,
    newEndAt: newTutorialEnd,
    oldStatus: "PUBLISHED",
    newStatus: "PUBLISHED",
    oldLocation: "Room B204",
    newLocation: "Room B204",
    reason: rescheduleReason,
    changedBy: amaya.id,
  });

  const rescheduleMessage = `Software Engineering Tutorial moved from ${formatColomboDateRange(
    colomboToUtc(thisWednesday, "14:00"),
    colomboToUtc(thisWednesday, "15:00"),
  )} to ${formatColomboDateRange(newTutorialStart, newTutorialEnd)}. Reason: ${rescheduleReason}.`;
  for (const s of studentsRange(1, 15)) {
    notificationRows.push({
      userId: s.id,
      type: "ACTIVITY_RESCHEDULED",
      title: "Tutorial rescheduled: Software Engineering",
      message: rescheduleMessage,
      link: "/calendar",
    });
  }

  // -------------------------------------------------------------------------
  // Override example: extra IT2020 tutorial next Monday 11:30-12:30
  // (clashes with IT2010 lecture 10:00-12:00, 16 shared students)
  // -------------------------------------------------------------------------
  const dsLectureNextMonday = dsLecture.activities.find(
    (a) => colomboDateString(a.startAt!) === nextMonday,
  );
  const dbLectureNextMonday = dbLecture.activities.find(
    (a) => colomboDateString(a.startAt!) === nextMonday,
  );
  check(dsLectureNextMonday && dbLectureNextMonday, "next Monday lecture instances");

  const extraStart = colomboToUtc(nextMonday, "11:30");
  const extraEnd = colomboToUtc(nextMonday, "12:30");
  const overrideReason =
    "Exam revision tutorial fixed by the department; students will be given the recording.";

  const [extraTutorial] = await db
    .insert(t.activities)
    .values({
      offeringId: off("IT2020").id,
      type: "TUTORIAL",
      schedulingKind: "SESSION",
      title: "Extra Tutorial: Exam Revision",
      description: "Optional revision session for the mid-semester examination.",
      location: "Room B204",
      startAt: extraStart,
      endAt: extraEnd,
      lecturerId: kasun.id,
      status: "PUBLISHED",
      createdBy: kasun.id,
      updatedBy: kasun.id,
      publishedAt: new Date(),
    })
    .returning();

  const [override] = await db
    .insert(t.conflictOverrides)
    .values({
      activityId: extraTutorial.id,
      conflictingActivityId: dsLectureNextMonday.id,
      kind: "CONFLICT",
      reason: overrideReason,
      overriddenBy: kasun.id,
    })
    .returning();

  historyRows.push({
    activityId: extraTutorial.id,
    action: "PUBLISHED",
    newStartAt: extraStart,
    newEndAt: extraEnd,
    newStatus: "PUBLISHED",
    newLocation: "Room B204",
    overrideId: override.id,
    changedBy: kasun.id,
    changedAt: new Date(),
  });

  const overrideMessage = `Dr. Kasun Silva published "Extra Tutorial: Exam Revision" (IT2020) on ${formatColomboDateRange(
    extraStart,
    extraEnd,
  )}, which overlaps "Data Structures Lecture" (IT2010). Reason: ${overrideReason}`;
  notificationRows.push(
    {
      userId: admin.id,
      type: "CONFLICT_OVERRIDE",
      title: "Conflict override used",
      message: overrideMessage,
      link: "/admin/overrides",
    },
    {
      userId: nimal.id,
      type: "CONFLICT_OVERRIDE",
      title: "Conflict override used",
      message: overrideMessage,
      link: "/overrides",
    },
  );

  // -------------------------------------------------------------------------
  // Draft activities for live demo
  // -------------------------------------------------------------------------
  async function createDraft(input: {
    offeringId: string;
    type: ActivityType;
    title: string;
    description?: string;
    location?: string;
    startAt?: Date;
    endAt?: Date;
    dueAt?: Date;
    estimatedHours?: number;
    lecturerId: string;
    createdBy: string;
  }) {
    const [activity] = await db
      .insert(t.activities)
      .values({
        offeringId: input.offeringId,
        type: input.type,
        schedulingKind: input.dueAt ? "DEADLINE" : "SESSION",
        title: input.title,
        description: input.description ?? null,
        location: input.location ?? null,
        startAt: input.startAt ?? null,
        endAt: input.endAt ?? null,
        dueAt: input.dueAt ?? null,
        estimatedHours: input.estimatedHours ?? null,
        lecturerId: input.lecturerId,
        status: "DRAFT",
        createdBy: input.createdBy,
        updatedBy: input.createdBy,
      })
      .returning();
    historyRows.push({
      activityId: activity.id,
      action: "CREATED",
      changedBy: input.createdBy,
      changedAt: new Date(),
    });
    return activity;
  }

  // Draft that WILL conflict when published: next Monday 10:30-11:30 overlaps IT2010 lecture.
  await createDraft({
    offeringId: off("IT2020").id,
    type: "TUTORIAL",
    title: "Tutorial 1",
    description: "Draft tutorial — try publishing it to see the conflict warning.",
    location: "Room B204",
    startAt: colomboToUtc(nextMonday, "10:30"),
    endAt: colomboToUtc(nextMonday, "11:30"),
    lecturerId: kasun.id,
    createdBy: kasun.id,
  });

  // Draft with no conflicts when published: next Wednesday 10:00-11:30
  // (overlaps IT2040 lab, but no shared students and a different lecturer).
  await createDraft({
    offeringId: off("IT2030").id,
    type: "PRESENTATION",
    title: "Guest Lecture: Agile in Industry",
    description: "Industry guest speaker session.",
    location: "Lecture Hall B201",
    startAt: colomboToUtc(addDays(thisMonday, 9), "10:00"),
    endAt: colomboToUtc(addDays(thisMonday, 9), "11:30"),
    lecturerId: amaya.id,
    createdBy: amaya.id,
  });

  // -------------------------------------------------------------------------
  // Deadlines (workload scenario)
  // -------------------------------------------------------------------------
  // This week: Tue IT2020, Wed IT2010, Thu IT2030, Fri IT2040 -> 3+ each for many students.
  await createPublishedDeadline({
    offeringId: off("IT2020").id,
    title: "Assignment 1: ER Modelling & Normalisation",
    dueDate: addDays(thisMonday, 1),
    estimatedHours: 4,
    lecturerId: kasun.id,
    createdBy: kasun.id,
  });
  await createPublishedDeadline({
    offeringId: off("IT2010").id,
    title: "Assignment 1: Balanced Trees and Hashing",
    dueDate: addDays(thisMonday, 2),
    estimatedHours: 4,
    lecturerId: nimal.id,
    createdBy: nimal.id,
  });
  await createPublishedDeadline({
    offeringId: off("IT2030").id,
    title: "Assignment 1: Requirements Specification",
    dueDate: addDays(thisMonday, 3),
    estimatedHours: 4,
    lecturerId: amaya.id,
    createdBy: amaya.id,
  });
  await createPublishedDeadline({
    offeringId: off("IT2040").id,
    title: "Assignment 1: Subnetting and Routing",
    dueDate: addDays(thisMonday, 4),
    estimatedHours: 3,
    lecturerId: ruwan.id,
    createdBy: ruwan.id,
  });
  // Next Monday: a second IT2030 deadline -> 4 deadlines within 7 days for S1-S15 (HIGH).
  await createPublishedDeadline({
    offeringId: off("IT2030").id,
    title: "Assignment 2: Test Plan",
    dueDate: nextMonday,
    estimatedHours: 4,
    lecturerId: amaya.id,
    createdBy: amaya.id,
  });
  // Following week: lighter load.
  await createPublishedDeadline({
    offeringId: off("IT2010").id,
    title: "Assignment 2: Graph Algorithms",
    dueDate: addDays(thisMonday, 10),
    estimatedHours: 5,
    lecturerId: nimal.id,
    createdBy: nimal.id,
  });
  await createPublishedDeadline({
    offeringId: off("IT2020").id,
    title: "Assignment 2: Query Optimisation",
    dueDate: addDays(thisMonday, 11),
    estimatedHours: 5,
    lecturerId: kasun.id,
    createdBy: kasun.id,
  });

  // -------------------------------------------------------------------------
  // Student conflict report on next Monday's IT2010 vs IT2020 lecture clash
  // -------------------------------------------------------------------------
  const [pairLow, pairHigh] =
    dsLectureNextMonday.id < dbLectureNextMonday.id
      ? [dsLectureNextMonday.id, dbLectureNextMonday.id]
      : [dbLectureNextMonday.id, dsLectureNextMonday.id];

  const reporter = students[9]; // student10 — enrolled in IT2010 and IT2020
  const [report] = await db
    .insert(t.conflictReports)
    .values({
      pairLowActivityId: pairLow,
      pairHighActivityId: pairHigh,
      reporterId: reporter.id,
      description:
        "Both lectures are scheduled on Monday at overlapping times and I cannot attend the last hour of either class.",
      status: "OPEN",
    })
    .returning();

  await db.insert(t.conflictReportConfirmations).values(
    [10, 11, 12].map((i) => ({
      reportId: report.id,
      studentId: students[i].id, // students 11, 12, 13
    })),
  );

  const reportMessage =
    "A student reported a clash between Data Structures Lecture (IT2010) and Database Systems Lecture (IT2020) on " +
    `${formatColomboDateRange(
      dsLectureNextMonday.startAt!,
      dbLectureNextMonday.endAt!,
    )}. It currently has 3 confirmations.`;
  const reportRecipients = new Map<string, string>([
    [admin.id, "/admin/reports"],
    [nimal.id, "/reports"],
    [kasun.id, "/reports"],
  ]);
  for (const [userId, link] of reportRecipients) {
    notificationRows.push({
      userId,
      type: "CONFLICT_REPORT_SUBMITTED",
      title: "New conflict report",
      message: reportMessage,
      link,
    });
  }

  // -------------------------------------------------------------------------
  // Persist history and notifications
  // -------------------------------------------------------------------------
  await db.insert(t.activityHistory).values(historyRows);
  if (notificationRows.length > 0) {
    await db.insert(t.notifications).values(notificationRows);
  }

  // -------------------------------------------------------------------------
  // Summary
  // -------------------------------------------------------------------------
  console.log("\nUniSync demo data seeded.");
  console.log(`Term: ${term.name} (${termStart} to ${termEnd}), active. Today: ${today}`);
  console.log("\nDemo accounts (password for all: Password@123)");
  console.log("  Admin:       admin@unisync.test");
  console.log("  Coordinator: nimal@unisync.test  (also lectures IT2010, coordinates BSIT)");
  console.log("  Lecturer:    kasun@unisync.test  (IT2020)");
  console.log("  Lecturer:    amaya@unisync.test  (IT2030)");
  console.log("  Lecturer:    ruwan@unisync.test  (IT2040)");
  console.log("  Students:    student1@unisync.test ... student30@unisync.test");
  console.log("\nDemo clashes:");
  console.log("  - IT2010 Mon 10:00-12:00 vs IT2020 Mon 11:00-13:00 (16 shared students)");
  console.log("  - IT2020 'Extra Tutorial: Exam Revision' next Monday 11:30-12:30 (published with override)");
  console.log("  - Draft IT2020 'Tutorial 1' next Monday 10:30-11:30 (publish to see the warning)");
  console.log("  - IT2030 lecture vs IT2040 lab on Wednesday (no shared students -> not a conflict)");
  console.log("\nVolume:");
  console.log(`  Users: ${staffRows.length + students.length}, enrolments: ${enrollmentValues.length}`);
  console.log(`  History rows: ${historyRows.length}, notifications: ${notificationRows.length}`);
}

main()
  .then(async () => {
    await pgClient.end();
    process.exit(0);
  })
  .catch(async (error) => {
    console.error(error);
    await pgClient.end().catch(() => undefined);
    process.exit(1);
  });
