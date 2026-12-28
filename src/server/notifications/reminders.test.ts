import { describe, expect, it } from "vitest";
import {
  REMINDER_HOUR,
  REMINDER_OFFSET_DAYS,
  reminderMomentsFor,
} from "@/server/notifications/service";
import { hashPassword, passwordPolicyError, verifyPassword } from "@/server/auth/password";

describe("deadline reminder scheduling (FR-I3, BR-17)", () => {
  it("reminds three days and one day before the deadline", () => {
    expect(REMINDER_OFFSET_DAYS).toEqual([3, 1]);
    expect(REMINDER_HOUR).toBe("08:00");
  });

  it("schedules reminders at 08:00 Asia/Colombo (02:30 UTC)", () => {
    const dueAt = new Date("2026-12-24T04:30:00.000Z"); // 10:00 Colombo on 24 Dec
    const moments = reminderMomentsFor(dueAt);
    expect(moments.map((m) => m.toISOString())).toEqual([
      "2026-12-21T02:30:00.000Z", // 08:00 on 21 Dec (3 days before)
      "2026-12-23T02:30:00.000Z", // 08:00 on 23 Dec (1 day before)
    ]);
  });

  it("bases the reminder days on the Colombo due date, not the UTC date", () => {
    // 24 Dec 20:00 UTC is already 25 Dec 01:30 in Colombo.
    const moments = reminderMomentsFor(new Date("2026-12-24T20:00:00.000Z"));
    expect(moments.map((m) => m.toISOString())).toEqual([
      "2026-12-22T02:30:00.000Z", // 08:00 on 22 Dec
      "2026-12-24T02:30:00.000Z", // 08:00 on 24 Dec
    ]);
  });

  it("handles reminders that cross a month or year boundary", () => {
    const moments = reminderMomentsFor(new Date("2027-01-02T10:00:00.000Z")); // 15:30 Colombo on 2 Jan
    expect(moments.map((m) => m.toISOString())).toEqual([
      "2026-12-30T02:30:00.000Z",
      "2027-01-01T02:30:00.000Z",
    ]);
  });
});

describe("password policy and hashing (FR-A)", () => {
  it("requires 8-100 characters with at least one letter and one digit", () => {
    expect(passwordPolicyError("short1")).toMatch(/at least 8/);
    expect(passwordPolicyError("alllettersonly")).toMatch(/one letter and one number/);
    expect(passwordPolicyError("12345678")).toMatch(/one letter and one number/);
    expect(passwordPolicyError("a1".repeat(51))).toMatch(/at most 100/);
    expect(passwordPolicyError("Password@123")).toBeNull();
    expect(passwordPolicyError("abcdefg1")).toBeNull();
  });

  it("hashes and verifies passwords with bcrypt", async () => {
    const hash = await hashPassword("Password@123");
    expect(hash).not.toContain("Password@123");
    expect(await verifyPassword("Password@123", hash)).toBe(true);
    expect(await verifyPassword("wrong-password", hash)).toBe(false);
  });
});
