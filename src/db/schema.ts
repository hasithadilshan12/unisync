import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

export const userRoleEnum = pgEnum("user_role", [
  "STUDENT",
  "LECTURER",
  "COORDINATOR",
  "ADMIN",
]);

export const activityTypeEnum = pgEnum("activity_type", [
  "LECTURE",
  "TUTORIAL",
  "LAB",
  "PRESENTATION",
  "EXAM",
  "QUIZ",
  "OTHER_SESSION",
  "ASSIGNMENT",
  "OTHER_DEADLINE",
]);

export const schedulingKindEnum = pgEnum("scheduling_kind", [
  "SESSION",
  "DEADLINE",
]);

export const activityStatusEnum = pgEnum("activity_status", [
  "DRAFT",
  "PUBLISHED",
  "CANCELLED",
]);

export const reportStatusEnum = pgEnum("report_status", [
  "OPEN",
  "UNDER_REVIEW",
  "RESOLVED",
  "DISMISSED",
]);

export const overrideKindEnum = pgEnum("override_kind", ["CONFLICT", "WORKLOAD"]);

export const historyActionEnum = pgEnum("history_action", [
  "CREATED",
  "UPDATED",
  "PUBLISHED",
  "RESCHEDULED",
  "CANCELLED",
]);

// ---------------------------------------------------------------------------
// Academic structure
// ---------------------------------------------------------------------------

export const programmes = pgTable(
  "programmes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: varchar("code", { length: 20 }).notNull(),
    name: varchar("name", { length: 150 }).notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("programmes_code_unique").on(t.code)],
);

export const terms = pgTable(
  "terms",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 100 }).notNull(),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    isActive: boolean("is_active").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("terms_name_unique").on(t.name),
    // At most one active term at a time.
    uniqueIndex("terms_single_active_unique").on(t.isActive).where(sql`${t.isActive} = true`),
    check("terms_date_range_check", sql`${t.endDate} > ${t.startDate}`),
  ],
);

export const courses = pgTable(
  "courses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    programmeId: uuid("programme_id")
      .notNull()
      .references(() => programmes.id),
    code: varchar("code", { length: 20 }).notNull(),
    title: varchar("title", { length: 200 }).notNull(),
    credits: integer("credits").notNull().default(3),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("courses_code_unique").on(t.code),
    index("courses_programme_idx").on(t.programmeId),
  ],
);

export const courseOfferings = pgTable(
  "course_offerings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    courseId: uuid("course_id")
      .notNull()
      .references(() => courses.id),
    termId: uuid("term_id")
      .notNull()
      .references(() => terms.id),
    section: varchar("section", { length: 40 }).notNull().default("Main"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("course_offerings_course_term_section_unique").on(
      t.courseId,
      t.termId,
      t.section,
    ),
    index("course_offerings_term_idx").on(t.termId),
  ],
);

// ---------------------------------------------------------------------------
// Users, sessions, assignments and enrolments
// ---------------------------------------------------------------------------

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: varchar("email", { length: 254 }).notNull(),
    passwordHash: text("password_hash").notNull(),
    fullName: varchar("full_name", { length: 150 }).notNull(),
    role: userRoleEnum("role").notNull(),
    registrationNo: varchar("registration_no", { length: 40 }),
    programmeId: uuid("programme_id").references(() => programmes.id),
    contactNo: varchar("contact_no", { length: 30 }),
    isActive: boolean("is_active").notNull().default(true),
    mustChangePassword: boolean("must_change_password").notNull().default(false),
    failedLoginAttempts: integer("failed_login_attempts").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("users_email_unique").on(t.email),
    uniqueIndex("users_registration_no_unique")
      .on(t.registrationNo)
      .where(sql`${t.registrationNo} is not null`),
    index("users_role_idx").on(t.role),
    index("users_programme_idx").on(t.programmeId),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    ipAddress: varchar("ip_address", { length: 45 }),
    userAgent: varchar("user_agent", { length: 300 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("sessions_token_hash_unique").on(t.tokenHash),
    index("sessions_user_idx").on(t.userId),
  ],
);

