/**
 * Pure conflict-detection rules (FR-E, BR-01..BR-11).
 * No database or Next.js imports so these can be unit tested directly.
 */
import { overlapMinutes } from "@/lib/time";

export type ClashKind = "STUDENT" | "LECTURER" | "BOTH";

/** Half-open interval overlap in minutes; 0 when touching or disjoint. */
export function sessionOverlapMinutes(
  aStart: Date,
  aEnd: Date,
  bStart: Date,
  bEnd: Date,
): number {
  return overlapMinutes(aStart, aEnd, bStart, bEnd);
}

/**
 * Classify an overlapping pair. `sharedStudentCount` is the size of the
 * intersection of the two offerings' enrolled students; `sameLecturer` is true
 * when both sessions have the same non-null conducting lecturer.
 */
export function classifyClash(
  sharedStudentCount: number,
  sameLecturer: boolean,
): ClashKind | null {
  const sharesStudents = sharedStudentCount > 0;
  if (sharesStudents && sameLecturer) return "BOTH";
  if (sharesStudents) return "STUDENT";
  if (sameLecturer) return "LECTURER";
  return null;
}

/** True when the two sets share at least one enrolled student. */
export function shareAnyStudent(a: Iterable<string>, b: Set<string>): boolean {
  for (const id of a) if (b.has(id)) return true;
  return false;
}

/** Sorted intersection of two student id collections. */
export function intersectStudents(
  a: Iterable<string>,
  b: Iterable<string>,
): string[] {
  const setB = b instanceof Set ? b : new Set(b);
  const out = new Set<string>();
  for (const id of a) if (setB.has(id)) out.add(id);
  return [...out].sort();
}

/** One overlapping published session that conflicts with a proposed session. */
export type ConflictDetail = {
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

/**
 * Builds conflict details from a proposed session and candidate published
 * sessions. `studentsByOffering` maps offering -> enrolled student ids and
 * `studentInfo` resolves names for the affected preview.
 */
export function findSessionConflicts(input: {
  proposed: {
    offeringId: string;
    lecturerId: string | null;
    startAt: Date;
    endAt: Date;
  };
  published: {
    id: string;
    offeringId: string;
    lecturerId: string | null;
    title: string;
    type: string;
    courseCode: string;
    courseTitle: string;
    startAt: Date;
    endAt: Date;
  }[];
  studentsByOffering: Map<string, Set<string>>;
  studentInfo: Map<string, { fullName: string; registrationNo: string | null }>;
  previewLimit?: number;
}): ConflictDetail[] {
  const proposedStudents = input.studentsByOffering.get(input.proposed.offeringId) ?? new Set<string>();
  const conflicts: ConflictDetail[] = [];

  for (const other of input.published) {
    const overlap = sessionOverlapMinutes(
      input.proposed.startAt,
      input.proposed.endAt,
      other.startAt,
      other.endAt,
    );
    if (overlap <= 0) continue;

    const otherStudents = input.studentsByOffering.get(other.offeringId) ?? new Set<string>();
    const shared =
      other.offeringId === input.proposed.offeringId
        ? [...proposedStudents]
        : intersectStudents(proposedStudents, otherStudents);
    const sameLecturer =
      input.proposed.lecturerId !== null &&
      input.proposed.lecturerId === other.lecturerId;
    const kind = classifyClash(shared.length, sameLecturer);
    if (!kind) continue;

    const limit = input.previewLimit ?? 10;
    conflicts.push({
      activityId: other.id,
      title: other.title,
      type: other.type,
      courseCode: other.courseCode,
      courseTitle: other.courseTitle,
      offeringId: other.offeringId,
      startAt: other.startAt.toISOString(),
      endAt: other.endAt.toISOString(),
      overlapMinutes: overlap,
      kind,
      affectedStudentCount: shared.length,
      affectedStudents: shared.slice(0, limit).map((id) => ({
        id,
        fullName: input.studentInfo.get(id)?.fullName ?? "Student",
        registrationNo: input.studentInfo.get(id)?.registrationNo ?? null,
      })),
    });
  }

  return conflicts.sort((a, b) => a.startAt.localeCompare(b.startAt));
}
