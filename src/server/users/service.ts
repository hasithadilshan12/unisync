/**
 * User administration (FR-A3, FR-A4, FR-A9, FR-K). ADMIN only.
 * Role/status changes and password resets revoke all sessions of the target.
 */
import "server-only";
import { randomBytes } from "node:crypto";
import { and, asc, count, eq, ilike, inArray, ne, or } from "drizzle-orm";
import { db } from "@/db";
import {
  courseOfferings,
  courses,
  offeringLecturers,
  programmeCoordinators,
  programmes,
  users,
  type UserRole,
} from "@/db/schema";
import { ROLE_LABELS } from "@/lib/constants";
import type { z } from "zod";
import type { resetPasswordSchema, userCreateSchema, userUpdateSchema } from "@/lib/admin-schemas";
import { writeAudit } from "@/server/audit";
import { hashPassword, passwordPolicyError } from "@/server/auth/password";
import { revokeAllSessionsForUser } from "@/server/auth/session";
import type { SessionUser } from "@/server/auth/session";
import { requireRole } from "@/server/auth/guards";
import { isUniqueViolation } from "@/server/db-errors";
import { ApiError } from "@/server/http";

const ROLES: UserRole[] = ["STUDENT", "LECTURER", "COORDINATOR", "ADMIN"];

function requireAdmin(user: SessionUser): void {
  requireRole(user, "ADMIN");
}

/** Generates a readable one-time password that satisfies the password policy. */
export function generateTemporaryPassword(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  const bytes = randomBytes(10);
  let letters = "";
  for (let i = 0; i < 8; i++) letters += alphabet[bytes[i]! % alphabet.length]!;
  const digits = (bytes[8]! % 90) + 10;
  return `Uni-${letters}${digits}`;
}

type UserRow = typeof users.$inferSelect;

