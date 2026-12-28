/**
 * Shared client-side types for JSON payloads returned by /api/v1.
 * Dates are ISO strings after JSON serialisation.
 */

export type Role = "STUDENT" | "LECTURER" | "COORDINATOR" | "ADMIN";
export type WorkloadLevel = "OK" | "MEDIUM" | "HIGH";

export type Paged<T> = {
  data: T[];
  page: number;
  pageSize: number;
  total: number;
};

export type TermLite = {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  isActive: boolean;
};

export type RulesSummary = {
  windowDays: number;
  mediumDeadlineCount: number;
  highDeadlineCount: number;
  mediumEffortHours: number;
  highEffortHours: number;
  defaultHoursAssignment: number;
  defaultHoursOtherDeadline: number;
  suggestRangeDays: number;
  dayStartTime: string;
  dayEndTime: string;
  allowedWeekdays: number[];
  termName?: string;
};

// ---------------------------------------------------------------------------
// Activities / calendar
// ---------------------------------------------------------------------------

export type ActivityRow = {
  id: string;
  offeringId: string;
  seriesId: string | null;
  type: string;
  typeLabel: string;
  schedulingKind: "SESSION" | "DEADLINE";
  title: string;
  description: string | null;
  location: string | null;
  startAt: string | null;
  endAt: string | null;
  dueAt: string | null;
  estimatedHours: number | null;
  lecturerId: string | null;
  lecturerName: string | null;
  status: "DRAFT" | "PUBLISHED" | "CANCELLED";
  statusLabel: string;
  courseCode: string;
  courseTitle: string;
  section: string;
  programmeId: string;
  programmeCode: string;
  isRescheduled?: boolean;
  rescheduledFrom?: { oldStartAt: string | null; oldEndAt: string | null } | null;
};

export type CalendarEvent = ActivityRow & {
  programmeName: string;
  termId: string;
  version?: number;
  rescheduledFrom?: {
    oldStartAt: string | null;
    oldEndAt: string | null;
    oldDueAt?: string | null;
    reason?: string | null;
    changedAt?: string;
  } | null;
  permissions?: {
    canEdit: boolean;
    canDelete: boolean;
    canPublish: boolean;
    canReschedule: boolean;
    canCancel: boolean;
  };
};

export type CalendarResponse = {
  term: TermLite | null;
  range: { from: string; to: string } | null;
  events: CalendarEvent[];
  permissions: { canSeeDrafts: boolean; canSeeCancelled?: boolean };
};

// ---------------------------------------------------------------------------
// Workload
// ---------------------------------------------------------------------------

export type DeadlineRow = {
  id: string;
  offeringId: string;
  courseCode: string;
  courseTitle: string;
  title: string;
  type: string;
  typeLabel: string;
  dueAt: string;
  dueDate: string;
  dueTime: string;
  estimatedHours: number;
  dueLabel?: string;
};

export type StudentWeek = {
  weekStart: string;
  weekEnd: string;
  deadlineCount: number;
  effortHours: number;
  contactHours: number;
  level: WorkloadLevel;
  deadlines: DeadlineRow[];
};

export type MyWorkloadResponse = {
  term: TermLite | null;
  rules: RulesSummary | null;
  today: string;
  weeks: StudentWeek[];
  deadlines: DeadlineRow[];
  current: {
    level: WorkloadLevel;
    count: number;
    effortHours: number;
    windowStart: string;
    windowEnd: string;
  } | null;
  upcomingCount?: number;
  enrolledOfferings?: {
    offeringId: string;
    courseCode: string;
    courseTitle: string;
    section: string;
  }[];
};

export type OverviewHotspot = {
  activityId: string;
  title: string;
  courseCode: string;
  courseTitle: string;
  section: string;
  offeringId: string;
  type: string;
  typeLabel: string;
  dueAt: string;
  dueDate: string;
  estimatedHours: number;
  enrolledCount: number;
  affectedStudentCount: number;
  highStudentCount: number;
  maxLevel: WorkloadLevel;
  worstCount: number;
  worstEffort: number;
  worstWindowStart: string | null;
  worstWindowEnd: string | null;
};

export type OverviewOffering = {
  id: string;
  courseCode: string;
  courseTitle: string;
  section: string;
  programmeId: string;
  programmeCode: string;
  programmeName: string;
  enrolledCount: number;
  sessionsCount: number;
  deadlineCount: number;
  effortHours: number;
  hotWeeks: number;
  peakLevel: WorkloadLevel;
};

