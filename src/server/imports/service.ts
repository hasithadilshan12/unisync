/**
 * CSV bulk imports for students and enrolments (FR-B9, FR-B10, NFR-S6).
 * Header/type/size/UTF-8 problems abort the whole file. Row-level problems are
 * reported per row while valid rows are applied in one transaction.
 */
import "server-only";
import { and, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  courseOfferings,
  courses,
  enrollments,
  programmes,
  terms,
  users,
} from "@/db/schema";
import { parseCsvWithHeader } from "@/lib/csv";
import { emailSchema } from "@/lib/validation";
import { writeAudit } from "@/server/audit";
import { hashPassword } from "@/server/auth/password";
import { generateTemporaryPassword } from "@/server/users/service";
import type { SessionUser } from "@/server/auth/session";
import { requireRole } from "@/server/auth/guards";
import { ApiError } from "@/server/http";

export const MAX_CSV_BYTES = 1024 * 1024;
export const MAX_CSV_ROWS = 5000;

/** Reads and validates a single uploaded CSV file from multipart form-data. */
export async function readCsvUpload(request: Request): Promise<string> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("multipart/form-data")) {
    throw new ApiError(
      400,
      "INVALID_FILE",
      "Upload the CSV as multipart/form-data using the 'file' field.",
    );
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    throw new ApiError(400, "INVALID_FILE", "Could not read the uploaded file.");
  }
  const file = form.get("file");
  if (!file || typeof file === "string") {
    throw new ApiError(400, "INVALID_FILE", "Choose a CSV file to upload (field 'file').");
  }
  const name = (file.name ?? "").toLowerCase();
  if (!name.endsWith(".csv")) {
    throw new ApiError(400, "INVALID_FILE_TYPE", "Only .csv files are accepted.");
  }
  const type = (file.type ?? "").toLowerCase();
  const allowedTypes = [
    "",
    "text/csv",
    "application/csv",
    "application/vnd.ms-excel",
    "text/plain",
    "application/octet-stream",
  ];
  if (!allowedTypes.includes(type)) {
    throw new ApiError(
      400,
      "INVALID_FILE_TYPE",
      "Only CSV files (text/csv) are accepted.",
    );
  }
  if (file.size > MAX_CSV_BYTES) {
    throw new ApiError(413, "FILE_TOO_LARGE", "CSV files must be 1 MB or smaller.");
  }
  const buffer = await file.arrayBuffer();
  if (buffer.byteLength === 0) {
    throw new ApiError(400, "INVALID_FILE", "The uploaded CSV file is empty.");
  }
  try {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const text = decoder.decode(buffer);
    return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  } catch {
    throw new ApiError(400, "INVALID_ENCODING", "The CSV file must be UTF-8 encoded.");
  }
}

function assertHeaders(headers: string[], required: string[]): void {
  const missing = required.filter((h) => !headers.includes(h));
  if (missing.length > 0) {
    throw new ApiError(
      400,
      "INVALID_HEADERS",
      `The CSV is missing required column(s): ${missing.join(", ")}. Download the template and keep the header row.`,
    );
  }
}

// ---------------------------------------------------------------------------
// Student import
// ---------------------------------------------------------------------------

export type StudentImportRowResult = {
  row: number;
  status: "created" | "skipped" | "error";
  fullName: string;
  email: string;
  registrationNo: string;
  programmeCode: string;
  message?: string;
};

