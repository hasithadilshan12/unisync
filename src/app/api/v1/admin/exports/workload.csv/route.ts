import { requireUser } from "@/server/auth/guards";
import { exportWorkloadCsv } from "@/server/admin/service";
import { handleApi } from "@/server/http";
import { csvResponse, textParam } from "@/server/route-helpers";

/** CSV export of the aggregate workload overview (FR-K3). ADMIN only. */
export async function GET(request: Request) {
  return handleApi(async () => {
    const user = await requireUser();
    const sp = new URL(request.url).searchParams;
    const csv = await exportWorkloadCsv(user, textParam(sp, "termId"));
    return csvResponse(csv, "unisync-workload.csv");
  });
}
