import {
  addOfferingLecturer,
  listOfferingLecturers,
  removeOfferingLecturer,
} from "@/server/academic/structure";
import { assignLecturerSchema } from "@/lib/admin-schemas";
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
    return listOfferingLecturers(user, id);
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
    const { lecturerId } = await parseJson(request, assignLecturerSchema);
    return addOfferingLecturer(user, id, lecturerId);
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
    const lecturerId = await idFromQueryOrBody(request, sp, "lecturerId");
    return removeOfferingLecturer(user, id, lecturerId);
  });
}
