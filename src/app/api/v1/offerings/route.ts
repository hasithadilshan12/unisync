import { createOffering, listOfferings } from "@/server/academic/structure";
import { offeringCreateSchema } from "@/lib/admin-schemas";
import { requireRole, requireUser } from "@/server/auth/guards";
import { assertSameOrigin, handleApi, parseJson } from "@/server/http";
import { intParam, textParam } from "@/server/route-helpers";

export async function GET(request: Request) {
  return handleApi(async () => {
    const user = await requireUser();
    requireRole(user, "ADMIN", "LECTURER", "COORDINATOR");
    const sp = new URL(request.url).searchParams;
    return listOfferings(user, {
      termId: textParam(sp, "termId"),
      programmeId: textParam(sp, "programmeId"),
      courseId: textParam(sp, "courseId"),
      q: textParam(sp, "q"),
      page: intParam(sp, "page", { min: 1 }),
      pageSize: intParam(sp, "pageSize", { min: 1, max: 100 }),
    });
  });
}

export async function POST(request: Request) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const user = await requireUser();
    const input = await parseJson(request, offeringCreateSchema);
    return createOffering(user, input);
  });
}