export type OverviewWeek = {
  weekStart: string;
  weekEnd: string;
  isCurrent: boolean;
  isPast: boolean;
  deadlineCount: number;
  effortHours: number;
  maxLevel: WorkloadLevel;
  cellCount: number;
  cells: {
    offeringId: string;
    courseCode: string;
    courseTitle: string;
    section: string;
    programmeCode: string;
    deadlineCount: number;
    effortHours: number;
    maxLevel: WorkloadLevel;
    maxStudentCount: number;
    maxStudentEffort: number;
    affectedStudentCount: number;
    hot: boolean;
  }[];
};

export type WorkloadOverviewResponse = {
  term: TermLite | null;
  rules: RulesSummary | null;
  scope: "all" | "programmes" | "own";
  today?: string;
  currentWeek?: string | null;
  summary: {
    offerings: number;
    students: number;
    deadlines: number;
    sessions: number;
    hotWeeks: number;
  };
  weeks: OverviewWeek[];
  offerings: OverviewOffering[];
  hotspots: OverviewHotspot[];
  programmes: { id: string; code: string; name: string }[];
};

// ---------------------------------------------------------------------------
// Clashes
// ---------------------------------------------------------------------------

export type ClashActivitySide = {
  id: string;
  title: string;
  type: string;
  typeLabel: string;
  startAt: string;
  endAt: string;
  location: string | null;
  lecturerId: string | null;
  lecturerName: string | null;
  offeringId: string;
  courseCode: string;
  courseTitle: string;
  section: string;
  programmeId: string;
  programmeCode: string;
};

export type ClashPair = {
  pairKey: string;
  kind: "STUDENT" | "LECTURER" | "BOTH";
  overlapMinutes: number;
  affectedStudentCount: number;
  affectedStudents: { id: string; fullName: string; registrationNo: string | null }[];
  hasOverride: boolean;
  a: ClashActivitySide;
  b: ClashActivitySide;
};

export type AdminClashesResponse = {
  term: TermLite | null;
  pairs: ClashPair[];
  summary: { total: number; studentPairs: number; lecturerPairs: number; overridden: number };
};

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

export type ReportActivitySummary = {
  id: string;
  title: string;
  type: string;
  status: string;
  startAt: string | null;
  endAt: string | null;
  offeringId: string;
  courseCode: string;
  courseTitle: string;
  section: string;
  programmeId: string;
  termId: string;
  termName: string;
};

export type ReportItem = {
  id: string;
  description: string;
  status: "OPEN" | "UNDER_REVIEW" | "RESOLVED" | "DISMISSED";
  statusLabel: string;
  resolutionNote: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  activities: { low: ReportActivitySummary | null; high: ReportActivitySummary | null };
  confirmationCount: number;
  canResolve: boolean;
  reportedByMe?: boolean;
  confirmedByMe?: boolean;
  reporter?: { id: string; fullName: string; email: string; registrationNo: string | null } | null;
  confirmedBy?: { id: string; fullName: string; registrationNo: string | null }[];
};

export type ReportConfirmation = {
  studentId: string;
  fullName: string;
  email: string;
  registrationNo: string | null;
  confirmedAt: string;
};

export type ReportDetail = {
  report: {
    id: string;
    description: string;
    status: ReportItem["status"];
    statusLabel: string;
    resolutionNote: string | null;
    resolvedAt: string | null;
    createdAt: string;
    updatedAt: string;
    confirmationCount: number;
  };
  activities: { low: ReportActivitySummary | null; high: ReportActivitySummary | null };
  reporter: { id: string; fullName: string; email: string; registrationNo: string | null } | null;
  confirmations: ReportConfirmation[] | null;
  viewer: {
    reportedByMe: boolean;
    confirmedByMe: boolean;
    canConfirm: boolean;
    canResolve: boolean;
  };
};

export type SubmitReportResponse = ReportDetail & {
  deduplicated: boolean;
  confirmed: boolean;
};

// ---------------------------------------------------------------------------
// Overrides
// ---------------------------------------------------------------------------

export type OverrideActivityInfo = {
  id: string;
  title: string;
  type: string;
  typeLabel: string;
  schedulingKind: string;
  startAt: string | null;
  endAt: string | null;
  dueAt: string | null;
  estimatedHours: number | null;
  status: string;
  offeringId: string;
  courseCode: string;
  courseTitle: string;
  section: string;
  programmeId: string;
  programmeCode: string;
  programmeName: string;
  termId: string;
  termName: string;
  lecturerId: string | null;
};

export type OverrideItem = {
  id: string;
  kind: "CONFLICT" | "WORKLOAD";
  reason: string;
  createdAt: string;
  overriddenBy: {
    id: string;
    fullName: string;
    email: string;
    role: Role;
    roleLabel: string;
  } | null;
  activity: OverrideActivityInfo | null;
  conflictingActivity: OverrideActivityInfo | null;
};

export type OverridesResponse = {
  term: TermLite | null;
  summary: { total: number; conflict: number; workload: number; visibleTotal?: number };
} & Paged<OverrideItem>;

