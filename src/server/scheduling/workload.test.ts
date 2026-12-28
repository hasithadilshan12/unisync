import { describe, expect, it } from "vitest";
import {
  buildStudentWorkloadWeeks,
  buildTermWeeks,
  currentWorkloadLevel,
  evaluateDeadlineImpact,
  levelFor,
  maxLevel,
  roundHours,
  statsForWindow,
  windowEndsContaining,
  windowStartFor,
  type DeadlineLike,
  type WorkloadRules,
} from "@/server/scheduling/workload";

const thresholds = {
  mediumDeadlineCount: 3,
  highDeadlineCount: 4,
  mediumEffortHours: 20,
  highEffortHours: 30,
};

const rules: WorkloadRules = {
  windowDays: 7,
  ...thresholds,
  defaultHoursAssignment: 4,
  defaultHoursOtherDeadline: 2,
  suggestRangeDays: 14,
  dayStartTime: "08:00",
  dayEndTime: "18:00",
  allowedWeekdays: [1, 2, 3, 4, 5, 6],
};

const deadline = (id: string, dueDate: string, hours: number): DeadlineLike => ({
  id,
  dueDate,
  hours,
});

describe("workload thresholds (BR-14)", () => {
  it("rounds hours to two decimals", () => {
    expect(roundHours(1.234)).toBe(1.23);
    expect(roundHours(2)).toBe(2);
  });

  it("applies the inclusive medium and high boundaries", () => {
    expect(levelFor(0, 0, thresholds)).toBe("OK");
    expect(levelFor(2, 19.99, thresholds)).toBe("OK");
    expect(levelFor(3, 0, thresholds)).toBe("MEDIUM");
    expect(levelFor(0, 20, thresholds)).toBe("MEDIUM");
    expect(levelFor(4, 0, thresholds)).toBe("HIGH");
    expect(levelFor(0, 30, thresholds)).toBe("HIGH");
    expect(levelFor(3, 29.99, thresholds)).toBe("MEDIUM");
  });

  it("rounds effort before comparing with the threshold", () => {
    // 19.996 rounds to 20.00, which reaches Medium.
    expect(levelFor(0, 19.996, thresholds)).toBe("MEDIUM");
  });

  it("picks the more severe level", () => {
    expect(maxLevel("OK", "MEDIUM")).toBe("MEDIUM");
    expect(maxLevel("HIGH", "MEDIUM")).toBe("HIGH");
    expect(maxLevel("OK", "OK")).toBe("OK");
  });
});

describe("rolling windows (BR-13)", () => {
  it("computes the 7-day window ending on a day", () => {
    expect(windowStartFor("2026-12-27", 7)).toBe("2026-12-21");
    expect(windowStartFor("2027-01-03", 7)).toBe("2026-12-28");
    expect(windowStartFor("2026-12-21", 1)).toBe("2026-12-21");
  });

  it("lists every window end whose window contains a due date", () => {
    const ends = windowEndsContaining("2026-12-21", 7);
    expect(ends).toEqual([
      "2026-12-21",
      "2026-12-22",
      "2026-12-23",
      "2026-12-24",
      "2026-12-25",
      "2026-12-26",
      "2026-12-27",
    ]);
  });

  it("sums deadlines inside the half-open date range [start, end]", () => {
    const deadlines = [
      deadline("before", "2026-12-14", 4),
      deadline("first", "2026-12-21", 4),
      deadline("middle", "2026-12-24", 2),
      deadline("last", "2026-12-27", 5),
      deadline("after", "2026-12-28", 4),
    ];
    expect(statsForWindow(deadlines, "2026-12-27", 7)).toEqual({
      count: 3,
      effortHours: 11,
    });
    // One day later drops 21 Dec and picks up 28 Dec.
    expect(statsForWindow(deadlines, "2026-12-28", 7)).toEqual({
      count: 3,
      effortHours: 11,
    });
    // 14 Dec sits on the start edge of the window ending 20 Dec.
    expect(statsForWindow(deadlines, "2026-12-20", 7)).toEqual({
      count: 1,
      effortHours: 4,
    });
    // Windows ending before 20 Dec see nothing.
    expect(statsForWindow(deadlines, "2026-12-13", 7)).toEqual({
      count: 0,
      effortHours: 0,
    });
  });
});

