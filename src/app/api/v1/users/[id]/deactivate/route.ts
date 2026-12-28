import { setUserActive } from "@/server/users/service";
import { requireUser } from "@/server/auth/guards";
import { assertSameOrigin, handleApi } from "@/server/http";

export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const user = await requireUser();
    const { id } = await ctx.params;
    return setUserActive(user, id, false);
  });
}
