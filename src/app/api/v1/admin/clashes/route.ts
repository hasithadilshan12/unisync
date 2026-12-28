import { getAdminClashes } from "@/server/admin/service";
import { requireUser } from "@/server/auth/guards";
import { handleApi } from "@/server/http";
import { textParam } from "@/server/route-helpers";

/** Current published-session clash pairs for the term (FR-E10). */
export async function GET(request: Request) {
  return handleApi(async () => {
    const user = await requireUser();
    const sp = new URL(request.url).searchParams;
    return getAdminClashes(user, textParam(sp, "termId"));
  });
}