function publicUser(row: UserRow) {
  return {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    role: row.role,
    roleLabel: ROLE_LABELS[row.role] ?? row.role,
    registrationNo: row.registrationNo,
    programmeId: row.programmeId,
    contactNo: row.contactNo,
    isActive: row.isActive,
    mustChangePassword: row.mustChangePassword,
    lastLoginAt: row.lastLoginAt,
    lockedUntil: row.lockedUntil && row.lockedUntil > new Date() ? row.lockedUntil : null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function listUsers(
  actor: SessionUser,
  filters: {
    role?: string | null;
    q?: string | null;
    programmeId?: string | null;
    isActive?: string | null;
    page?: number;
    pageSize?: number;
  } = {},
) {
  requireAdmin(actor);
  const page = Math.max(1, Math.floor(filters.page ?? 1));
  const pageSize = Math.min(100, Math.max(1, Math.floor(filters.pageSize ?? 20)));
  const conditions = [];

  if (filters.role) {
    const roles = filters.role
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter((s): s is UserRole => ROLES.includes(s as UserRole));
    if (roles.length > 0) conditions.push(inArray(users.role, roles));
  }
  if (filters.isActive === "true") conditions.push(eq(users.isActive, true));
  if (filters.isActive === "false") conditions.push(eq(users.isActive, false));
  if (filters.programmeId) conditions.push(eq(users.programmeId, filters.programmeId));
  if (filters.q && filters.q.trim()) {
    const pattern = `%${filters.q.trim().replace(/[%_\\]/g, "\\$&")}%`;
    conditions.push(
      or(
        ilike(users.fullName, pattern),
        ilike(users.email, pattern),
        ilike(users.registrationNo, pattern),
      )!,
    );
  }
  const where = conditions.length ? and(...conditions) : undefined;

  const [rows, [totalRow]] = await Promise.all([
    db
      .select({
        user: users,
        programmeCode: programmes.code,
        programmeName: programmes.name,
      })
      .from(users)
      .leftJoin(programmes, eq(programmes.id, users.programmeId))
      .where(where)
      .orderBy(asc(users.role), asc(users.fullName))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    db.select({ n: count() }).from(users).where(where),
  ]);

  return {
    data: rows.map((r) => ({
      ...publicUser(r.user),
      programmeCode: r.programmeCode,
      programmeName: r.programmeName,
    })),
    page,
    pageSize,
    total: Number(totalRow?.n ?? 0),
  };
}

export async function getUserDetail(actor: SessionUser, id: string) {
  requireAdmin(actor);
  const [row] = await db
    .select({ user: users, programmeCode: programmes.code, programmeName: programmes.name })
    .from(users)
    .leftJoin(programmes, eq(programmes.id, users.programmeId))
    .where(eq(users.id, id))
    .limit(1);
  if (!row) throw new ApiError(404, "NOT_FOUND", "User not found.");

  const [coordRows, teachingRows] = await Promise.all([
    db
      .select({
        programmeId: programmeCoordinators.programmeId,
        programmeCode: programmes.code,
        programmeName: programmes.name,
      })
      .from(programmeCoordinators)
      .innerJoin(programmes, eq(programmes.id, programmeCoordinators.programmeId))
      .where(eq(programmeCoordinators.userId, id)),
    db
      .select({
        offeringId: courseOfferings.id,
        courseCode: courses.code,
        courseTitle: courses.title,
        section: courseOfferings.section,
        termId: courseOfferings.termId,
      })
      .from(offeringLecturers)
      .innerJoin(courseOfferings, eq(courseOfferings.id, offeringLecturers.offeringId))
      .innerJoin(courses, eq(courses.id, courseOfferings.courseId))
      .where(eq(offeringLecturers.lecturerId, id)),
  ]);

  return {
    user: {
      ...publicUser(row.user),
      programmeCode: row.programmeCode,
      programmeName: row.programmeName,
      coordinatedProgrammes: coordRows,
      teachingOfferings: teachingRows,
    },
  };
}

async function assertEmailFree(email: string, exceptUserId?: string): Promise<void> {
  const conditions = [eq(users.email, email)];
  if (exceptUserId) conditions.push(ne(users.id, exceptUserId));
  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(...conditions))
    .limit(1);
  if (existing) {
    throw new ApiError(409, "EMAIL_TAKEN", "An account with this email already exists.", {
      email: ["An account with this email already exists."],
    });
  }
}

async function assertRegistrationFree(regNo: string, exceptUserId?: string): Promise<void> {
  const conditions = [eq(users.registrationNo, regNo)];
  if (exceptUserId) conditions.push(ne(users.id, exceptUserId));
  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(...conditions))
    .limit(1);
  if (existing) {
    throw new ApiError(
      409,
      "REGISTRATION_TAKEN",
      "A student with this registration number already exists.",
      { registrationNo: ["A student with this registration number already exists."] },
    );
  }
}

async function assertProgrammeExists(programmeId: string): Promise<void> {
  const [programme] = await db
    .select({ id: programmes.id })
    .from(programmes)
    .where(eq(programmes.id, programmeId))
    .limit(1);
  if (!programme) {
    throw new ApiError(422, "INVALID_PROGRAMME", "Select a valid programme.", {
      programmeId: ["Select a valid programme."],
    });
  }
}

/** Fields required for a STUDENT account; returns them or throws 422. */
function studentFields(input: {
  registrationNo?: string | null;
  programmeId?: string | null;
}): { registrationNo: string; programmeId: string } {
  const registrationNo = input.registrationNo?.trim() ?? "";
  const programmeId = input.programmeId ?? "";
  const fieldErrors: Record<string, string[]> = {};
  if (!registrationNo) fieldErrors.registrationNo = ["Registration number is required for students."];
  if (!programmeId) fieldErrors.programmeId = ["Programme is required for students."];
  if (Object.keys(fieldErrors).length > 0) {
    throw new ApiError(422, "VALIDATION_ERROR", "Complete the required student fields.", fieldErrors);
  }
  return { registrationNo, programmeId };
}

