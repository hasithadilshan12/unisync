import { updateTerm } from "@/server/academic/structure";
import { termUpdateSchema } from "@/lib/admin-schemas";
import { requireUser } from "@/server/auth/guards";
import { assertSameOrigin, handleApi, parseJson } from "@/server/http";

export async function PATCH(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const user = await requireUser();
    const { id } = await ctx.params;
    const input = await parseJson(request, termUpdateSchema);
    return updateTerm(user, id, input);
  });
}
