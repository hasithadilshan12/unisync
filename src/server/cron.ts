import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { ApiError } from "@/server/http";

function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/**
 * Authenticates a cron/job request. Accepts either
 *   Authorization: Bearer <CRON_SECRET>
 * (Vercel Cron sends this automatically) or `x-cron-secret: <CRON_SECRET>`.
 * Fails closed when CRON_SECRET is not configured.
 */
export function assertCronSecret(request: Request): void {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    throw new ApiError(
      503,
      "CRON_NOT_CONFIGURED",
      "CRON_SECRET is not set on the server, so the reminder job cannot run.",
    );
  }
  const authorization = request.headers.get("authorization")?.trim() ?? "";
  const bearer = /^bearer\s+/i.test(authorization)
    ? authorization.replace(/^bearer\s+/i, "").trim()
    : "";
  const headerSecret = request.headers.get("x-cron-secret")?.trim() ?? "";
  const provided = bearer || headerSecret;
  if (!provided || !safeEqual(provided, secret)) {
    throw new ApiError(401, "UNAUTHORIZED", "Invalid or missing cron secret.");
  }
}