export async function createUser(
  actor: SessionUser,
  input: z.infer<typeof userCreateSchema>,
) {
  requireAdmin(actor);
  const email = input.email.trim().toLowerCase();
  await assertEmailFree(email);

  let registrationNo: string | null = null;
  let programmeId: string | null = null;

  if (input.role === "STUDENT") {
    const fields = studentFields(input);
    registrationNo = fields.registrationNo;
    programmeId = fields.programmeId;
    await assertProgrammeExists(programmeId);
    await assertRegistrationFree(registrationNo);
  }

  let temporaryPassword: string | null = null;
  let password = input.password;
  if (password) {
    const policyError = passwordPolicyError(password);
    if (policyError) {
      throw new ApiError(422, "WEAK_PASSWORD", policyError, { password: [policyError] });
    }
  } else {
    temporaryPassword = generateTemporaryPassword();
    password = temporaryPassword;
  }
  const passwordHash = await hashPassword(password);
  const now = new Date();

  try {
    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(users)
        .values({
          email,
          passwordHash,
          fullName: input.fullName.trim(),
          role: input.role,
          registrationNo,
          programmeId,
          contactNo: input.contactNo?.trim() || null,
          isActive: true,
          mustChangePassword: true,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      if (!row) throw new ApiError(500, "INTERNAL_ERROR", "Could not create the user.");
      await writeAudit({
        userId: actor.id,
        action: "USER_CREATED",
        entityType: "user",
        entityId: row.id,
        details: { email, role: row.role, fullName: row.fullName },
      });
      return row;
    });
    return {
      user: publicUser(created),
      temporaryPassword,
    };
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ApiError(409, "DUPLICATE", "An account with this email or registration number already exists.");
    }
    throw error;
  }
}

export async function updateUser(
  actor: SessionUser,
  id: string,
  input: z.infer<typeof userUpdateSchema>,
) {
  requireAdmin(actor);
  const [existing] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  if (!existing) throw new ApiError(404, "NOT_FOUND", "User not found.");

  const nextRole = input.role ?? existing.role;
  const email = input.email !== undefined ? input.email.trim().toLowerCase() : existing.email;
  const fullName = input.fullName !== undefined ? input.fullName.trim() : existing.fullName;
  const contactNo =
    input.contactNo !== undefined ? input.contactNo?.trim() || null : existing.contactNo;

  if (id === actor.id && nextRole !== existing.role) {
    throw new ApiError(422, "SELF_CHANGE", "You cannot change your own role.");
  }

  if (email !== existing.email) await assertEmailFree(email, id);

  let registrationNo = existing.registrationNo;
  let programmeId = existing.programmeId;

  if (nextRole === "STUDENT") {
    const fields = studentFields({
      registrationNo: input.registrationNo !== undefined ? input.registrationNo : existing.registrationNo,
      programmeId: input.programmeId !== undefined ? input.programmeId : existing.programmeId,
    });
    registrationNo = fields.registrationNo;
    programmeId = fields.programmeId;
    if (programmeId !== existing.programmeId || existing.role !== "STUDENT") {
      await assertProgrammeExists(programmeId);
    }
    if (registrationNo !== existing.registrationNo) {
      await assertRegistrationFree(registrationNo, id);
    }
  } else if (nextRole !== existing.role) {
    // Leaving STUDENT: profile fields not used by staff accounts are cleared.
    registrationNo = null;
    programmeId = null;
  }

  const roleChanged = nextRole !== existing.role;
  const now = new Date();

  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(users)
      .set({ email, fullName, role: nextRole, registrationNo, programmeId, contactNo, updatedAt: now })
      .where(eq(users.id, id))
      .returning();
    if (!row) throw new ApiError(404, "NOT_FOUND", "User not found.");

    if (roleChanged) {
      if (existing.role === "COORDINATOR" && nextRole !== "COORDINATOR") {
        await tx.delete(programmeCoordinators).where(eq(programmeCoordinators.userId, id));
      }
      if (
        (existing.role === "LECTURER" || existing.role === "COORDINATOR") &&
        nextRole !== "LECTURER" &&
        nextRole !== "COORDINATOR"
      ) {
        await tx.delete(offeringLecturers).where(eq(offeringLecturers.lecturerId, id));
      }
    }

    await writeAudit({
      userId: actor.id,
      action: roleChanged ? "USER_ROLE_CHANGED" : "USER_UPDATED",
      entityType: "user",
      entityId: id,
      details: roleChanged
        ? { fromRole: existing.role, toRole: nextRole, email, fullName }
        : { email, fullName },
    });
    return row;
  });

  if (roleChanged) await revokeAllSessionsForUser(id);

  return { user: publicUser(updated) };
}

