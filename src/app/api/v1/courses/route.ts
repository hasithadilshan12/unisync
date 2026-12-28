import { createCourse, listCourses } from "@/server/academic/structure";
import { courseCreateSchema } from "@/lib/admin-schemas";
import { requireRole, requireUser } from "@/server/auth/guards";
import { assertSameOrigin, handleApi, parseJson } from "@/server/http";
import { textParam } from "@/server/route-helpers";

export async function GET(request: Request) {
  return handleApi(async () => {
    const user = await requireUser();
    requireRole(user, "ADMIN", "LECTURER", "COORDINATOR");
    const sp = new URL(request.url).searchParams;
    return listCourses({ programmeId: textParam(sp, "programmeId"), q: textParam(sp, "q") });
  });
}

export async function POST(request: Request) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const user = await requireUser();
    const input = await parseJson(request, courseCreateSchema);
    return createCourse(user, input);
  });
}
