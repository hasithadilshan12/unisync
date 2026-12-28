import { requireRole, requireUser } from "@/server/auth/guards";
import { handleApi } from "@/server/http";
import { textParam } from "@/server/route-helpers";
import { getWorkloadOverview } from "@/server/workload/service";

export async function GET(request: Request) {
  return handleApi(async () => {
    const user = await requireUser();
    requireRole(user, "ADMIN", "LECTURER", "COORDINATOR");
    const sp = new URL(request.url).searchParams;
    return getWorkloadOverview(user, {
      termId: textParam(sp, "termId"),
      programmeId: textParam(sp, "programmeId"),
      offeringId: textParam(sp, "offeringId"),
    });
  });
}
