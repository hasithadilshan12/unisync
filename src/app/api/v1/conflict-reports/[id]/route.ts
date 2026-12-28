import { requireUser } from "@/server/auth/guards";
import { handleApi } from "@/server/http";
import { getConflictReport } from "@/server/reports/service";

export async function GET(
  _request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  return handleApi(async () => {
    const user = await requireUser();
    const { id } = await ctx.params;
    return getConflictReport(user, id);
  });
}
