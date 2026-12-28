import { describe, expect, it } from "vitest";
import {
  classifyClash,
  findSessionConflicts,
  intersectStudents,
  sessionOverlapMinutes,
  shareAnyStudent,
  type ConflictDetail,
} from "@/server/scheduling/conflict";

const d = (iso: string) => new Date(iso);

describe("clash classification (BR-01..BR-06)", () => {
  it("returns null when neither students nor lecturer are shared", () => {
    expect(classifyClash(0, false)).toBeNull();
  });

  it("classifies shared students only", () => {
    expect(classifyClash(3, false)).toBe("STUDENT");
  });

  it("classifies same lecturer only", () => {
    expect(classifyClash(0, true)).toBe("LECTURER");
  });

  it("classifies both together as BOTH", () => {
    expect(classifyClash(1, true)).toBe("BOTH");
  });

  it("intersects student sets deterministically", () => {
    expect(intersectStudents(["s3", "s1", "s2"], ["s2", "s3", "s9"])).toEqual([
      "s2",
      "s3",
    ]);
    expect(intersectStudents(["s1"], new Set(["s1", "s1", "s2"]))).toEqual(["s1"]);
    expect(intersectStudents([], ["s1"])).toEqual([]);
    expect(shareAnyStudent(["s1", "s2"], new Set(["s2"]))).toBe(true);
    expect(shareAnyStudent(["s1"], new Set(["s2"]))).toBe(false);
  });
});

describe("findSessionConflicts (FR-E)", () => {
  const published = [
    {
      id: "act-b",
      offeringId: "off-dbms",
      lecturerId: "lec-2",
      title: "DBMS Lecture",
      type: "LECTURE",
      courseCode: "IT2020",
      courseTitle: "Database Systems",
      startAt: d("2026-12-21T05:30:00Z"), // Mon 11:00 Colombo
      endAt: d("2026-12-21T07:30:00Z"), // Mon 13:00 Colombo
    },
    {
      id: "act-a",
      offeringId: "off-net",
      lecturerId: "lec-1",
      title: "Networks Lecture",
      type: "LECTURE",
      courseCode: "IT2040",
      courseTitle: "Computer Networks",
      startAt: d("2026-12-21T05:00:00Z"), // Mon 10:30 Colombo
      endAt: d("2026-12-21T06:30:00Z"),
    },
  ];

  function baseInput(): Parameters<typeof findSessionConflicts>[0] {
    return {
      proposed: {
        offeringId: "off-ds",
        lecturerId: "lec-1",
        startAt: d("2026-12-21T04:30:00Z"), // Mon 10:00 Colombo
        endAt: d("2026-12-21T06:30:00Z"), // Mon 12:00 Colombo
      },
      published,
      studentsByOffering: new Map<string, Set<string>>([
        ["off-ds", new Set(["s1", "s2", "s3"])],
        ["off-dbms", new Set(["s3", "s4", "s5"])],
        ["off-net", new Set(["s9"])],
      ]),
      studentInfo: new Map([
        ["s3", { fullName: "Saman Silva", registrationNo: "IT/2024/003" }],
      ]),
    };
  }

  it("reports an overlapping session sharing students, with overlap minutes and names", () => {
    const conflicts = findSessionConflicts(baseInput());
    const dbms = conflicts.find((c) => c.activityId === "act-b");
    expect(dbms).toBeDefined();
    expect(dbms).toMatchObject({
      kind: "STUDENT",
      overlapMinutes: 60,
      affectedStudentCount: 1,
      offeringId: "off-dbms",
      courseCode: "IT2020",
    });
    expect(dbms?.affectedStudents).toEqual([
      { id: "s3", fullName: "Saman Silva", registrationNo: "IT/2024/003" },
    ]);
  });

  it("reports a same-lecturer overlap even without shared students", () => {
    const conflicts = findSessionConflicts(baseInput());
    const networks = conflicts.find((c) => c.activityId === "act-a");
    expect(networks).toMatchObject({
      kind: "LECTURER",
      overlapMinutes: 90,
      affectedStudentCount: 0,
    });
  });

  it("sorts conflicts by the conflicting session start time", () => {
    const conflicts = findSessionConflicts(baseInput());
    expect(conflicts.map((c) => c.activityId)).toEqual(["act-a", "act-b"]);
  });

  it("marks a shared-student + same-lecturer overlap as BOTH", () => {
    const input = baseInput();
    input.published = [
      { ...published[0]!, lecturerId: "lec-1" },
    ];
    const conflicts = findSessionConflicts(input);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.kind).toBe("BOTH");
  });

  it("ignores touching sessions and sessions with no shared student or lecturer", () => {
    const input = baseInput();
    input.published = [
      {
        ...published[0]!,
        startAt: d("2026-12-21T06:30:00Z"), // starts exactly when proposed ends
        endAt: d("2026-12-21T08:30:00Z"),
        lecturerId: "lec-2",
      },
      {
        ...published[0]!,
        id: "act-far",
        offeringId: "off-other",
        startAt: d("2026-12-22T04:30:00Z"),
        endAt: d("2026-12-22T06:30:00Z"),
        lecturerId: "lec-2",
      },
    ];
    expect(findSessionConflicts(input)).toEqual([]);
  });

  it("treats another session of the same offering as sharing all enrolled students", () => {
    const input = baseInput();
    input.proposed.lecturerId = null;
    input.published = [
      {
        ...published[0]!,
        id: "act-same-offering",
        offeringId: "off-ds",
        lecturerId: "lec-9",
      },
    ];
    const conflicts = findSessionConflicts(input);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toMatchObject({
      kind: "STUDENT",
      overlapMinutes: 60,
      affectedStudentCount: 3,
    });
  });

  it("does not create a conflict from the same offering with no enrolled students", () => {
    const input = baseInput();
    input.proposed.lecturerId = null;
    input.studentsByOffering.set("off-ds", new Set());
    input.published = [
      { ...published[0]!, id: "act-same", offeringId: "off-ds", lecturerId: "lec-9" },
    ];
    expect(findSessionConflicts(input)).toEqual([]);
  });

  it("caps the affected student preview but keeps the full count", () => {
    const input = baseInput();
    input.studentsByOffering.set("off-ds", new Set(["s1", "s2", "s3", "s4", "s5"]));
    input.studentsByOffering.set("off-dbms", new Set(["s1", "s2", "s3", "s4", "s5"]));
    input.published = [published[0]!];
    const [conflict] = findSessionConflicts({ ...input, previewLimit: 2 });
    expect(conflict?.affectedStudentCount).toBe(5);
    expect(conflict?.affectedStudents).toHaveLength(2);
    // Students without profile info still resolve to a readable placeholder.
    expect(conflict?.affectedStudents.every((s) => s.fullName.length > 0)).toBe(true);
  });

  it("measures whole-minute overlaps with sessionOverlapMinutes", () => {
    expect(
      sessionOverlapMinutes(
        d("2026-12-21T10:00:00Z"),
        d("2026-12-21T11:00:00Z"),
        d("2026-12-21T10:30:00Z"),
        d("2026-12-21T11:30:00Z"),
      ),
    ).toBe(30);
  });
});

// Type-level guard: exported detail shape stays serialisable for the API.
const _sampleDetail: ConflictDetail | null = null;
void _sampleDetail;
