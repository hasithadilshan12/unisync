import "server-only";
import bcrypt from "bcryptjs";

export const BCRYPT_COST = 10;

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_COST);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

/** Returns a user-facing error message, or null when the password is acceptable. */
export function passwordPolicyError(password: string): string | null {
  if (password.length < 8) return "Password must be at least 8 characters long.";
  if (password.length > 100) return "Password must be at most 100 characters long.";
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return "Password must include at least one letter and one number.";
  }
  return null;
}

let dummyHashPromise: Promise<string> | null = null;

/** A valid bcrypt hash used to equalise timing when an email does not exist. */
export function getDummyPasswordHash(): Promise<string> {
  dummyHashPromise ??= bcrypt.hash("unisync-timing-equaliser", BCRYPT_COST);
  return dummyHashPromise;
}
