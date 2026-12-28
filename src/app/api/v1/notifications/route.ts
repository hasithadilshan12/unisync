import { and, count, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { notifications } from "@/db/schema";
import { requireUser } from "@/server/auth/guards";
import { handleApi } from "@/server/http";

const PAGE_SIZE = 20;

export async function GET(request: Request) {
  return handleApi(async () => {
    const user = await requireUser();
    const url = new URL(request.url);
    const pageParam = Number(url.searchParams.get("page") ?? "1");
    const page = Number.isFinite(pageParam) && pageParam >= 1 ? Math.floor(pageParam) : 1;

    const where = eq(notifications.userId, user.id);

    const [rows, [totalRow], [unreadRow]] = await Promise.all([
      db
        .select()
        .from(notifications)
        .where(where)
        .orderBy(desc(notifications.createdAt), desc(notifications.id))
        .limit(PAGE_SIZE)
        .offset((page - 1) * PAGE_SIZE),
      db.select({ n: count() }).from(notifications).where(where),
      db
        .select({ n: count() })
        .from(notifications)
        .where(and(where, eq(notifications.isRead, false))),
    ]);

    return {
      data: rows,
      page,
      pageSize: PAGE_SIZE,
      total: Number(totalRow?.n ?? 0),
      unread: Number(unreadRow?.n ?? 0),
    };
  });
}