export const offeringLecturers = pgTable(
  "offering_lecturers",
  {
    offeringId: uuid("offering_id")
      .notNull()
      .references(() => courseOfferings.id, { onDelete: "cascade" }),
    lecturerId: uuid("lecturer_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    assignedAt: timestamp("assigned_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.offeringId, t.lecturerId] }),
    index("offering_lecturers_lecturer_idx").on(t.lecturerId),
  ],
);

export const programmeCoordinators = pgTable(
  "programme_coordinators",
  {
    programmeId: uuid("programme_id")
      .notNull()
      .references(() => programmes.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    assignedAt: timestamp("assigned_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.programmeId, t.userId] }),
    index("programme_coordinators_user_idx").on(t.userId),
  ],
);

export const enrollments = pgTable(
  "enrollments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    offeringId: uuid("offering_id")
      .notNull()
      .references(() => courseOfferings.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("enrollments_offering_student_unique").on(t.offeringId, t.studentId),
    index("enrollments_student_idx").on(t.studentId),
  ],
);

// ---------------------------------------------------------------------------
// Activities, series, history and overrides
// ---------------------------------------------------------------------------

export const activitySeries = pgTable(
  "activity_series",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    offeringId: uuid("offering_id")
      .notNull()
      .references(() => courseOfferings.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    type: activityTypeEnum("type").notNull(),
    title: varchar("title", { length: 200 }).notNull(),
    description: text("description"),
    location: varchar("location", { length: 200 }),
    startTime: time("start_time").notNull(),
    durationMinutes: integer("duration_minutes").notNull(),
    daysOfWeek: integer("days_of_week").array().notNull(),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    lecturerId: uuid("lecturer_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("activity_series_offering_idx").on(t.offeringId),
    check("activity_series_duration_check", sql`${t.durationMinutes} > 0`),
    check("activity_series_date_range_check", sql`${t.endDate} >= ${t.startDate}`),
  ],
);

export const activities = pgTable(
  "activities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    offeringId: uuid("offering_id")
      .notNull()
      .references(() => courseOfferings.id, { onDelete: "cascade" }),
    seriesId: uuid("series_id").references(() => activitySeries.id, {
      onDelete: "set null",
    }),
    type: activityTypeEnum("type").notNull(),
    schedulingKind: schedulingKindEnum("scheduling_kind").notNull(),
    title: varchar("title", { length: 200 }).notNull(),
    description: text("description"),
    location: varchar("location", { length: 200 }),
    startAt: timestamp("start_at", { withTimezone: true }),
    endAt: timestamp("end_at", { withTimezone: true }),
    dueAt: timestamp("due_at", { withTimezone: true }),
    estimatedHours: doublePrecision("estimated_hours"),
    lecturerId: uuid("lecturer_id").references(() => users.id, { onDelete: "set null" }),
    status: activityStatusEnum("status").notNull().default("DRAFT"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    updatedBy: uuid("updated_by").references(() => users.id),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    version: integer("version").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("activities_offering_status_start_idx").on(t.offeringId, t.status, t.startAt),
    index("activities_offering_status_due_idx").on(t.offeringId, t.status, t.dueAt),
    index("activities_series_idx").on(t.seriesId),
    index("activities_lecturer_status_start_idx").on(t.lecturerId, t.status, t.startAt),
    index("activities_status_kind_due_idx").on(t.status, t.schedulingKind, t.dueAt),
    check(
      "activities_session_times_check",
      sql`${t.schedulingKind} <> 'SESSION' OR (${t.startAt} IS NOT NULL AND ${t.endAt} IS NOT NULL AND ${t.endAt} > ${t.startAt})`,
    ),
    check(
      "activities_deadline_fields_check",
      sql`${t.schedulingKind} <> 'DEADLINE' OR (${t.dueAt} IS NOT NULL AND ${t.estimatedHours} IS NOT NULL)`,
    ),
  ],
);

export const conflictOverrides = pgTable(
  "conflict_overrides",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    activityId: uuid("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    conflictingActivityId: uuid("conflicting_activity_id").references(() => activities.id, {
      onDelete: "set null",
    }),
    kind: overrideKindEnum("kind").notNull(),
    reason: text("reason").notNull(),
    overriddenBy: uuid("overridden_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("conflict_overrides_activity_idx").on(t.activityId),
    index("conflict_overrides_user_idx").on(t.overriddenBy),
  ],
);

export const activityHistory = pgTable(
  "activity_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    activityId: uuid("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    action: historyActionEnum("action").notNull(),
    oldStartAt: timestamp("old_start_at", { withTimezone: true }),
    oldEndAt: timestamp("old_end_at", { withTimezone: true }),
    oldDueAt: timestamp("old_due_at", { withTimezone: true }),
    newStartAt: timestamp("new_start_at", { withTimezone: true }),
    newEndAt: timestamp("new_end_at", { withTimezone: true }),
    newDueAt: timestamp("new_due_at", { withTimezone: true }),
    oldStatus: activityStatusEnum("old_status"),
    newStatus: activityStatusEnum("new_status"),
    oldLocation: varchar("old_location", { length: 200 }),
    newLocation: varchar("new_location", { length: 200 }),
    reason: text("reason"),
    overrideId: uuid("override_id").references(() => conflictOverrides.id, {
      onDelete: "set null",
    }),
    changedBy: uuid("changed_by")
      .notNull()
      .references(() => users.id),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("activity_history_activity_idx").on(t.activityId, t.changedAt)],
);

// ---------------------------------------------------------------------------
// Conflict reports
// ---------------------------------------------------------------------------

export const conflictReports = pgTable(
  "conflict_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pairLowActivityId: uuid("pair_low_activity_id")
      .notNull()
      .references(() => activities.id),
    pairHighActivityId: uuid("pair_high_activity_id")
      .notNull()
      .references(() => activities.id),
    reporterId: uuid("reporter_id")
      .notNull()
      .references(() => users.id),
    description: text("description").notNull(),
    status: reportStatusEnum("status").notNull().default("OPEN"),
    resolutionNote: text("resolution_note"),
    resolvedBy: uuid("resolved_by").references(() => users.id),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // At most one active (OPEN / UNDER_REVIEW) report per unordered activity pair.
    uniqueIndex("conflict_reports_active_pair_unique")
      .on(t.pairLowActivityId, t.pairHighActivityId)
      .where(sql`${t.status} in ('OPEN', 'UNDER_REVIEW')`),
    check(
      "conflict_reports_pair_order_check",
      sql`${t.pairLowActivityId} < ${t.pairHighActivityId}`,
    ),
    index("conflict_reports_status_idx").on(t.status),
    index("conflict_reports_reporter_idx").on(t.reporterId),
  ],
);