export async function importStudents(actor: SessionUser, csvText: string) {
  requireRole(actor, "ADMIN");
  let parsed: ReturnType<typeof parseCsvWithHeader>;
  try {
    parsed = parseCsvWithHeader(csvText);
  } catch (error) {
    throw new ApiError(400, "INVALID_FILE", (error as Error).message);
  }
  if (parsed.records.length === 0) {
    throw new ApiError(400, "EMPTY_FILE", "The CSV has a header but no data rows.");
  }
  if (parsed.records.length > MAX_CSV_ROWS) {
    throw new ApiError(413, "TOO_MANY_ROWS", `CSV files may contain at most ${MAX_CSV_ROWS} data rows.`);
  }
  assertHeaders(parsed.headers, ["full_name", "email", "registration_no", "programme_code"]);

  const programmeRows = await db
    .select({ id: programmes.id, code: programmes.code, isActive: programmes.isActive })
    .from(programmes);
  const programmeByCode = new Map(programmeRows.map((p) => [p.code.toUpperCase(), p]));

  const results: StudentImportRowResult[] = [];
  const validRows: {
    row: number;
    email: string;
    fullName: string;
    registrationNo: string;
    programmeId: string;
    rowResult: StudentImportRowResult;
  }[] = [];
  const batchEmails = new Set<string>();
  const batchRegNos = new Set<string>();

  for (const record of parsed.records) {
    const v = record.values;
    const fullName = (v.full_name ?? "").trim().replace(/\s+/g, " ");
    const email = (v.email ?? "").trim().toLowerCase();
    const registrationNo = (v.registration_no ?? "").trim();
    const programmeCode = (v.programme_code ?? "").trim().toUpperCase();

    const rowResult: StudentImportRowResult = {
      row: record.line,
      status: "error",
      fullName,
      email,
      registrationNo,
      programmeCode,
    };

    const problems: string[] = [];
    if (fullName.length < 2) problems.push("Full name is required (at least 2 characters).");
    if (fullName.length > 150) problems.push("Full name must be at most 150 characters.");
    if (!emailSchema.safeParse(email).success) problems.push("Email is not valid.");
    if (!registrationNo) problems.push("Registration number is required.");
    else if (registrationNo.length > 40) problems.push("Registration number is too long.");
    const programme = programmeByCode.get(programmeCode);
    if (!programme) problems.push(`Unknown programme code "${programmeCode}".`);
    else if (!programme.isActive) problems.push(`Programme "${programmeCode}" is inactive.`);

    if (problems.length > 0) {
      rowResult.message = problems.join(" ");
      results.push(rowResult);
      continue;
    }
    if (batchEmails.has(email) || batchRegNos.has(registrationNo)) {
      rowResult.status = "skipped";
      rowResult.message = "Duplicate of an earlier row in this file.";
      results.push(rowResult);
      continue;
    }
    batchEmails.add(email);
    batchRegNos.add(registrationNo);
    validRows.push({
      row: record.line,
      email,
      fullName,
      registrationNo,
      programmeId: programme!.id,
      rowResult,
    });
  }

  // Check existing accounts (email or registration number).
  const emails = validRows.map((r) => r.email);
  const regNos = validRows.map((r) => r.registrationNo);
  const existingRows =
    emails.length === 0
      ? []
      : await db
          .select({
            email: users.email,
            registrationNo: users.registrationNo,
          })
          .from(users)
          .where(
            and(
              // email is unique; reg no is unique when not null
              inArray(users.email, emails),
            ),
          );
  const existingByEmail = new Set(existingRows.map((r) => r.email.toLowerCase()));
  const existingRegRows =
    regNos.length === 0
      ? []
      : await db
          .select({ registrationNo: users.registrationNo, email: users.email })
          .from(users)
          .where(inArray(users.registrationNo, regNos));
  const existingByReg = new Map<string, string>();
  for (const r of existingRegRows) {
    if (r.registrationNo) existingByReg.set(r.registrationNo, r.email);
  }

  const toCreate: typeof validRows = [];
  const skippedResults: StudentImportRowResult[] = [];

  for (const item of validRows) {
    if (existingByEmail.has(item.email)) {
      item.rowResult.status = "skipped";
      item.rowResult.message = "An account with this email already exists.";
      skippedResults.push(item.rowResult);
      continue;
    }
    if (existingByReg.has(item.registrationNo)) {
      item.rowResult.status = "error";
      item.rowResult.message = "Registration number is already used by another account.";
      skippedResults.push(item.rowResult);
      continue;
    }
    toCreate.push(item);
  }

  // One temporary password for the batch (must be changed at first login).
  let batchTemporaryPassword: string | null = null;
  if (toCreate.length > 0) {
    batchTemporaryPassword = generateTemporaryPassword();
    const passwordHash = await hashPassword(batchTemporaryPassword);
    const now = new Date();
    await db.transaction(async (tx) => {
      for (const item of toCreate) {
        await tx.insert(users).values({
          email: item.email,
          passwordHash,
          fullName: item.fullName,
          role: "STUDENT",
          registrationNo: item.registrationNo,
          programmeId: item.programmeId,
          isActive: true,
          mustChangePassword: true,
          createdAt: now,
          updatedAt: now,
        });
        item.rowResult.status = "created";
        item.rowResult.message = "Account created. Temporary password must be changed at first login.";
      }
      await writeAudit({
        userId: actor.id,
        action: "CSV_IMPORT_STUDENTS",
        entityType: "import",
        entityId: "students",
        details: {
          totalRows: parsed.records.length,
          created: toCreate.length,
          skipped: skippedResults.filter((r) => r.status === "skipped").length,
          errors: skippedResults.filter((r) => r.status === "error").length,
        },
      });
    });
  } else {
    await writeAudit({
      userId: actor.id,
      action: "CSV_IMPORT_STUDENTS",
      entityType: "import",
      entityId: "students",
      details: {
        totalRows: parsed.records.length,
        created: 0,
        skipped: skippedResults.filter((r) => r.status === "skipped").length,
        errors: skippedResults.filter((r) => r.status === "error").length,
      },
    });
  }

  // Preserve original row order in results.
  const byRow = new Map<number, StudentImportRowResult>();
  for (const r of results) byRow.set(r.row, r);
  for (const r of skippedResults) byRow.set(r.row, r);
  for (const r of toCreate) byRow.set(r.row, r.rowResult);
  const ordered = [...byRow.values()].sort((a, b) => a.row - b.row);

  return {
    type: "students" as const,
    totalRows: parsed.records.length,
    created: toCreate.length,
    skipped: ordered.filter((r) => r.status === "skipped").length,
    errors: ordered.filter((r) => r.status === "error").length,
    batchTemporaryPassword,
    results: ordered,
  };
}

