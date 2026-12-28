import { createSeries } from "@/server/activities/service";
import { createSeriesSchema } from "@/lib/activity-schemas";
import { requireUser } from "@/server/auth/guards";
import { assertSameOrigin, handleApi, parseJson } from "@/server/http";

export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const user = await requireUser();
    const { id } = await ctx.params;
    const input = await parseJson(request, createSeriesSchema);
    return createSeries(user, id, input);
  });
}
