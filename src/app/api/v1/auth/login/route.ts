import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { writeAudit } from "@/server/audit";
import { getDummyPasswordHash, verifyPassword } from "@/server/auth/password";
import { createSession } from "@/server/auth/session";
import {
  ApiError,
  assertSameOrigin,
  clientIp,
  handleApi,
  parseJson,
} from "@/server/http";
import { loginSchema } from "@/lib/validation";

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

export async function POST(request: Request) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const { email, password } = await parseJson(request, loginSchema);
    const now = new Date();

    const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);

    if (!user || !user.isActive) {
      // Equalise timing so unknown emails are not distinguishable from wrong passwords.
      await verifyPassword(password, await getDummyPasswordHash()).catch(() => false);
      await writeAudit({
        action: "LOGIN_FAILED",
        entityType: "auth",
        details: { email, reason: !user ? "unknown_email" : "inactive_account" },
      });
      throw new ApiError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
    }

    if (user.lockedUntil && user.lockedUntil > now) {
      await writeAudit({
        userId: user.id,
        action: "LOGIN_BLOCKED",
        entityType: "auth",
        details: { email },
      });
      throw new ApiError(
        429,
        "TOO_MANY_ATTEMPTS",
        "Too many failed attempts. Please try again in a few minutes.",
      );
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      // If a previous lock has expired, start counting from zero again.
      const baseAttempts =
        user.lockedUntil && user.lockedUntil <= now ? 0 : user.failedLoginAttempts;
      const attempts = baseAttempts + 1;
      const lockedUntil =
        attempts >= MAX_FAILED_ATTEMPTS
          ? new Date(now.getTime() + LOCK_MINUTES * 60_000)
          : null;

      await db
        .update(users)
        .set({ failedLoginAttempts: attempts, lockedUntil, updatedAt: now })
        .where(eq(users.id, user.id));
      await writeAudit({
        userId: user.id,
        action: "LOGIN_FAILED",
        entityType: "auth",
        details: { email, attempts },
      });
      throw new ApiError(401, "INVALID_CREDENTIALS", "Invalid email or password.");
    }

    await db
      .update(users)
      .set({ failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: now, updatedAt: now })
      .where(eq(users.id, user.id));

    await createSession(user.id, {
      ipAddress: clientIp(request),
      userAgent: request.headers.get("user-agent"),
    });
    await writeAudit({
      userId: user.id,
      action: "LOGIN_SUCCESS",
      entityType: "auth",
      details: { email },
    });

    return {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        registrationNo: user.registrationNo,
        programmeId: user.programmeId,
        contactNo: user.contactNo,
        mustChangePassword: user.mustChangePassword,
      },
    };
  });
}