export const conflictReportConfirmations = pgTable(
  "conflict_report_confirmations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reportId: uuid("report_id")
      .notNull()
      .references(() => conflictReports.id, { onDelete: "cascade" }),
    studentId: uuid("student_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("conflict_report_confirmations_unique").on(t.reportId, t.studentId),
  ],
);

// ---------------------------------------------------------------------------
// Notifications, reminders, settings and audit
// ---------------------------------------------------------------------------

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: varchar("type", { length: 50 }).notNull(),
    title: varchar("title", { length: 200 }).notNull(),
    message: text("message").notNull(),
    link: varchar("link", { length: 300 }),
    isRead: boolean("is_read").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    readAt: timestamp("read_at", { withTimezone: true }),
  },
  (t) => [
    index("notifications_user_read_created_idx").on(t.userId, t.isRead, t.createdAt),
    index("notifications_user_created_idx").on(t.userId, t.createdAt),
  ],
);

export const reminders = pgTable(
  "reminders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    activityId: uuid("activity_id")
      .notNull()
      .references(() => activities.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    remindAt: timestamp("remind_at", { withTimezone: true }).notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("reminders_activity_user_time_unique").on(t.activityId, t.userId, t.remindAt),
    index("reminders_pending_idx").on(t.remindAt).where(sql`${t.sentAt} is null`),
  ],
);

