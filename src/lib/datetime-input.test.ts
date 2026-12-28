import { describe, expect, it } from "vitest";
import {
  addMinutesToTime,
  colomboInputToIso,
  instantToColomboInput,
  minutesBetweenTimes,
  todayColombo,
} from "@/lib/datetime-input";
import { colomboDateString } from "@/lib/time";

describe("datetime input helpers (Asia/Colombo)", () => {
  it("converts a UTC instant into Colombo date and time inputs", () => {
    expect(instantToColomboInput("2026-12-22T02:30:00.000Z")).toEqual({
      date: "2026-12-22",
      time: "08:00",
    });
    // 18:29 UTC is still the same Colombo day at 23:59.
    expect(instantToColomboInput("2026-12-21T18:29:00.000Z")).toEqual({
      date: "2026-12-21",
      time: "23:59",
    });
  });

  it("returns empty inputs for missing or invalid instants", () => {
    expect(instantToColomboInput(null)).toEqual({ date: "", time: "" });
    expect(instantToColomboInput(undefined)).toEqual({ date: "", time: "" });
    expect(instantToColomboInput("not-a-date")).toEqual({ date: "", time: "" });
  });

  it("converts Colombo date and time inputs into a UTC ISO instant", () => {
    expect(colomboInputToIso("2026-12-22", "08:00")).toBe(
      "2026-12-22T02:30:00.000Z",
    );
    expect(colomboInputToIso("2026-12-21", "23:59")).toBe(
      "2026-12-21T18:29:00.000Z",
    );
  });

  it("returns null when either input is missing", () => {
    expect(colomboInputToIso("", "08:00")).toBeNull();
    expect(colomboInputToIso("2026-12-22", "")).toBeNull();
  });

  it("round-trips between input strings and ISO instants", () => {
    const iso = colomboInputToIso("2027-01-15", "13:45");
    expect(iso).toBe("2027-01-15T08:15:00.000Z");
    expect(instantToColomboInput(iso)).toEqual({ date: "2027-01-15", time: "13:45" });
  });

  it("adds minutes to HH:MM and clamps at 23:59", () => {
    expect(addMinutesToTime("10:00", 90)).toBe("11:30");
    expect(addMinutesToTime("09:15", 15)).toBe("09:30");
    expect(addMinutesToTime("23:50", 30)).toBe("23:59");
    expect(addMinutesToTime("00:10", -30)).toBe("00:00");
    expect(addMinutesToTime("bad", 10)).toBe("bad");
  });

  it("measures end - start in minutes", () => {
    expect(minutesBetweenTimes("10:00", "11:30")).toBe(90);
    expect(minutesBetweenTimes("11:30", "10:00")).toBe(-90);
    expect(minutesBetweenTimes("10:00", "10:00")).toBe(0);
    expect(minutesBetweenTimes("10:00", "oops")).toBe(0);
  });

  it("returns today's Colombo date", () => {
    expect(todayColombo()).toBe(colomboDateString());
    expect(todayColombo()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
