import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db } from "@/db";
import { sessions, users } from "@/db/schema";
import type { UserRole } from "@/db/schema";
import { SESSION_COOKIE_NAME, SESSION_TTL_DAYS } from "@/lib/constants";

const SESSION_TTL_MS = SESSION_TTL_DAYS * 24 * 60 * 60 * 1000;

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export type SessionUser = {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  registrationNo: string | null;
  programmeId: string | null;
  contactNo: string | null;
  mustChangePassword: boolean;
};

export type CurrentSession = {
  sessionId: string;
  user: SessionUser;
};

/** Creates a DB-backed session and sets the HttpOnly session cookie. */
export async function createSession(
  userId: string,
  meta: { ipAddress?: string | null; userAgent?: string | null } = {},
): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await db.insert(sessions).values({
    userId,
    tokenHash: hashSessionToken(token),
    expiresAt,
    ipAddress: meta.ipAddress ?? null,
    userAgent: meta.userAgent?.slice(0, 300) ?? null,
  });

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

/**
 * Resolves the signed-in user from the session cookie.
 * Returns null for missing, revoked, expired or deactivated-account sessions.
 */
export async function getSessionUser(): Promise<CurrentSession | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  const rows = await db
    .select({
      sessionId: sessions.id,
      id: users.id,
      email: users.email,
      fullName: users.fullName,
      role: users.role,
      registrationNo: users.registrationNo,
      programmeId: users.programmeId,
      contactNo: users.contactNo,
      mustChangePassword: users.mustChangePassword,
      isActive: users.isActive,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(
      and(
        eq(sessions.tokenHash, hashSessionToken(token)),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, new Date()),
      ),
    )
    .limit(1);

  const row = rows[0];
  if (!row || !row.isActive) return null;

  const user = {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    role: row.role,
    registrationNo: row.registrationNo,
    programmeId: row.programmeId,
    contactNo: row.contactNo,
    mustChangePassword: row.mustChangePassword,
  };
  return { sessionId: row.sessionId, user };
}

/** Revokes the current session (if any) and clears the cookie. */
export async function destroyCurrentSession(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (token) {
    await db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(
        and(eq(sessions.tokenHash, hashSessionToken(token)), isNull(sessions.revokedAt)),
      );
  }
  cookieStore.delete(SESSION_COOKIE_NAME);
}

export async function revokeAllSessionsForUser(userId: string): Promise<void> {
  await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
}
