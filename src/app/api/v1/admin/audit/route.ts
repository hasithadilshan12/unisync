import { listAuditLogs } from "@/server/admin/service";
import { requireUser } from "@/server/auth/guards";
import { handleApi } from "@/server/http";
import { intParam, textParam } from "@/server/route-helpers";

/** Audit log (FR-J4), newest first. ADMIN only. */
export async function GET(request: Request) {
  return handleApi(async () => {
    const user = await requireUser();
    const sp = new URL(request.url).searchParams;
    return listAuditLogs(user, {
      page: intParam(sp, "page", { min: 1 }),
      pageSize: intParam(sp, "pageSize", { min: 1, max: 100 }),
      action: textParam(sp, "action"),
      userId: textParam(sp, "userId"),
      entityType: textParam(sp, "entityType"),
      from: textParam(sp, "from"),
      to: textParam(sp, "to"),
      q: textParam(sp, "q"),
    });
  });
}
