import { requireUser } from "@/server/auth/guards";
import { getDashboard } from "@/server/dashboard/service";
import { handleApi } from "@/server/http";
import { textParam } from "@/server/route-helpers";

/** Role-adaptive dashboard (FR-K1, FR-D8). Available to every signed-in user. */
export async function GET(request: Request) {
  return handleApi(async () => {
    const user = await requireUser();
    const sp = new URL(request.url).searchParams;
    return getDashboard(user, textParam(sp, "termId"));
  });
}
