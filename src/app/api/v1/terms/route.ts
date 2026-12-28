import { createTerm, listTerms } from "@/server/academic/structure";
import { termCreateSchema } from "@/lib/admin-schemas";
import { requireRole, requireUser } from "@/server/auth/guards";
import { assertSameOrigin, handleApi, parseJson } from "@/server/http";

export async function GET() {
  return handleApi(async () => {
    const user = await requireUser();
    requireRole(user, "ADMIN", "LECTURER", "COORDINATOR");
    return listTerms();
  });
}

export async function POST(request: Request) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const user = await requireUser();
    const input = await parseJson(request, termCreateSchema);
    return createTerm(user, input);
  });
}
