import { requireUser } from "@/server/auth/guards";
import { exportOverridesCsv } from "@/server/admin/service";
import { handleApi } from "@/server/http";
import { csvResponse, textParam } from "@/server/route-helpers";

/** CSV export of the override log (FR-K3). ADMIN only. */
export async function GET(request: Request) {
  return handleApi(async () => {
    const user = await requireUser();
    const sp = new URL(request.url).searchParams;
    const csv = await exportOverridesCsv(user, textParam(sp, "termId"));
    return csvResponse(csv, "unisync-overrides.csv");
  });
}
