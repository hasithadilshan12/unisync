import { getStructureOptions } from "@/server/academic/structure";
import { requireRole, requireUser } from "@/server/auth/guards";
import { handleApi } from "@/server/http";

export async function GET() {
  return handleApi(async () => {
    const user = await requireUser();
    requireRole(user, "ADMIN", "LECTURER", "COORDINATOR");
    return getStructureOptions();
  });
}
