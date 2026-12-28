import { listOverrides } from "@/server/admin/service";
import { requireUser } from "@/server/auth/guards";
import { handleApi } from "@/server/http";
import { intParam, textParam } from "@/server/route-helpers";

/** Override log (FR-E9): ADMIN sees all, COORDINATOR sees coordinated programmes. */
export async function GET(request: Request) {
  return handleApi(async () => {
    const user = await requireUser();
    const sp = new URL(request.url).searchParams;
    return listOverrides(user, {
      termId: textParam(sp, "termId"),
      kind: textParam(sp, "kind"),
      programmeId: textParam(sp, "programmeId"),
      page: intParam(sp, "page", { min: 1 }),
      pageSize: intParam(sp, "pageSize", { min: 1, max: 100 }),
    });
  });
}
