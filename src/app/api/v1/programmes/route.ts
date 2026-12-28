import { requireRole, requireUser } from "@/server/auth/guards";
import {
  createProgramme,
  listProgrammes,
} from "@/server/academic/structure";
import { programmeCreateSchema } from "@/lib/admin-schemas";
import { assertSameOrigin, handleApi, parseJson } from "@/server/http";

export async function GET() {
  return handleApi(async () => {
    const user = await requireUser();
    requireRole(user, "ADMIN", "LECTURER", "COORDINATOR");
    return listProgrammes();
  });
}

export async function POST(request: Request) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const user = await requireUser();
    const input = await parseJson(request, programmeCreateSchema);
    return createProgramme(user, input);
  });
}