describe("evaluateDeadlineImpact (FR-F3, FR-F4)", () => {
  it("finds the worst window per student and the overall worst window", () => {
    const byStudent = new Map<string, DeadlineLike[]>([
      [
        "s1",
        [
          deadline("d1", "2026-12-18", 4),
          deadline("d2", "2026-12-21", 5),
          deadline("d3", "2026-12-27", 20),
        ],
      ],
      [
        "s2",
        [
          deadline("e1", "2026-12-16", 12),
          deadline("e2", "2026-12-17", 9),
        ],
      ],
      ["s3", [deadline("f1", "2026-12-22", 2)]],
    ]);

    const impact = evaluateDeadlineImpact({
      deadlinesByStudent: byStudent,
      candidate: { dueDate: "2026-12-21", hours: 10 },
      rules,
    });

    // s1: window 21-27 Dec holds d2 + d3 + candidate = 35 h across 3 deadlines.
    // s2: window 15-21 Dec holds e1 + e2 + candidate = 31 h across 3 deadlines.
    // s3: at most 2 deadlines / 12 h -> OK, not counted as affected.
    expect(impact.maxLevel).toBe("HIGH");
    expect(impact.maxCount).toBe(3);
    expect(impact.maxEffort).toBe(35);
    expect(impact.worstWindowStart).toBe("2026-12-21");
    expect(impact.worstWindowEnd).toBe("2026-12-27");
    expect(impact.worstCount).toBe(3);
    expect(impact.worstEffort).toBe(35);
    expect(impact.affectedStudentCount).toBe(2);
    expect(impact.highStudentCount).toBe(2);
    expect(impact.students.map((s) => s.studentId)).toEqual(["s1", "s2"]);
    expect(impact.students[0]).toMatchObject({
      level: "HIGH",
      count: 3,
      effortHours: 35,
      windowStart: "2026-12-21",
      windowEnd: "2026-12-27",
    });
    expect(impact.students[1]).toMatchObject({
      level: "HIGH",
      count: 3,
      effortHours: 31,
      windowStart: "2026-12-15",
      windowEnd: "2026-12-21",
    });
  });

  it("breaks equal-effort windows toward the earliest window end", () => {
    const byStudent = new Map<string, DeadlineLike[]>([
      ["s2", [deadline("e1", "2026-12-16", 12), deadline("e2", "2026-12-17", 9)]],
    ]);
    const impact = evaluateDeadlineImpact({
      deadlinesByStudent: byStudent,
      candidate: { dueDate: "2026-12-21", hours: 10 },
      rules,
    });
    // Windows ending 21 Dec and 22 Dec both total 31 h; 21 Dec wins.
    expect(impact.worstWindowEnd).toBe("2026-12-21");
  });

  it("excludes the activity being edited so it is not double-counted", () => {
    const byStudent = new Map<string, DeadlineLike[]>([
      ["s1", [deadline("target", "2026-12-21", 5)]],
    ]);
    const impact = evaluateDeadlineImpact({
      deadlinesByStudent: byStudent,
      candidate: { dueDate: "2026-12-21", hours: 5, excludeId: "target" },
      rules,
    });
    expect(impact.maxCount).toBe(1);
    expect(impact.maxEffort).toBe(5);
    expect(impact.maxLevel).toBe("OK");
    expect(impact.affectedStudentCount).toBe(0);
    expect(impact.students).toEqual([]);
  });

  it("counts deadlines on both window edges and not outside", () => {
    const byStudent = new Map<string, DeadlineLike[]>([
      [
        "s1",
        [
          deadline("earlier", "2026-12-20", 8), // pairs with the candidate in windows ending 21-26 Dec
          deadline("edge", "2026-12-27", 2), // pairs with the candidate only in the window ending 27 Dec
        ],
      ],
    ]);
    const impact = evaluateDeadlineImpact({
      deadlinesByStudent: byStudent,
      candidate: { dueDate: "2026-12-21", hours: 4 },
      rules,
    });
    // No window contains all three dates (20 Dec to 27 Dec is 8 days), so any
    // window holds at most two deadlines: 4 + 8 = 12 h or 4 + 2 = 6 h -> OK.
    expect(impact.maxCount).toBe(2);
    expect(impact.maxEffort).toBe(12);
    expect(impact.maxLevel).toBe("OK");
    expect(impact.affectedStudentCount).toBe(0);
  });

  it("handles students without any existing deadlines", () => {
    const impact = evaluateDeadlineImpact({
      deadlinesByStudent: new Map([["s1", []]]),
      candidate: { dueDate: "2026-12-21", hours: 4 },
      rules,
    });
    expect(impact.maxCount).toBe(1);
    expect(impact.maxEffort).toBe(4);
    expect(impact.maxLevel).toBe("OK");
  });

  it("returns neutral values when nobody is enrolled", () => {
    const impact = evaluateDeadlineImpact({
      deadlinesByStudent: new Map(),
      candidate: { dueDate: "2026-12-21", hours: 4 },
      rules,
    });
    expect(impact).toMatchObject({
      maxCount: 0,
      maxEffort: 0,
      maxLevel: "OK",
      worstWindowStart: null,
      worstWindowEnd: null,
      affectedStudentCount: 0,
      highStudentCount: 0,
    });
  });

  it("classifies medium-only impact as affected but not high", () => {
    const byStudent = new Map<string, DeadlineLike[]>([
      ["s1", [deadline("x1", "2026-12-22", 6), deadline("x2", "2026-12-23", 6)]],
    ]);
    const impact = evaluateDeadlineImpact({
      deadlinesByStudent: byStudent,
      candidate: { dueDate: "2026-12-21", hours: 4 },
      rules,
    });
    expect(impact.maxLevel).toBe("MEDIUM");
    expect(impact.affectedStudentCount).toBe(1);
    expect(impact.highStudentCount).toBe(0);
    expect(impact.students[0]?.level).toBe("MEDIUM");
  });
});

