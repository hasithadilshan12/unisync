import {
  assignCoordinator,
  listProgrammeCoordinators,
  removeCoordinator,
} from "@/server/academic/structure";
import { assignCoordinatorSchema } from "@/lib/admin-schemas";
import { requireUser } from "@/server/auth/guards";
import { assertSameOrigin, handleApi, parseJson } from "@/server/http";
import { idFromQueryOrBody } from "@/server/route-helpers";

export async function GET(
  _request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  return handleApi(async () => {
    const user = await requireUser();
    const { id } = await ctx.params;
    return listProgrammeCoordinators(user, id);
  });
}

export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const user = await requireUser();
    const { id } = await ctx.params;
    const { userId } = await parseJson(request, assignCoordinatorSchema);
    return assignCoordinator(user, id, userId);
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
    const sp = new URL(request.url).searchParams;
    const userId = await idFromQueryOrBody(request, sp, "userId");
    return removeCoordinator(user, id, userId);
  });
}
