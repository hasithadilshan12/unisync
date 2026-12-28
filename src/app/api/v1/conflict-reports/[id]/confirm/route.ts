import { requireUser } from "@/server/auth/guards";
import { assertSameOrigin, handleApi } from "@/server/http";
import { confirmConflictReport } from "@/server/reports/service";

export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const user = await requireUser();
    const { id } = await ctx.params;
    return confirmConflictReport(user, id);
  });
}
