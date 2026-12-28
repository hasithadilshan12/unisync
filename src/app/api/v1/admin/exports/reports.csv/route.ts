import { requireUser } from "@/server/auth/guards";
import { exportReportsCsv } from "@/server/admin/service";
import { handleApi } from "@/server/http";
import { csvResponse } from "@/server/route-helpers";

/** CSV export of conflict reports (FR-K3). ADMIN only. */
export async function GET() {
  return handleApi(async () => {
    const user = await requireUser();
    const csv = await exportReportsCsv(user);
    return csvResponse(csv, "unisync-reports.csv");
  });
}
