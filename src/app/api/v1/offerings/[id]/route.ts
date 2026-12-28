import { getOfferingDetail, updateOffering } from "@/server/academic/structure";
import { offeringUpdateSchema } from "@/lib/admin-schemas";
import { requireRole, requireUser } from "@/server/auth/guards";
import { assertSameOrigin, handleApi, parseJson } from "@/server/http";

export async function GET(
  _request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  return handleApi(async () => {
    const user = await requireUser();
    requireRole(user, "ADMIN", "LECTURER", "COORDINATOR");
    const { id } = await ctx.params;
    return getOfferingDetail(user, id);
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
    const input = await parseJson(request, offeringUpdateSchema);
    return updateOffering(user, id, input);
  });
}