// ---------------------------------------------------------------------------
// Offerings workspace
// ---------------------------------------------------------------------------

export type OfferingLecturer = { id: string; fullName: string; email: string; role: string };

export type OfferingCounts = {
  students: number;
  DRAFT: number;
  PUBLISHED: number;
  CANCELLED: number;
};

export type OfferingFields = {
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

export type OfferingListItem = OfferingFields & {
  createdAt: string;
  lecturers: OfferingLecturer[];
  counts: OfferingCounts;
  isLecturer: boolean;
  isCoordinatorScoped: boolean;
};

export type OfferingDetailResponse = {
  offering: OfferingFields & {
    lecturers: OfferingLecturer[];
    counts: OfferingCounts;
    coordinators: { id: string; fullName: string; email: string }[];
  };
  access: {
    isAdmin: boolean;
    isLecturer: boolean;
    isCoordinatorScoped: boolean;
    canManage: boolean;
  };
};

export type StructureOptionsResponse = {
  activeTermId: string | null;
  programmes: { id: string; code: string; name: string; isActive: boolean }[];
  terms: TermLite[];
  courses: {
    id: string;
    code: string;
    title: string;
    credits: number;
    programmeId: string;
    isActive: boolean;
  }[];
  offerings: {
    id: string;
    courseId: string;
    termId: string;
    section: string;
    courseCode: string;
    courseTitle: string;
    programmeId: string;
    termIsActive: boolean;
  }[];
  lecturers: { id: string; fullName: string; email: string; role: string; roleLabel: string }[];
};

export type OfferingActivityItem = {
  id: string;
  offeringId: string;
  seriesId: string | null;
  type: string;
  typeLabel: string;
  schedulingKind: "SESSION" | "DEADLINE";
  title: string;
  description: string | null;
  location: string | null;
  startAt: string | null;
  endAt: string | null;
  dueAt: string | null;
  estimatedHours: number | null;
  lecturerId: string | null;
  lecturerName: string | null;
  status: "DRAFT" | "PUBLISHED" | "CANCELLED";
  statusLabel: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  isRescheduled: boolean;
  rescheduledFrom: {
    oldStartAt: string | null;
    oldEndAt: string | null;
    oldDueAt: string | null;
    reason: string | null;
    changedAt: string;
  } | null;
};

export type OfferingActivitiesResponse = Paged<OfferingActivityItem> & {
  access: { canManage: boolean };
};

export type ActivityHistoryItem = {
  id: string;
  action: string;
  oldStartAt: string | null;
  oldEndAt: string | null;
  oldDueAt: string | null;
  newStartAt: string | null;
  newEndAt: string | null;
  newDueAt: string | null;
  oldStatus: string | null;
  newStatus: string | null;
  oldLocation: string | null;
  newLocation: string | null;
  reason: string | null;
  changedByName: string;
  changedAt: string;
};

export type ActivityDetailResponse = {
  activity: {
    id: string;
    offeringId: string;
    seriesId: string | null;
    seriesTitle: string | null;
    type: string;
    typeLabel: string;
    schedulingKind: "SESSION" | "DEADLINE";
    title: string;
    description: string | null;
    location: string | null;
    startAt: string | null;
    endAt: string | null;
    dueAt: string | null;
    estimatedHours: number | null;
    lecturerId: string | null;
    lecturerName: string | null;
    status: "DRAFT" | "PUBLISHED" | "CANCELLED";
    statusLabel: string;
    publishedAt: string | null;
    version: number;
    createdAt: string;
    updatedAt: string;
    courseCode: string;
    courseTitle: string;
    offeringSection: string;
    programmeId: string;
    programmeCode: string;
    programmeName: string;
    termId: string;
    termName: string;
    termIsActive: boolean;
    isRescheduled: boolean;
    isPast: boolean;
  };
  history: ActivityHistoryItem[];
  previousSchedule: {
    oldStartAt: string | null;
    oldEndAt: string | null;
    oldDueAt: string | null;
    newStartAt: string | null;
    newEndAt: string | null;
    newDueAt: string | null;
    oldLocation: string | null;
    newLocation: string | null;
    reason: string | null;
    changedByName: string;
    changedAt: string;
  } | null;
  permissions: {
    canEdit: boolean;
    canDelete: boolean;
    canPublish: boolean;
    canReschedule: boolean;
    canCancel: boolean;
    canViewHistory: boolean;
    isEnrolled?: boolean;
  };
};

export type ClashKind = "STUDENT" | "LECTURER" | "BOTH";

export type ConflictCheckItem = {
  activityId: string;
  title: string;
  type: string;
  courseCode: string;
  courseTitle: string;
  offeringId: string;
  startAt: string;
  endAt: string;
  overlapMinutes: number;
  kind: ClashKind;
  affectedStudentCount: number;
  affectedStudents: { id: string; fullName: string; registrationNo: string | null }[];
};

export type ConflictCheckResponse = {
  offeringId: string;
  startAt: string;
  endAt: string;
  lecturerId: string | null;
  hasConflicts: boolean;
  conflictCount: number;
  studentConflictCount: number;
  lecturerClashCount: number;
  maxOverlapMinutes: number;
  conflicts: ConflictCheckItem[];
};

export type WorkloadWarningInfo = {
  dueAt: string;
  estimatedHours: number;
  enrolledCount: number;
  affectedStudentCount: number;
  highStudentCount: number;
  maxCount: number;
  maxEffort: number;
  maxLevel: string;
  worstWindowStart: string | null;
  worstWindowEnd: string | null;
  worstCount: number;
  worstEffort: number;
};

export type SeriesProblemInstance = {
  activityId: string;
  title: string;
  startAt: string;
  endAt: string;
  conflicts: ConflictCheckItem[];
};

export type OverrideRequiredDetails = {
  conflicts?: ConflictCheckItem[];
  workload?: WorkloadWarningInfo | null;
  instances?: SeriesProblemInstance[];
  seriesId?: string;
};

export type SlotSuggestion = {
  startAt: string;
  endAt: string;
  clear: boolean;
  conflictCount: number;
  affectedStudentCount: number;
};

export type SuggestSlotsResponse = {
  preferredStart: string;
  rangeDays: number;
  durationMinutes: number;
  suggestions: SlotSuggestion[];
};

export type DeadlineSuggestion = {
  dueAt: string;
  maxCount: number;
  maxEffort: number;
  clear: boolean;
};

export type SuggestDeadlinesResponse = {
  preferredDueAt: string;
  rangeDays: number;
  estimatedHours: number;
  suggestions: DeadlineSuggestion[];
};

// ---------------------------------------------------------------------------
// Admin data
// ---------------------------------------------------------------------------

export type AdminUser = {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  roleLabel: string;
  registrationNo: string | null;
  programmeId: string | null;
  contactNo: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  lockedUntil: string | null;
  createdAt: string;
  updatedAt: string;
  programmeCode?: string | null;
  programmeName?: string | null;
};

export type AdminUserDetail = AdminUser & {
  coordinatedProgrammes: { programmeId: string; programmeCode: string; programmeName: string }[];
  teachingOfferings: {
    offeringId: string;
    courseCode: string;
    courseTitle: string;
    section: string;
    termId: string;
  }[];
};

export type ProgrammeItem = {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  courseCount: number;
  coordinators: { id: string; fullName: string; email: string }[];
};

export type TermItem = TermLite & { createdAt: string; updatedAt: string; offeringCount: number };

export type CourseItem = {
  id: string;
  programmeId: string;
  code: string;
  title: string;
  credits: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  programmeCode: string;
  programmeName: string;
  offeringCount: number;
};

export type WorkloadSettingsResponse = {
  term: TermLite;
  settings: RulesSummary & {
    updatedAt: string;
    updatedBy: { id: string; fullName: string } | null;
  };
  defaults: RulesSummary;
};

export type AuditLogItem = {
  id: string;
  userId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  details: Record<string, unknown> | null;
  createdAt: string;
  userName: string | null;
  userEmail: string | null;
  userRole: string | null;
};

export type AuditLogsResponse = {
  data: AuditLogItem[];
  actions: string[];
  page: number;
  pageSize: number;
  total: number;
};

export type StudentImportRow = {
  row: number;
  status: "created" | "skipped" | "error";
  fullName: string;
  email: string;
  registrationNo: string;
  programmeCode: string;
  message?: string;
};

export type StudentImportResult = {
  type: "students";
  totalRows: number;
  created: number;
  skipped: number;
  errors: number;
  batchTemporaryPassword: string | null;
  results: StudentImportRow[];
};

export type EnrolmentImportRow = {
  row: number;
  status: "enrolled" | "skipped" | "error";
  term: string;
  courseCode: string;
  section: string;
  student: string;
  message?: string;
};

export type EnrolmentImportResult = {
  type: "enrolments";
  totalRows: number;
  enrolled: number;
  skipped: number;
  errors: number;
  results: EnrolmentImportRow[];
};

export type OfferingEnrolmentsResponse = Paged<{
  studentId: string;
  fullName: string;
  email: string;
  registrationNo: string | null;
  isActive: boolean;
  enrolledAt: string;
}> & { totalEnrolled: number };

export type StudentOption = {
  id: string;
  fullName: string;
  email: string;
  registrationNo: string | null;
  programmeId: string | null;
  programmeCode: string | null;
};
