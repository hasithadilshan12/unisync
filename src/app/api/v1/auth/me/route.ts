import { requireUser } from "@/server/auth/guards";
import { handleApi } from "@/server/http";

export async function GET() {
  return handleApi(async () => {
    const user = await requireUser({ allowMustChangePassword: true });
    return { user };
  });
}
