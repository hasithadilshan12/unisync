import { describe, expect, it } from "vitest";
import { changePasswordSchema, emailSchema, isUuid, loginSchema, updateProfileSchema } from "@/lib/validation";
import {
  cancelSchema,
  cancelSeriesSchema,
  createReportSchema,
  createSeriesSchema,
  publishSchema,
  rescheduleSchema,
} from "@/lib/activity-schemas";
import {
  assignCoordinatorSchema,
  enrolmentsSchema,
  programmeCreateSchema,
  termCreateSchema,
  workloadSettingsSchema,
} from "@/lib/admin-schemas";

describe("shared validation schemas", () => {
  it("normalises emails to trimmed lower case", () => {
    expect(emailSchema.parse("  Student.One@Example.COM ")).toBe(
      "student.one@example.com",
    );
    expect(emailSchema.safeParse("not-an-email").success).toBe(false);
    expect(emailSchema.safeParse("missing@domain").success).toBe(false);
  });

  it("validates login and password-change payloads", () => {
    expect(loginSchema.safeParse({ email: "a@b.co", password: "" }).success).toBe(false);
    expect(loginSchema.safeParse({ email: "a@b.co", password: "x" }).success).toBe(true);
    expect(
      changePasswordSchema.safeParse({ currentPassword: "old", newPassword: "short" }).success,
    ).toBe(false);
    expect(
      changePasswordSchema.safeParse({
        currentPassword: "old",
        newPassword: "longenough1",
      }).success,
    ).toBe(true);
  });

  it("trims profile fields and defaults a missing contact number", () => {
    expect(updateProfileSchema.parse({ fullName: "  Amal Perera  " })).toEqual({
      fullName: "Amal Perera",
      contactNo: "",
    });
    expect(updateProfileSchema.safeParse({ fullName: "A" }).success).toBe(false);
  });

  it("recognises canonical UUIDs only", () => {
    expect(isUuid("32dbe2d3-e94e-4aa7-985e-28475918271a")).toBe(true);
    expect(isUuid("32DBE2D3-E94E-4AA7-985E-28475918271A")).toBe(true);
    expect(isUuid("4548")).toBe(false);
    expect(isUuid("32dbe2d3-e94e-0aa7-985e-28475918271a")).toBe(false);
    expect(isUuid("not-a-uuid")).toBe(false);
  });
});

describe("activity and scheduling schemas", () => {
  it("requires an override reason of at least 3 characters when provided", () => {
    expect(publishSchema.parse({})).toEqual({});
    expect(publishSchema.parse({ overrideReason: null })).toEqual({ overrideReason: null });
    expect(publishSchema.parse({ overrideReason: "  Shared lab slot  " })).toEqual({
      overrideReason: "Shared lab slot",
    });
    expect(publishSchema.safeParse({ overrideReason: "  " }).success).toBe(false);
    expect(publishSchema.safeParse({ overrideReason: "no" }).success).toBe(false);
    expect(
      rescheduleSchema.safeParse({
        reason: "Moved due to public holiday",
        overrideReason: "x",
      }).success,
    ).toBe(false);
  });

  it("requires a reschedule/cancel reason and a valid version", () => {
    expect(rescheduleSchema.safeParse({ reason: "Moved to the lab" }).success).toBe(true);
    expect(rescheduleSchema.safeParse({ reason: "  " }).success).toBe(false);
    expect(
      rescheduleSchema.safeParse({ reason: "Moved to the lab", version: -1 }).success,
    ).toBe(false);
    expect(cancelSchema.safeParse({ reason: "Lecturer on leave" }).success).toBe(true);
    expect(cancelSchema.safeParse({ reason: "x" }).success).toBe(false);
    expect(
      cancelSeriesSchema.safeParse({ fromDate: "2026-13-01", reason: "Cancelled" }).success,
    ).toBe(false);
    expect(
      cancelSeriesSchema.safeParse({ fromDate: "2026-12-28", reason: "Cancelled" }).success,
    ).toBe(true);
  });

  it("validates weekly series input", () => {
    const ok = {
      type: "LECTURE",
      title: "Weekly lecture",
      startTime: "10:00",
      durationMinutes: 120,
      daysOfWeek: [1, 3],
      startDate: "2026-12-21",
      endDate: "2027-01-15",
    };
    expect(createSeriesSchema.safeParse(ok).success).toBe(true);
    expect(createSeriesSchema.safeParse({ ...ok, type: "ASSIGNMENT" }).success).toBe(false);
    expect(createSeriesSchema.safeParse({ ...ok, daysOfWeek: [] }).success).toBe(false);
    expect(createSeriesSchema.safeParse({ ...ok, daysOfWeek: [8] }).success).toBe(false);
    expect(createSeriesSchema.safeParse({ ...ok, durationMinutes: 10 }).success).toBe(false);
    expect(createSeriesSchema.safeParse({ ...ok, durationMinutes: 2000 }).success).toBe(false);
    expect(createSeriesSchema.safeParse({ ...ok, startTime: "25:00" }).success).toBe(false);
    expect(createSeriesSchema.safeParse({ ...ok, startDate: "21/12/2026" }).success).toBe(false);
  });

  it("validates conflict report descriptions", () => {
    const ids = {
      activityAId: "32dbe2d3-e94e-4aa7-985e-28475918271a",
      activityBId: "c410c96d-8152-4265-8cb3-68587aaed9e1",
    };
    expect(createReportSchema.safeParse({ ...ids, description: "tiny" }).success).toBe(false);
    expect(
      createReportSchema.safeParse({ ...ids, description: "Both sessions clash on Monday." }).success,
    ).toBe(true);
    expect(createReportSchema.safeParse({ ...ids, description: "Valid text", activityAId: "x" }).success).toBe(false);
  });
});

