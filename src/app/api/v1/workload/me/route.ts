import { requireUser } from "@/server/auth/guards";
import { handleApi } from "@/server/http";
import { textParam } from "@/server/route-helpers";
import { getMyWorkload } from "@/server/workload/service";

export async function GET(request: Request) {
  return handleApi(async () => {
    const user = await requireUser();
    const sp = new URL(request.url).searchParams;
    return getMyWorkload(user, textParam(sp, "termId"));
  });
}
