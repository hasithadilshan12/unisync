import { describe, expect, it } from "vitest";
import {
  evaluateDeadlineCandidate,
  generateDeadlineCandidates,
  generateSlotCandidates,
  isDeadlineCandidateClear,
  rankDeadlineCandidates,
  rankSlotCandidates,
  type DeadlineCandidateEvaluation,
  type SlotCandidateEvaluation,
} from "@/server/scheduling/suggestions";
import type { DeadlineImpact } from "@/server/scheduling/workload";

const d = (iso: string) => new Date(iso);

const medium = { mediumDeadlineCount: 3, mediumEffortHours: 20 };

const impactRules = {
  windowDays: 7,
  mediumDeadlineCount: 3,
  highDeadlineCount: 4,
  mediumEffortHours: 20,
  highEffortHours: 30,
};

describe("generateSlotCandidates", () => {
  const base = {
    now: d("2026-12-21T02:00:00Z"), // Mon 07:30 Colombo
    rangeDays: 2,
    termStart: "2026-12-21",
    termEnd: "2026-12-31",
    dayStartTime: "08:00",
    dayEndTime: "18:00",
    allowedWeekdays: [1, 2], // Mon, Tue
    durationMinutes: 120,
  };

  it("generates 15-minute starts inside working hours for allowed weekdays", () => {
    const slots = generateSlotCandidates({
      ...base,
      preferredStart: d("2026-12-21T02:30:00Z"), // Mon 08:00 Colombo
    });
    // Each day: 08:00..16:00 inclusive on a 15-min grid = 33 starts, 66 total.
    expect(slots).toHaveLength(66);
    expect(slots[0]?.startAt.toISOString()).toBe("2026-12-21T02:30:00.000Z");
    expect(slots[0]?.endAt.toISOString()).toBe("2026-12-21T04:30:00.000Z");
    // Monday last start is 16:00 Colombo, ending at 18:00.
    expect(slots[32]?.startAt.toISOString()).toBe("2026-12-21T10:30:00.000Z");
    expect(slots[32]?.endAt.toISOString()).toBe("2026-12-21T12:30:00.000Z");
    // Tuesday starts at 08:00 Colombo.
    expect(slots[33]?.startAt.toISOString()).toBe("2026-12-22T02:30:00.000Z");
    expect(slots[65]?.startAt.toISOString()).toBe("2026-12-22T10:30:00.000Z");
  });

  it("skips starts that are already in the past relative to now", () => {
    const slots = generateSlotCandidates({
      ...base,
      now: d("2026-12-21T03:00:00Z"), // Mon 08:30 Colombo
      preferredStart: d("2026-12-21T02:30:00Z"),
    });
    // Monday: 08:30..16:00 every 15 min = 31; Tuesday = 33.
    expect(slots).toHaveLength(64);
    expect(slots[0]?.startAt.toISOString()).toBe("2026-12-21T03:00:00.000Z");
  });

  it("searches from max(now, preferredStart) over rangeDays", () => {
    // Preferred time is in the past: the search base becomes now (Mon 19:00),
    // so Monday has no remaining slots and only Tuesday is returned for rangeDays=2.
    const slots = generateSlotCandidates({
      ...base,
      now: d("2026-12-21T13:30:00Z"),
      preferredStart: d("2026-12-21T02:30:00Z"),
    });
    expect(slots).toHaveLength(33);
    expect(slots[0]?.startAt.toISOString()).toBe("2026-12-22T02:30:00.000Z");
  });

  it("honours a future preferred start as the range base", () => {
    const slots = generateSlotCandidates({
      ...base,
      rangeDays: 2,
      allowedWeekdays: [3, 4, 5],
      preferredStart: d("2026-12-23T03:30:00Z"), // Wed 09:00 Colombo
      durationMinutes: 60,
    });
    // 23 Dec and 24 Dec only (Wed, Thu), each 08:00..17:00 = 37 slots.
    expect(slots).toHaveLength(74);
    expect(slots[0]?.startAt.toISOString()).toBe("2026-12-23T02:30:00.000Z");
    expect(slots[0]?.endAt.toISOString()).toBe("2026-12-23T03:30:00.000Z");
    expect(slots[73]?.startAt.toISOString()).toBe("2026-12-24T11:30:00.000Z");
  });

  it("restricts candidates to the term date range", () => {
    const slots = generateSlotCandidates({
      ...base,
      rangeDays: 30,
      preferredStart: d("2026-12-30T02:30:00Z"), // Wed 08:00 Colombo
      allowedWeekdays: [3, 4, 5, 6, 7, 1, 2],
      durationMinutes: 60,
      termEnd: "2027-01-01",
    });
    // Wed 30 Dec, Thu 31 Dec and Fri 1 Jan only; each day has starts from
    // 08:00 to 17:00 on the 15-minute grid = 37 per day, 111 in total.
    expect(slots).toHaveLength(111);
    expect(slots[0]?.startAt.toISOString()).toBe("2026-12-30T02:30:00.000Z");
    expect(slots[36]?.startAt.toISOString()).toBe("2026-12-30T11:30:00.000Z");
    expect(slots[37]?.startAt.toISOString()).toBe("2026-12-31T02:30:00.000Z");
    expect(slots[110]?.startAt.toISOString()).toBe("2027-01-01T11:30:00.000Z");
    expect(slots[110]?.endAt.toISOString()).toBe("2027-01-01T12:30:00.000Z");
  });

  it("returns no candidates when the duration cannot fit in working hours", () => {
    expect(
      generateSlotCandidates({
        ...base,
        preferredStart: d("2026-12-21T02:30:00Z"),
        durationMinutes: 11 * 60,
      }),
    ).toEqual([]);
    expect(
      generateSlotCandidates({
        ...base,
        preferredStart: d("2026-12-21T02:30:00Z"),
        dayStartTime: "18:00",
        dayEndTime: "08:00",
      }),
    ).toEqual([]);
  });

  it("supports a custom grid interval", () => {
    const slots = generateSlotCandidates({
      ...base,
      preferredStart: d("2026-12-21T02:30:00Z"),
      allowedWeekdays: [1],
      rangeDays: 1,
      gridMinutes: 30,
      durationMinutes: 60,
    });
    // 08:00..17:00 every 30 min = 19 starts.
    expect(slots).toHaveLength(19);
    expect(slots[1]?.startAt.toISOString()).toBe("2026-12-21T03:00:00.000Z");
  });
});

