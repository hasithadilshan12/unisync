import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { notifications } from "@/db/schema";
import { requireUser } from "@/server/auth/guards";
import { ApiError, assertSameOrigin, handleApi } from "@/server/http";
import { isUuid } from "@/lib/validation";

export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const user = await requireUser();
    const { id } = await ctx.params;
    if (!isUuid(id)) throw new ApiError(404, "NOT_FOUND", "Notification not found.");

    const updated = await db
      .update(notifications)
      .set({ isRead: true, readAt: new Date() })
      .where(and(eq(notifications.id, id), eq(notifications.userId, user.id)))
      .returning({ id: notifications.id });

    if (updated.length === 0) {
      throw new ApiError(404, "NOT_FOUND", "Notification not found.");
    }
    return { ok: true };
  });
}
