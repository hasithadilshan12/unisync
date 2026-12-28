import { describe, expect, it } from "vitest";
import {
  addDays,
  addMinutes,
  colomboDateString,
  colomboToUtc,
  diffDaysDateStrings,
  eachDateInclusive,
  formatColomboDateRange,
  formatColomboDateTime,
  formatMinutes,
  isoWeekdayFromDateString,
  isValidDateString,
  overlapMinutes,
  parseInstant,
  parseTimeToMinutes,
  startOfColomboDay,
  startOfWeekDateString,
  utcToColomboParts,
  WEEKDAY_LABELS,
} from "@/lib/time";

describe("Asia/Colombo time helpers", () => {
  it("derives the Colombo calendar date across the UTC day boundary", () => {
    // 18:29 UTC is 23:59 in Colombo; 18:30 UTC is 00:00 the next day.
    expect(colomboDateString(new Date("2026-12-21T18:29:00Z"))).toBe("2026-12-21");
    expect(colomboDateString(new Date("2026-12-21T18:30:00Z"))).toBe("2026-12-22");
  });

  it("converts Colombo wall time to UTC and back", () => {
    const utc = colomboToUtc("2026-12-22", "08:00");
    expect(utc.toISOString()).toBe("2026-12-22T02:30:00.000Z");
    expect(utcToColomboParts(utc)).toEqual({
      dateStr: "2026-12-22",
      timeStr: "08:00",
      weekday: 2,
    });
  });

  it("maps Monday..Sunday to ISO weekdays 1..7", () => {
    expect(isoWeekdayFromDateString("2026-12-21")).toBe(1);
    expect(isoWeekdayFromDateString("2026-12-22")).toBe(2);
    expect(isoWeekdayFromDateString("2026-12-27")).toBe(7);
    expect(WEEKDAY_LABELS[1]).toBe("Mon");
    expect(WEEKDAY_LABELS[7]).toBe("Sun");
  });

  it("adds days across month, year and leap boundaries", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2027-01-01", -1)).toBe("2026-12-31");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2024-03-01", -1)).toBe("2024-02-29");
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
  });

  it("computes the Monday of a Colombo week", () => {
    expect(startOfWeekDateString("2026-12-21")).toBe("2026-12-21"); // Monday
    expect(startOfWeekDateString("2026-12-24")).toBe("2026-12-21"); // Thursday
    expect(startOfWeekDateString("2026-12-27")).toBe("2026-12-21"); // Sunday
    expect(startOfWeekDateString("2027-01-01")).toBe("2026-12-28"); // crosses year
  });

  it("measures date differences as a - b", () => {
    expect(diffDaysDateStrings("2026-12-24", "2026-12-21")).toBe(3);
    expect(diffDaysDateStrings("2026-12-21", "2026-12-24")).toBe(-3);
    expect(diffDaysDateStrings("2026-12-21", "2026-12-21")).toBe(0);
  });

  it("enumerates inclusive date ranges", () => {
    expect(eachDateInclusive("2026-12-30", "2027-01-02")).toEqual([
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
    ]);
    expect(eachDateInclusive("2026-12-21", "2026-12-21")).toEqual(["2026-12-21"]);
    expect(eachDateInclusive("2026-12-22", "2026-12-21")).toEqual([]);
  });

  it("finds the UTC instant of Colombo midnight", () => {
    expect(startOfColomboDay("2026-12-22").toISOString()).toBe(
      "2026-12-21T18:30:00.000Z",
    );
  });

  it("adds minutes without mutating the input", () => {
    const base = new Date("2026-12-21T04:30:00.000Z");
    expect(addMinutes(base, 90).toISOString()).toBe("2026-12-21T06:00:00.000Z");
    expect(base.toISOString()).toBe("2026-12-21T04:30:00.000Z");
  });
});

