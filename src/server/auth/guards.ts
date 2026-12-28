import "server-only";
import { ApiError } from "@/server/http";
import { getSessionUser, type SessionUser } from "./session";

/**
 * Returns the signed-in user for API routes, or throws 401.
 * When mustChangePassword is set, all APIs except change-password are blocked.
 */
export async function requireUser(
  options: { allowMustChangePassword?: boolean } = {},
): Promise<SessionUser> {
  const session = await getSessionUser();
  if (!session) {
    throw new ApiError(401, "UNAUTHENTICATED", "Please sign in to continue.");
  }
  if (session.user.mustChangePassword && !options.allowMustChangePassword) {
    throw new ApiError(
      403,
      "PASSWORD_CHANGE_REQUIRED",
      "You must change your temporary password before continuing.",
    );
  }
  return session.user;
}

export function requireRole(user: SessionUser, ...roles: SessionUser["role"][]): void {
  if (!roles.includes(user.role)) {
    throw new ApiError(403, "FORBIDDEN", "You do not have permission to perform this action.");
  }
}

export function isAdmin(user: { role: string }): boolean {
  return user.role === "ADMIN";
}

export function isCoordinator(user: { role: string }): boolean {
  return user.role === "COORDINATOR";
}

/** LECTURER or COORDINATOR (staff who teach offerings). */
export function isTeachingStaff(user: { role: string }): boolean {
  return user.role === "LECTURER" || user.role === "COORDINATOR";
}

/** Any non-student role. */
export function isStaff(user: { role: string }): boolean {
  return user.role !== "STUDENT";
}
