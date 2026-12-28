import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { sessions, users } from "@/db/schema";
import { writeAudit } from "@/server/audit";
import { requireUser } from "@/server/auth/guards";
import { hashPassword, passwordPolicyError, verifyPassword } from "@/server/auth/password";
import { createSession } from "@/server/auth/session";
import {
  ApiError,
  assertSameOrigin,
  clientIp,
  handleApi,
  parseJson,
} from "@/server/http";
import { changePasswordSchema } from "@/lib/validation";

export async function POST(request: Request) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const user = await requireUser({ allowMustChangePassword: true });
    const { currentPassword, newPassword } = await parseJson(request, changePasswordSchema);

    const policyError = passwordPolicyError(newPassword);
    if (policyError) {
      throw new ApiError(400, "VALIDATION_ERROR", policyError, {
        newPassword: [policyError],
      });
    }
    if (currentPassword === newPassword) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "New password must be different from the current password.",
        { newPassword: ["New password must be different from the current password."] },
      );
    }

    const [dbUser] = await db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, user.id))
      .limit(1);
    if (!dbUser || !(await verifyPassword(currentPassword, dbUser.passwordHash))) {
      throw new ApiError(400, "INVALID_PASSWORD", "Current password is incorrect.", {
        currentPassword: ["Current password is incorrect."],
      });
    }

    const passwordHash = await hashPassword(newPassword);
    const now = new Date();

    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ passwordHash, mustChangePassword: false, updatedAt: now })
        .where(eq(users.id, user.id));
      await tx
        .update(sessions)
        .set({ revokedAt: now })
        .where(and(eq(sessions.userId, user.id), isNull(sessions.revokedAt)));
    });

    // All old sessions are revoked; issue a fresh session for this browser.
    await createSession(user.id, {
      ipAddress: clientIp(request),
      userAgent: request.headers.get("user-agent"),
    });
    await writeAudit({
      userId: user.id,
      action: "PASSWORD_CHANGED",
      entityType: "user",
      entityId: user.id,
    });

    return { ok: true };
  });
}