describe("interval overlap (half-open)", () => {
  const at = (iso: string) => new Date(iso);

  it("counts partial overlaps in whole minutes", () => {
    expect(
      overlapMinutes(
        at("2026-12-21T04:30:00Z"),
        at("2026-12-21T06:30:00Z"),
        at("2026-12-21T05:30:00Z"),
        at("2026-12-21T07:30:00Z"),
      ),
    ).toBe(60);
  });

  it("treats touching intervals as non-overlapping", () => {
    expect(
      overlapMinutes(
        at("2026-12-21T04:30:00Z"),
        at("2026-12-21T06:30:00Z"),
        at("2026-12-21T06:30:00Z"),
        at("2026-12-21T08:30:00Z"),
      ),
    ).toBe(0);
  });

  it("handles contained and disjoint intervals", () => {
    expect(
      overlapMinutes(
        at("2026-12-21T04:00:00Z"),
        at("2026-12-21T08:00:00Z"),
        at("2026-12-21T05:00:00Z"),
        at("2026-12-21T06:00:00Z"),
      ),
    ).toBe(60);
    expect(
      overlapMinutes(
        at("2026-12-21T04:00:00Z"),
        at("2026-12-21T05:00:00Z"),
        at("2026-12-21T06:00:00Z"),
        at("2026-12-21T07:00:00Z"),
      ),
    ).toBe(0);
  });
});

describe("display formatting", () => {
  it("formats durations in hours and minutes", () => {
    expect(formatMinutes(0)).toBe("0 min");
    expect(formatMinutes(45)).toBe("45 min");
    expect(formatMinutes(60)).toBe("1 h");
    expect(formatMinutes(90)).toBe("1 h 30 min");
    expect(formatMinutes(-10)).toBe("0 min");
  });

  it("formats instants in Colombo time", () => {
    const morning = new Date("2026-12-21T04:30:00.000Z"); // 10:00 Colombo
    expect(formatColomboDateTime(morning)).toMatch(/21 Dec 2026/);
    expect(formatColomboDateTime(morning)).toMatch(/10:00/);
  });

  it("collapses a same-day range and expands a multi-day range", () => {
    const sameDay = formatColomboDateRange(
      "2026-12-21T04:30:00.000Z", // 10:00
      "2026-12-21T06:30:00.000Z", // 12:00
    );
    expect(sameDay).toMatch(/21 Dec 2026/);
    expect(sameDay).toMatch(/10:00\s–\s12:00/);

    const nextDay = formatColomboDateRange(
      "2026-12-21T18:00:00.000Z", // 23:30 on 21 Dec
      "2026-12-21T19:00:00.000Z", // 00:30 on 22 Dec
    );
    expect(nextDay).toMatch(/21 Dec 2026/);
    expect(nextDay).toMatch(/22 Dec 2026/);
    expect(nextDay).toMatch(/23:30/);
    expect(nextDay).toMatch(/00:30/);
  });
});

describe("input parsing", () => {
  it("parses instants and rejects malformed values", () => {
    expect(parseInstant("2026-12-21T02:30:00.000Z")?.toISOString()).toBe(
      "2026-12-21T02:30:00.000Z",
    );
    expect(parseInstant("not a date")).toBeNull();
    expect(parseInstant("")).toBeNull();
    expect(parseInstant(123)).toBeNull();
  });

  it("validates real calendar dates only", () => {
    expect(isValidDateString("2026-12-21")).toBe(true);
    expect(isValidDateString("2024-02-29")).toBe(true);
    expect(isValidDateString("2026-02-30")).toBe(false);
    expect(isValidDateString("2026-13-01")).toBe(false);
    expect(isValidDateString("21-12-2026")).toBe(false);
    expect(isValidDateString(20261221)).toBe(false);
  });

  it("parses HH:MM and HH:MM:SS times", () => {
    expect(parseTimeToMinutes("00:00")).toBe(0);
    expect(parseTimeToMinutes("08:00")).toBe(480);
    expect(parseTimeToMinutes("23:59")).toBe(1439);
    expect(parseTimeToMinutes("08:15:30")).toBe(495);
    expect(parseTimeToMinutes("24:00")).toBeNull();
    expect(parseTimeToMinutes("8:00")).toBeNull();
    expect(parseTimeToMinutes("12:60")).toBeNull();
    expect(parseTimeToMinutes("noon")).toBeNull();
  });
});