describe("rankSlotCandidates", () => {
  const preferred = d("2026-12-21T04:30:00Z"); // 10:00 Colombo

  function cand(
    startIso: string,
    conflictCount: number,
    affectedStudentCount: number,
  ): SlotCandidateEvaluation {
    const startAt = d(startIso);
    return {
      startAt,
      endAt: new Date(startAt.getTime() + 60 * 60 * 1000),
      conflictCount,
      affectedStudentCount,
    };
  }

  const candidates: SlotCandidateEvaluation[] = [
    cand("2026-12-21T04:30:00Z", 0, 0), // 10:00 exact preferred
    cand("2026-12-21T06:00:00Z", 2, 10), // 11:30, more conflicts
    cand("2026-12-21T04:00:00Z", 0, 0), // 09:30, 30 min before preferred
    cand("2026-12-21T04:45:00Z", 0, 0), // 10:15, 15 min after preferred
    cand("2026-12-21T05:00:00Z", 1, 40), // 10:30, one conflict, 40 affected
    cand("2026-12-21T05:15:00Z", 1, 12), // 10:45, one conflict, 12 affected
  ];

  it("sorts clear slots by closeness to the preferred time, then earlier start", () => {
    const suggestions = rankSlotCandidates(candidates, preferred, 3);
    expect(suggestions.map((s) => s.startAt)).toEqual([
      "2026-12-21T04:30:00.000Z", // 0 min
      "2026-12-21T04:45:00.000Z", // +15 min
      "2026-12-21T04:00:00.000Z", // -30 min
    ]);
    expect(suggestions.every((s) => s.clear)).toBe(true);
    expect(suggestions[0]?.endAt).toBe("2026-12-21T05:30:00.000Z");
  });

  it("fills remaining slots with the least-conflicting alternatives marked unclear", () => {
    // Three clear slots exist, so a fourth slot is filled with the contested
    // candidate having the fewest affected students (10:45, 12 affected).
    const suggestions = rankSlotCandidates(candidates, preferred, 4);
    expect(suggestions).toHaveLength(4);
    expect(suggestions.slice(0, 3).every((s) => s.clear)).toBe(true);
    expect(suggestions[3]).toEqual({
      startAt: "2026-12-21T05:15:00.000Z",
      endAt: "2026-12-21T06:15:00.000Z",
      clear: false,
      conflictCount: 1,
      affectedStudentCount: 12,
    });
  });

  it("defaults to at most five suggestions", () => {
    const suggestions = rankSlotCandidates(candidates, preferred);
    expect(suggestions).toHaveLength(5);
    expect(suggestions.slice(0, 3).every((s) => s.clear)).toBe(true);
    expect(suggestions.slice(3).map((s) => s.startAt)).toEqual([
      "2026-12-21T05:15:00.000Z", // 1 conflict, 12 affected
      "2026-12-21T05:00:00.000Z", // 1 conflict, 40 affected
    ]);
    expect(suggestions.slice(3).every((s) => !s.clear)).toBe(true);
  });

  it("prefers fewer conflicts before fewer affected students when filling", () => {
    const contested: SlotCandidateEvaluation[] = [
      cand("2026-12-21T05:00:00Z", 2, 3),
      cand("2026-12-21T05:15:00Z", 1, 50),
      cand("2026-12-21T05:30:00Z", 1, 20),
    ];
    const suggestions = rankSlotCandidates(contested, preferred, 2);
    expect(suggestions.map((s) => s.startAt)).toEqual([
      "2026-12-21T05:30:00.000Z",
      "2026-12-21T05:15:00.000Z",
    ]);
    expect(suggestions.every((s) => !s.clear)).toBe(true);
  });

  it("returns an empty list when there are no candidates", () => {
    expect(rankSlotCandidates([], preferred)).toEqual([]);
  });
});