export const workloadSettings = pgTable(
  "workload_settings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    termId: uuid("term_id")
      .notNull()
      .references(() => terms.id, { onDelete: "cascade" }),
    windowDays: integer("window_days").notNull().default(7),
    mediumDeadlineCount: integer("medium_deadline_count").notNull().default(3),
    highDeadlineCount: integer("high_deadline_count").notNull().default(4),
    mediumEffortHours: doublePrecision("medium_effort_hours").notNull().default(20),
    highEffortHours: doublePrecision("high_effort_hours").notNull().default(30),
    defaultHoursAssignment: doublePrecision("default_hours_assignment").notNull().default(4),
    defaultHoursOtherDeadline: doublePrecision("default_hours_other_deadline")
      .notNull()
      .default(2),
    suggestRangeDays: integer("suggest_range_days").notNull().default(14),
    dayStartTime: time("day_start_time").notNull().default("08:00:00"),
    dayEndTime: time("day_end_time").notNull().default("18:00:00"),
    allowedWeekdays: integer("allowed_weekdays")
      .array()
      .notNull()
      .default(sql`'{1,2,3,4,5,6}'`),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("workload_settings_term_unique").on(t.termId),
    check("workload_settings_window_check", sql`${t.windowDays} between 1 and 60`),
    check(
      "workload_settings_range_check",
      sql`${t.suggestRangeDays} between 1 and 30`,
    ),
  ],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    action: varchar("action", { length: 80 }).notNull(),
    entityType: varchar("entity_type", { length: 50 }).notNull(),
    entityId: varchar("entity_id", { length: 64 }),
    details: jsonb("details").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("audit_logs_created_idx").on(t.createdAt),
    index("audit_logs_user_idx").on(t.userId),
    index("audit_logs_entity_idx").on(t.entityType, t.entityId),
  ],
);

// ---------------------------------------------------------------------------
// Inferred types (select / insert) for use across services
// ---------------------------------------------------------------------------

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Session = typeof sessions.$inferSelect;
export type Programme = typeof programmes.$inferSelect;
export type Term = typeof terms.$inferSelect;
export type Course = typeof courses.$inferSelect;
export type CourseOffering = typeof courseOfferings.$inferSelect;
export type Enrollment = typeof enrollments.$inferSelect;
export type Activity = typeof activities.$inferSelect;
export type NewActivity = typeof activities.$inferInsert;
export type ActivitySeries = typeof activitySeries.$inferSelect;
export type ConflictOverride = typeof conflictOverrides.$inferSelect;
export type ActivityHistory = typeof activityHistory.$inferSelect;
export type ConflictReport = typeof conflictReports.$inferSelect;
export type ConflictReportConfirmation = typeof conflictReportConfirmations.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
export type Reminder = typeof reminders.$inferSelect;
export type WorkloadSettings = typeof workloadSettings.$inferSelect;
export type AuditLog = typeof auditLogs.$inferSelect;

export type UserRole = (typeof userRoleEnum.enumValues)[number];
export type ActivityType = (typeof activityTypeEnum.enumValues)[number];
export type SchedulingKind = (typeof schedulingKindEnum.enumValues)[number];
export type ActivityStatus = (typeof activityStatusEnum.enumValues)[number];
export type ReportStatus = (typeof reportStatusEnum.enumValues)[number];
export type OverrideKind = (typeof overrideKindEnum.enumValues)[number];
export type HistoryAction = (typeof historyActionEnum.enumValues)[number];
