import {
  addEnrolments,
  listOfferingEnrolments,
  removeEnrolment,
} from "@/server/academic/structure";
import { enrolmentsSchema } from "@/lib/admin-schemas";
import { requireUser } from "@/server/auth/guards";
import { assertSameOrigin, handleApi, parseJson } from "@/server/http";
import { idFromQueryOrBody, intParam, textParam } from "@/server/route-helpers";

export async function GET(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  return handleApi(async () => {
    const user = await requireUser();
    const { id } = await ctx.params;
    const sp = new URL(request.url).searchParams;
    return listOfferingEnrolments(user, id, {
      q: textParam(sp, "q"),
      page: intParam(sp, "page", { min: 1 }),
      pageSize: intParam(sp, "pageSize", { min: 1, max: 100 }),
    });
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
    const input = await parseJson(request, enrolmentsSchema);
    return addEnrolments(user, id, input);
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
    const studentId = await idFromQueryOrBody(request, sp, "studentId");
    return removeEnrolment(user, id, studentId);
  });
}
