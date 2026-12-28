import { and, count, eq } from "drizzle-orm";
import { db } from "@/db";
import { notifications } from "@/db/schema";
import { requireUser } from "@/server/auth/guards";
import { handleApi } from "@/server/http";

export async function GET() {
  return handleApi(async () => {
    const user = await requireUser();
    const [row] = await db
      .select({ n: count() })
      .from(notifications)
      .where(and(eq(notifications.userId, user.id), eq(notifications.isRead, false)));
    return { unread: Number(row?.n ?? 0) };
  });
}
