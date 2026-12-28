import {
  deleteDraftActivity,
  getActivityDetail,
  updateActivity,
} from "@/server/activities/service";
import { updateActivitySchema } from "@/lib/activity-schemas";
import { requireUser } from "@/server/auth/guards";
import { assertSameOrigin, handleApi, parseJson } from "@/server/http";

export async function GET(
  _request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  return handleApi(async () => {
    const user = await requireUser();
    const { id } = await ctx.params;
    return getActivityDetail(user, id);
  });
}

export async function PATCH(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const user = await requireUser();
    const { id } = await ctx.params;
    const input = await parseJson(request, updateActivitySchema);
    return updateActivity(user, id, input);
  });
}

export async function DELETE(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const user = await requireUser();
    const { id } = await ctx.params;
    return deleteDraftActivity(user, id);
  });
}