describe("admin schemas", () => {
  const validSettings = {
    windowDays: 7,
    mediumDeadlineCount: 3,
    highDeadlineCount: 4,
    mediumEffortHours: 20,
    highEffortHours: 30,
    defaultHoursAssignment: 4,
    defaultHoursOtherDeadline: 2,
    suggestRangeDays: 14,
    dayStartTime: "08:00",
    dayEndTime: "18:00",
    allowedWeekdays: [1, 2, 3, 4, 5, 6],
  };

  it("accepts the default workload rules", () => {
    expect(workloadSettingsSchema.safeParse(validSettings).success).toBe(true);
  });

  it("rejects inconsistent workload thresholds with field paths", () => {
    const highCount = workloadSettingsSchema.safeParse({
      ...validSettings,
      highDeadlineCount: 2,
    });
    expect(highCount.success).toBe(false);
    if (!highCount.success) {
      expect(highCount.error.issues.map((i) => i.path.join("."))).toContain("highDeadlineCount");
    }

    const highHours = workloadSettingsSchema.safeParse({
      ...validSettings,
      highEffortHours: 10,
    });
    expect(highHours.success).toBe(false);

    const hoursEqualIsAllowed = workloadSettingsSchema.safeParse({
      ...validSettings,
      highEffortHours: 20,
    });
    expect(hoursEqualIsAllowed.success).toBe(true);
  });

  it("rejects invalid working hours, duplicate weekdays and out-of-range values", () => {
    expect(
      workloadSettingsSchema.safeParse({ ...validSettings, dayEndTime: "08:00" }).success,
    ).toBe(false);
    expect(
      workloadSettingsSchema.safeParse({ ...validSettings, allowedWeekdays: [1, 1] }).success,
    ).toBe(false);
    expect(
      workloadSettingsSchema.safeParse({ ...validSettings, allowedWeekdays: [] }).success,
    ).toBe(false);
    expect(
      workloadSettingsSchema.safeParse({ ...validSettings, windowDays: 0 }).success,
    ).toBe(false);
    expect(
      workloadSettingsSchema.safeParse({ ...validSettings, suggestRangeDays: 31 }).success,
    ).toBe(false);
    expect(
      workloadSettingsSchema.safeParse({ ...validSettings, dayStartTime: "8:00" }).success,
    ).toBe(false);
  });

  it("normalises programme codes and validates terms", () => {
    expect(programmeCreateSchema.parse({ code: " bsit ", name: "IT" }).code).toBe("BSIT");
    expect(programmeCreateSchema.safeParse({ code: "B S", name: "IT" }).success).toBe(false);
    expect(programmeCreateSchema.safeParse({ code: "BSIT", name: " " }).success).toBe(false);
    expect(
      termCreateSchema.safeParse({
        name: "2026 Semester 2",
        startDate: "2026-04-20",
        endDate: "2026-08-30",
      }).success,
    ).toBe(true);
    expect(
      termCreateSchema.safeParse({ name: "Bad", startDate: "2026-02-30", endDate: "2026-08-30" })
        .success,
    ).toBe(false);
  });

  it("requires at least one student for enrolment additions", () => {
    expect(enrolmentsSchema.safeParse({}).success).toBe(false);
    expect(enrolmentsSchema.safeParse({ studentIds: [] }).success).toBe(false);
    expect(
      enrolmentsSchema.safeParse({ studentIds: ["32dbe2d3-e94e-4aa7-985e-28475918271a"] })
        .success,
    ).toBe(true);
    expect(assignCoordinatorSchema.safeParse({ userId: "x" }).success).toBe(false);
  });
});