describe("alternative deadline dates (FR-F2, FR-E8)", () => {
  it("generates one candidate per day from the preferred date over rangeDays", () => {
    const candidates = generateDeadlineCandidates({
      preferredDueAt: d("2026-12-24T04:30:00Z"), // 10:00 Colombo
      now: d("2026-12-23T00:00:00Z"),
      rangeDays: 3,
      termStart: "2026-12-21",
      termEnd: "2026-12-31",
    });
    expect(candidates.map((c) => c.toISOString())).toEqual([
      "2026-12-24T04:30:00.000Z",
      "2026-12-25T04:30:00.000Z",
      "2026-12-26T04:30:00.000Z",
    ]);
  });

  it("keeps the original Colombo time of day even when the due instant shifts date", () => {
    const candidates = generateDeadlineCandidates({
      preferredDueAt: d("2026-12-23T20:00:00Z"), // 01:30 on 24 Dec Colombo
      now: d("2026-12-23T00:00:00Z"),
      rangeDays: 2,
      termStart: "2026-12-21",
      termEnd: "2026-12-31",
    });
    expect(candidates.map((c) => c.toISOString())).toEqual([
      "2026-12-23T20:00:00.000Z", // 01:30 on 24 Dec
      "2026-12-24T20:00:00.000Z", // 01:30 on 25 Dec
    ]);
  });

  it("clamps candidates to the term end date", () => {
    const candidates = generateDeadlineCandidates({
      preferredDueAt: d("2026-12-30T04:30:00Z"),
      now: d("2026-12-29T00:00:00Z"),
      rangeDays: 10,
      termStart: "2026-12-21",
      termEnd: "2027-01-01",
    });
    expect(candidates.map((c) => c.toISOString())).toEqual([
      "2026-12-30T04:30:00.000Z",
      "2026-12-31T04:30:00.000Z",
      "2027-01-01T04:30:00.000Z",
    ]);
  });

  it("skips candidate instants that are not in the future", () => {
    const candidates = generateDeadlineCandidates({
      preferredDueAt: d("2026-12-24T04:30:00Z"),
      now: d("2026-12-24T05:00:00Z"), // after today's candidate time
      rangeDays: 3,
      termStart: "2026-12-21",
      termEnd: "2026-12-31",
    });
    expect(candidates.map((c) => c.toISOString())).toEqual([
      "2026-12-25T04:30:00.000Z",
      "2026-12-26T04:30:00.000Z",
    ]);
  });

  it("moves the first candidate to the term start when the preferred date is before the term", () => {
    const candidates = generateDeadlineCandidates({
      preferredDueAt: d("2026-12-24T04:30:00Z"),
      now: d("2026-12-20T00:00:00Z"),
      rangeDays: 10,
      termStart: "2026-12-28",
      termEnd: "2027-01-02",
    });
    // 28 Dec .. min(2 Jan, 2 Jan) = 6 candidates.
    expect(candidates).toHaveLength(6);
    expect(candidates[0]?.toISOString()).toBe("2026-12-28T04:30:00.000Z");
    expect(candidates[5]?.toISOString()).toBe("2027-01-02T04:30:00.000Z");
  });

  it("returns no candidates when the whole range is before the term", () => {
    expect(
      generateDeadlineCandidates({
        preferredDueAt: d("2026-12-24T04:30:00Z"),
        now: d("2026-12-20T00:00:00Z"),
        rangeDays: 3,
        termStart: "2027-01-10",
        termEnd: "2027-01-20",
      }),
    ).toEqual([]);
  });
});

