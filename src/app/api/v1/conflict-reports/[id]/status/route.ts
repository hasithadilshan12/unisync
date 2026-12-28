import { updateReportStatusSchema } from "@/lib/activity-schemas";
import { requireUser } from "@/server/auth/guards";
import { assertSameOrigin, handleApi, parseJson } from "@/server/http";
import { updateConflictReportStatus } from "@/server/reports/service";

export async function PATCH(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const user = await requireUser();
    const { id } = await ctx.params;
    const input = await parseJson(request, updateReportStatusSchema);
    return updateConflictReportStatus(user, id, input);
  });
}
