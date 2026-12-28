import { createReportSchema } from "@/lib/activity-schemas";
import { requireUser } from "@/server/auth/guards";
import { assertSameOrigin, handleApi, parseJson } from "@/server/http";
import { listConflictReports, submitConflictReport } from "@/server/reports/service";
import { intParam, textParam } from "@/server/route-helpers";

export async function GET(request: Request) {
  return handleApi(async () => {
    const user = await requireUser();
    const sp = new URL(request.url).searchParams;
    return listConflictReports(user, {
      status: textParam(sp, "status"),
      termId: textParam(sp, "termId"),
      q: textParam(sp, "q"),
      page: intParam(sp, "page", { min: 1 }),
      pageSize: intParam(sp, "pageSize", { min: 1, max: 100 }),
    });
  });
}

export async function POST(request: Request) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const user = await requireUser();
    const input = await parseJson(request, createReportSchema);
    return submitConflictReport(user, input);
  });
}
