export const SESSION_COOKIE_NAME = "unisync_session";
export const SESSION_TTL_DAYS = 7;

export const APP_NAME = "UniSync";
export const APP_TAGLINE = "Connect Courses. Prevent Conflicts. Balance Student Life.";

export const ROLE_LABELS: Record<string, string> = {
  STUDENT: "Student",
  LECTURER: "Lecturer",
  COORDINATOR: "Coordinator",
  ADMIN: "Admin",
};

export const ACTIVITY_TYPE_LABELS: Record<string, string> = {
  LECTURE: "Lecture",
  TUTORIAL: "Tutorial",
  LAB: "Laboratory",
  PRESENTATION: "Presentation",
  EXAM: "Exam",
  QUIZ: "Quiz",
  OTHER_SESSION: "Other session",
  ASSIGNMENT: "Assignment",
  OTHER_DEADLINE: "Other deadline",
};

export const SESSION_TYPES = [
  "LECTURE",
  "TUTORIAL",
  "LAB",
  "PRESENTATION",
  "EXAM",
  "QUIZ",
  "OTHER_SESSION",
] as const;

export const DEADLINE_TYPES = ["ASSIGNMENT", "OTHER_DEADLINE"] as const;

export const ACTIVITY_TYPES = [...SESSION_TYPES, ...DEADLINE_TYPES] as const;

export const STATUS_LABELS: Record<string, string> = {
  DRAFT: "Draft",
  PUBLISHED: "Published",
  CANCELLED: "Cancelled",
};

export const REPORT_STATUS_LABELS: Record<string, string> = {
  OPEN: "Open",
  UNDER_REVIEW: "Under review",
  RESOLVED: "Resolved",
  DISMISSED: "Dismissed",
};

export const SCHEDULING_KIND_BY_TYPE: Record<string, "SESSION" | "DEADLINE"> = {
  LECTURE: "SESSION",
  TUTORIAL: "SESSION",
  LAB: "SESSION",
  PRESENTATION: "SESSION",
  EXAM: "SESSION",
  QUIZ: "SESSION",
  OTHER_SESSION: "SESSION",
  ASSIGNMENT: "DEADLINE",
  OTHER_DEADLINE: "DEADLINE",
};

export const ACTIVE_STATUSES = ["OPEN", "UNDER_REVIEW"] as const;