export async function setUserActive(
  actor: SessionUser,
  id: string,
  active: boolean,
) {
  requireAdmin(actor);
  if (id === actor.id) {
    throw new ApiError(422, "SELF_CHANGE", "You cannot deactivate your own account.");
  }
  const [existing] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  if (!existing) throw new ApiError(404, "NOT_FOUND", "User not found.");
  if (existing.isActive === active) {
    return { user: publicUser(existing) };
  }
  const [updated] = await db
    .update(users)
    .set({ isActive: active, updatedAt: new Date() })
    .where(eq(users.id, id))
    .returning();
  if (!updated) throw new ApiError(404, "NOT_FOUND", "User not found.");

  await writeAudit({
    userId: actor.id,
    action: active ? "USER_ACTIVATED" : "USER_DEACTIVATED",
    entityType: "user",
    entityId: id,
    details: { email: existing.email, role: existing.role },
  });
  if (!active) await revokeAllSessionsForUser(id);
  return { user: publicUser(updated) };
}

export async function resetUserPassword(
  actor: SessionUser,
  id: string,
  input: z.infer<typeof resetPasswordSchema>,
) {
  requireAdmin(actor);
  const [existing] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  if (!existing) throw new ApiError(404, "NOT_FOUND", "User not found.");

  let temporaryPassword = input.newPassword;
  if (temporaryPassword) {
    const policyError = passwordPolicyError(temporaryPassword);
    if (policyError) {
      throw new ApiError(422, "WEAK_PASSWORD", policyError, { newPassword: [policyError] });
    }
  } else {
    temporaryPassword = generateTemporaryPassword();
  }
  const passwordHash = await hashPassword(temporaryPassword);
  const now = new Date();
  await db
    .update(users)
    .set({
      passwordHash,
      mustChangePassword: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
      updatedAt: now,
    })
    .where(eq(users.id, id));
  await revokeAllSessionsForUser(id);
  await writeAudit({
    userId: actor.id,
    action: "PASSWORD_RESET",
    entityType: "user",
    entityId: id,
    details: { email: existing.email },
  });
  return { user: publicUser({ ...existing, mustChangePassword: true, updatedAt: now }), temporaryPassword };
}

/** Active students for enrolment pickers (ADMIN only), optionally filtered. */
export async function listStudentOptions(actor: SessionUser, q?: string | null) {
  requireAdmin(actor);
  const conditions = [eq(users.role, "STUDENT"), eq(users.isActive, true)];
  if (q && q.trim()) {
    const pattern = `%${q.trim().replace(/[%_\\]/g, "\\$&")}%`;
    conditions.push(
      or(
        ilike(users.fullName, pattern),
        ilike(users.email, pattern),
        ilike(users.registrationNo, pattern),
      )!,
    );
  }
  const rows = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
      registrationNo: users.registrationNo,
      programmeId: programmes.id,
      programmeCode: programmes.code,
    })
    .from(users)
    .leftJoin(programmes, eq(programmes.id, users.programmeId))
    .where(and(...conditions))
    .orderBy(asc(users.registrationNo), asc(users.fullName))
    .limit(50);
  return { data: rows };
}