describe("term weeks and student workload view (FR-F5, BR-15)", () => {
  it("builds Monday-Sunday weeks overlapping the term", () => {
    const weeks = buildTermWeeks("2026-12-30", "2027-01-05");
    expect(weeks.map((w) => [w.weekStart, w.weekEnd])).toEqual([
      ["2026-12-28", "2027-01-03"],
      ["2027-01-04", "2027-01-10"],
    ]);
    expect(weeks[0]?.days).toHaveLength(7);
    expect(weeks[0]?.days[0]).toBe("2026-12-28");
    expect(weeks[0]?.days[6]).toBe("2027-01-03");
    expect(buildTermWeeks("2026-12-28", "2026-12-28")).toHaveLength(1);
    expect(buildTermWeeks("2027-01-05", "2026-12-30")).toEqual([]);
  });

  it("computes weekly deadlines, effort, contact hours and highest rolling level", () => {
    const deadlines = [
      deadline("d1", "2026-12-22", 4),
      deadline("d2", "2026-12-23", 4),
      deadline("d3", "2026-12-24", 4),
      deadline("next", "2026-12-28", 10),
    ];
    const contact = new Map<string, number>([
      ["2026-12-21", 120],
      ["2026-12-23", 90],
      ["2026-12-28", 180], // belongs to the next week
    ]);
    const weeks = buildStudentWorkloadWeeks({
      termStart: "2026-12-21",
      termEnd: "2027-01-03",
      deadlines,
      contactMinutesByDate: contact,
      rules,
    });

    expect(weeks).toHaveLength(2);
    const first = weeks[0]!;
    expect(first.weekStart).toBe("2026-12-21");
    expect(first.deadlines.map((d) => d.id)).toEqual(["d1", "d2", "d3"]);
    expect(first.deadlineCount).toBe(3);
    expect(first.effortHours).toBe(12);
    expect(first.contactHours).toBe(3.5);
    // Three deadlines in the week reach Medium in the window ending 24 Dec.
    expect(first.level).toBe("MEDIUM");

    const second = weeks[1]!;
    expect(second.deadlines.map((d) => d.id)).toEqual(["next"]);
    expect(second.contactHours).toBe(3);
    // 28 Dec: window 22-28 Dec sees d1(4, 22nd? start is 22 Dec) + d2 + d3 + next = 22 h, 4 deadlines -> HIGH.
    expect(second.level).toBe("HIGH");
  });

  it("reports OK for a week with no deadlines or contact", () => {
    const weeks = buildStudentWorkloadWeeks({
      termStart: "2026-12-21",
      termEnd: "2026-12-27",
      deadlines: [],
      contactMinutesByDate: new Map(),
      rules,
    });
    expect(weeks).toHaveLength(1);
    expect(weeks[0]).toMatchObject({
      deadlineCount: 0,
      effortHours: 0,
      contactHours: 0,
      level: "OK",
    });
  });

  it("computes the current rolling-window level for today", () => {
    const deadlines = [
      deadline("d1", "2026-12-22", 4),
      deadline("d2", "2026-12-23", 4),
      deadline("d3", "2026-12-24", 4),
      deadline("old", "2026-12-10", 20),
    ];
    const current = currentWorkloadLevel(deadlines, "2026-12-24", rules);
    expect(current).toEqual({
      level: "MEDIUM",
      count: 3,
      effortHours: 12,
      windowStart: "2026-12-18",
    });
  });
});
