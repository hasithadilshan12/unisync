import { createUser, listUsers } from "@/server/users/service";
import { userCreateSchema } from "@/lib/admin-schemas";
import { requireUser } from "@/server/auth/guards";
import { assertSameOrigin, handleApi, parseJson } from "@/server/http";
import { intParam, textParam } from "@/server/route-helpers";

export async function GET(request: Request) {
  return handleApi(async () => {
    const user = await requireUser();
    const sp = new URL(request.url).searchParams;
    return listUsers(user, {
      role: textParam(sp, "role"),
      q: textParam(sp, "q"),
      programmeId: textParam(sp, "programmeId"),
      isActive: textParam(sp, "isActive"),
      page: intParam(sp, "page", { min: 1 }),
      pageSize: intParam(sp, "pageSize", { min: 1, max: 100 }),
    });
  });
}

export async function POST(request: Request) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const user = await requireUser();
    const input = await parseJson(request, userCreateSchema);
    return createUser(user, input);
  });
}
