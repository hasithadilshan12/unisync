import { publishActivity } from "@/server/activities/service";
import { publishSchema } from "@/lib/activity-schemas";
import { requireUser } from "@/server/auth/guards";
import { assertSameOrigin, handleApi } from "@/server/http";
import { parseOptionalJson } from "@/server/route-helpers";

export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const user = await requireUser();
    const { id } = await ctx.params;
    const input = await parseOptionalJson(request, publishSchema, {});
    return publishActivity(user, id, input);
  });
}
