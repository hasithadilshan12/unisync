import { requireUser } from "@/server/auth/guards";
import { handleApi } from "@/server/http";
import { textParam } from "@/server/route-helpers";
import { getWorkloadOverview } from "@/server/workload/service";

/** Aggregate workload overview (FR-F6): role-scoped, never returns student names. */
export async function GET(request: Request) {
  return handleApi(async () => {
    const user = await requireUser();
    const sp = new URL(request.url).searchParams;
    return getWorkloadOverview(user, {
      termId: textParam(sp, "termId"),
      programmeId: textParam(sp, "programmeId"),
      offeringId: textParam(sp, "offeringId"),
    });
  });
}