// ---------------------------------------------------------------------------
// Enrolment import
// ---------------------------------------------------------------------------

export type EnrolmentImportRowResult = {
  row: number;
  status: "enrolled" | "skipped" | "error";
  term: string;
  courseCode: string;
  section: string;
  student: string;
  message?: string;
};

export async function importEnrolments(actor: SessionUser, csvText: string) {
  requireRole(actor, "ADMIN");
  let parsed: ReturnType<typeof parseCsvWithHeader>;
  try {
    parsed = parseCsvWithHeader(csvText);
  } catch (error) {
    throw new ApiError(400, "INVALID_FILE", (error as Error).message);
  }
  if (parsed.records.length === 0) {
    throw new ApiError(400, "EMPTY_FILE", "The CSV has a header but no data rows.");
  }
  if (parsed.records.length > MAX_CSV_ROWS) {
    throw new ApiError(413, "TOO_MANY_ROWS", `CSV files may contain at most ${MAX_CSV_ROWS} data rows.`);
  }
  assertHeaders(parsed.headers, ["term", "course_code", "section", "student_email", "registration_no"]);

  const [termRows, courseRows, offeringRows] = await Promise.all([
    db.select({ id: terms.id, name: terms.name }).from(terms),
    db.select({ id: courses.id, code: courses.code }).from(courses),
    db
      .select({
        id: courseOfferings.id,
        courseId: courseOfferings.courseId,
        termId: courseOfferings.termId,
        section: courseOfferings.section,
      })
      .from(courseOfferings),
  ]);
  const termByName = new Map(termRows.map((t) => [t.name.trim().toLowerCase(), t]));
  const courseByCode = new Map(courseRows.map((c) => [c.code.toUpperCase(), c]));
  const offeringByKey = new Map(
    offeringRows.map((o) => [`${o.courseId}|${o.termId}|${o.section.trim().toLowerCase()}`, o]),
  );

  type ParsedRow = {
    row: number;
    termName: string;
    courseCode: string;
    section: string;
    email: string;
    registrationNo: string;
    offeringId?: string;
    studentId?: string;
    result: EnrolmentImportRowResult;
  };
  const parsedRows: ParsedRow[] = [];
  const resultByRow = new Map<number, EnrolmentImportRowResult>();
  const unknownEmailRows: ParsedRow[] = [];
  const unknownRegRows: ParsedRow[] = [];

  for (const record of parsed.records) {
    const v = record.values;
    const termName = (v.term ?? "").trim();
    const courseCode = (v.course_code ?? "").trim().toUpperCase();
    const sectionRaw = (v.section ?? "").trim();
    const section = sectionRaw || "Main";
    const email = (v.student_email ?? "").trim().toLowerCase();
    const registrationNo = (v.registration_no ?? "").trim();
    const student = email || registrationNo;

    const result: EnrolmentImportRowResult = {
      row: record.line,
      status: "error",
      term: termName,
      courseCode,
      section,
      student,
    };
    const row: ParsedRow = {
      row: record.line,
      termName,
      courseCode,
      section,
      email,
      registrationNo,
      result,
    };

    const problems: string[] = [];
    if (!termName) problems.push("Term is required.");
    if (!courseCode) problems.push("Course code is required.");
    if (!email && !registrationNo) problems.push("Student email or registration number is required.");
    if (email && !emailSchema.safeParse(email).success) problems.push("Student email is not valid.");

    const term = termByName.get(termName.toLowerCase());
    if (termName && !term) problems.push(`Unknown term "${termName}".`);
    const course = courseByCode.get(courseCode);
    if (courseCode && !course) problems.push(`Unknown course code "${courseCode}".`);
    let offeringId: string | undefined;
    if (term && course) {
      const offering = offeringByKey.get(
        `${course.id}|${term.id}|${section.toLowerCase()}`,
      );
      if (!offering) {
        problems.push(
          `No offering exists for ${courseCode} section "${section}" in ${termName}. Create the offering first.`,
        );
      } else {
        offeringId = offering.id;
      }
    }

    if (problems.length > 0) {
      result.message = problems.join(" ");
      parsedRows.push(row);
      resultByRow.set(row.row, result);
      continue;
    }
    row.offeringId = offeringId;
    parsedRows.push(row);
    resultByRow.set(row.row, result);
    if (email) unknownEmailRows.push(row);
    if (!email && registrationNo) unknownRegRows.push(row);
    if (email && registrationNo) unknownRegRows.push(row);
  }

  // Resolve students by email and/or registration number.
  const emails = [...new Set(unknownEmailRows.map((r) => r.email).filter(Boolean))];
  const regNos = [...new Set(unknownRegRows.map((r) => r.registrationNo).filter(Boolean))];
  const [byEmailRows, byRegRows] = await Promise.all([
    emails.length
      ? db
          .select({
            id: users.id,
            email: users.email,
            registrationNo: users.registrationNo,
            role: users.role,
            isActive: users.isActive,
            fullName: users.fullName,
          })
          .from(users)
          .where(inArray(users.email, emails))
      : Promise.resolve([]),
    regNos.length
      ? db
          .select({
            id: users.id,
            email: users.email,
            registrationNo: users.registrationNo,
            role: users.role,
            isActive: users.isActive,
            fullName: users.fullName,
          })
          .from(users)
          .where(inArray(users.registrationNo, regNos))
      : Promise.resolve([]),
  ]);
  type StudentCache = {
    id: string;
    email: string;
    registrationNo: string | null;
    role: string;
    isActive: boolean;
    fullName: string;
  };
  const emailMap = new Map<string, StudentCache>();
  for (const u of byEmailRows) emailMap.set(u.email.toLowerCase(), u);
  const regMap = new Map<string, StudentCache>();
  for (const u of byRegRows) if (u.registrationNo) regMap.set(u.registrationNo, u);

  const ready: ParsedRow[] = [];
  for (const row of parsedRows) {
    // Rows already in error state are left untouched.
    if (row.result.status === "error" && row.result.message) continue;
    let student: StudentCache | undefined;
    if (row.email && row.registrationNo) {
      const byEmail = emailMap.get(row.email);
      const byReg = regMap.get(row.registrationNo);
      if (!byEmail && !byReg) {
        row.result.message = "No student account matches that email and registration number.";
      } else if (byEmail && byReg && byEmail.id !== byReg.id) {
        row.result.message = "The email and registration number belong to different accounts.";
      } else {
        student = byEmail ?? byReg;
      }
    } else if (row.email) {
      student = emailMap.get(row.email);
      if (!student) row.result.message = `No student account found with email "${row.email}". Import students first.`;
    } else {
      student = regMap.get(row.registrationNo);
      if (!student) row.result.message = `No student account found with registration number "${row.registrationNo}". Import students first.`;
    }

    if (!student) {
      resultByRow.set(row.row, row.result);
      continue;
    }
    if (student.role !== "STUDENT") {
      row.result.message = "This account is not a student account.";
      resultByRow.set(row.row, row.result);
      continue;
    }
    if (!student.isActive) {
      row.result.message = "This student account is deactivated.";
      resultByRow.set(row.row, row.result);
      continue;
    }
    row.studentId = student.id;
    row.result.student = student.email;
    ready.push(row);
  }

  // Dedupe against existing enrolments and within the file.
  const targetOfferingIds = [...new Set(ready.map((r) => r.offeringId!))];
  const existing = targetOfferingIds.length
    ? await db
        .select({ offeringId: enrollments.offeringId, studentId: enrollments.studentId })
        .from(enrollments)
        .where(inArray(enrollments.offeringId, targetOfferingIds))
    : [];
  const existingKeys = new Set(existing.map((e) => `${e.offeringId}|${e.studentId}`));

  const toInsert: ParsedRow[] = [];
  for (const row of ready) {
    const key = `${row.offeringId}|${row.studentId}`;
    if (existingKeys.has(key)) {
      row.result.status = "skipped";
      row.result.message = "Already enrolled in this offering.";
      resultByRow.set(row.row, row.result);
      continue;
    }
    existingKeys.add(key);
    toInsert.push(row);
  }

  if (toInsert.length > 0) {
    const now = new Date();
    await db.transaction(async (tx) => {
      await tx
        .insert(enrollments)
        .values(
          toInsert.map((r) => ({
            offeringId: r.offeringId!,
            studentId: r.studentId!,
            createdAt: now,
          })),
        )
        .onConflictDoNothing();
      for (const r of toInsert) {
        r.result.status = "enrolled";
        r.result.message = "Enrolled.";
        resultByRow.set(r.row, r.result);
      }
      await writeAudit({
        userId: actor.id,
        action: "CSV_IMPORT_ENROLMENTS",
        entityType: "import",
        entityId: "enrolments",
        details: {
          totalRows: parsed.records.length,
          enrolled: toInsert.length,
          skipped: [...resultByRow.values()].filter((r) => r.status === "skipped").length,
          errors: [...resultByRow.values()].filter((r) => r.status === "error").length,
        },
      });
    });
  } else {
    await writeAudit({
      userId: actor.id,
      action: "CSV_IMPORT_ENROLMENTS",
      entityType: "import",
      entityId: "enrolments",
      details: {
        totalRows: parsed.records.length,
        enrolled: 0,
        skipped: [...resultByRow.values()].filter((r) => r.status === "skipped").length,
        errors: [...resultByRow.values()].filter((r) => r.status === "error").length,
      },
    });
  }

  const ordered = [...resultByRow.values()].sort((a, b) => a.row - b.row);
  return {
    type: "enrolments" as const,
    totalRows: parsed.records.length,
    enrolled: ordered.filter((r) => r.status === "enrolled").length,
    skipped: ordered.filter((r) => r.status === "skipped").length,
    errors: ordered.filter((r) => r.status === "error").length,
    results: ordered,
  };
}