describe("isDeadlineCandidateClear", () => {
  it("is clear only when both max count and max effort stay below Medium", () => {
    expect(isDeadlineCandidateClear({ maxCount: 2, maxEffort: 19.99 }, medium)).toBe(true);
    expect(isDeadlineCandidateClear({ maxCount: 3, maxEffort: 10 }, medium)).toBe(false);
    expect(isDeadlineCandidateClear({ maxCount: 1, maxEffort: 20 }, medium)).toBe(false);
  });
});

describe("rankDeadlineCandidates", () => {
  function fakeImpact(maxCount: number, maxEffort: number): DeadlineImpact {
    return {
      maxCount,
      maxEffort,
      maxLevel: "OK",
      worstWindowStart: null,
      worstWindowEnd: null,
      worstCount: 0,
      worstEffort: 0,
      affectedStudentCount: 0,
      highStudentCount: 0,
      students: [],
    };
  }

  const preferred = d("2026-12-24T04:30:00Z");
  const candidates: DeadlineCandidateEvaluation[] = [
    { dueAt: d("2026-12-24T04:30:00Z"), impact: fakeImpact(3, 24) }, // a
    { dueAt: d("2026-12-25T04:30:00Z"), impact: fakeImpact(4, 12) }, // b
    { dueAt: d("2026-12-26T04:30:00Z"), impact: fakeImpact(2, 12) }, // c
    { dueAt: d("2026-12-27T04:30:00Z"), impact: fakeImpact(2, 12) }, // d
    { dueAt: d("2026-12-23T04:30:00Z"), impact: fakeImpact(2, 12) }, // e
  ];

  it("sorts by lowest max effort, then lowest max count, then closeness", () => {
    const ranked = rankDeadlineCandidates(candidates, preferred, medium, 10);
    expect(ranked.map((s) => s.dueAt)).toEqual([
      "2026-12-23T04:30:00.000Z", // 12 h, 2, 1 day away
      "2026-12-26T04:30:00.000Z", // 12 h, 2, 2 days away
      "2026-12-27T04:30:00.000Z", // 12 h, 2, 3 days away
      "2026-12-25T04:30:00.000Z", // 12 h, 4
      "2026-12-24T04:30:00.000Z", // 24 h, 3
    ]);
  });

  it("marks clear candidates and limits results", () => {
    const ranked = rankDeadlineCandidates(candidates, preferred, medium);
    expect(ranked).toHaveLength(5);
    const byDue = new Map(ranked.map((s) => [s.dueAt, s]));
    expect(byDue.get("2026-12-23T04:30:00.000Z")).toMatchObject({
      clear: true,
      maxCount: 2,
      maxEffort: 12,
    });
    expect(byDue.get("2026-12-25T04:30:00.000Z")).toMatchObject({ clear: false });
    expect(byDue.get("2026-12-24T04:30:00.000Z")).toMatchObject({
      clear: false,
      maxEffort: 24,
    });

    const top3 = rankDeadlineCandidates(candidates, preferred, medium, 3);
    expect(top3.map((s) => s.dueAt)).toEqual([
      "2026-12-23T04:30:00.000Z",
      "2026-12-26T04:30:00.000Z",
      "2026-12-27T04:30:00.000Z",
    ]);
  });
});

