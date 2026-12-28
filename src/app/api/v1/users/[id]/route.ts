import { getUserDetail, updateUser } from "@/server/users/service";
import { userUpdateSchema } from "@/lib/admin-schemas";
import { requireUser } from "@/server/auth/guards";
import { assertSameOrigin, handleApi, parseJson } from "@/server/http";

export async function GET(
  _request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  return handleApi(async () => {
    const user = await requireUser();
    const { id } = await ctx.params;
    return getUserDetail(user, id);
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
    const input = await parseJson(request, userUpdateSchema);
    return updateUser(user, id, input);
  });
}
