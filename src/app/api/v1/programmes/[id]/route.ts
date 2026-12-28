import { deactivateProgramme, updateProgramme } from "@/server/academic/structure";
import { programmeUpdateSchema } from "@/lib/admin-schemas";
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
    const input = await parseJson(request, programmeUpdateSchema);
    return updateProgramme(user, id, input);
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
    return deactivateProgramme(user, id);
  });
}