describe("evaluateDeadlineCandidate", () => {
  it("evaluates the candidate on its Colombo due date across all students", () => {
    const deadlinesByStudent = new Map([
      [
        "s1",
        [
          { id: "x1", dueDate: "2026-12-19", hours: 9 },
          { id: "x2", dueDate: "2026-12-20", hours: 9 },
        ],
      ],
      ["s2", [{ id: "y1", dueDate: "2026-12-19", hours: 2 }]],
    ]);
    const result = evaluateDeadlineCandidate({
      dueAt: d("2026-12-21T04:30:00Z"), // 10:00 Colombo on 21 Dec
      hours: 5,
      deadlinesByStudent,
      rules: impactRules,
    });
    expect(result.dueAt.toISOString()).toBe("2026-12-21T04:30:00.000Z");
    expect(result.impact.maxEffort).toBe(23);
    expect(result.impact.maxCount).toBe(3);
    expect(result.impact.maxLevel).toBe("MEDIUM");
    expect(result.impact.affectedStudentCount).toBe(1);
    expect(result.impact.students[0]?.studentId).toBe("s1");
    expect(isDeadlineCandidateClear(result.impact, medium)).toBe(false);
  });

  it("uses the Colombo date for instants just after Colombo midnight", () => {
    const deadlinesByStudent = new Map([
      ["s1", [{ id: "x1", dueDate: "2026-12-21", hours: 9 }]],
    ]);
    // 20 Dec 18:30 UTC = 21 Dec 00:00 Colombo.
    const result = evaluateDeadlineCandidate({
      dueAt: d("2026-12-20T18:30:00Z"),
      hours: 4,
      deadlinesByStudent,
      rules: impactRules,
    });
    // Window ending 21 Dec (15-21 Dec) sees both deadlines: 13 h, 2 -> OK.
    // The important part is the same-day pairing, not the level.
    expect(result.impact.maxCount).toBe(2);
    expect(result.impact.maxEffort).toBe(13);
  });

  it("excludes the edited activity from its own impact", () => {
    const deadlinesByStudent = new Map([
      ["s1", [{ id: "target", dueDate: "2026-12-21", hours: 4 }]],
    ]);
    const result = evaluateDeadlineCandidate({
      dueAt: d("2026-12-21T04:30:00Z"),
      hours: 4,
      deadlinesByStudent,
      excludeId: "target",
      rules: impactRules,
    });
    expect(result.impact.maxCount).toBe(1);
    expect(result.impact.maxEffort).toBe(4);
  });
});
