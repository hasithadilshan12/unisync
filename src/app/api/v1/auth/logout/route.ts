import { writeAudit } from "@/server/audit";
import { destroyCurrentSession, getSessionUser } from "@/server/auth/session";
import { assertSameOrigin, handleApi } from "@/server/http";

export async function POST(request: Request) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const session = await getSessionUser();
    await destroyCurrentSession();
    if (session) {
      await writeAudit({
        userId: session.user.id,
        action: "LOGOUT",
        entityType: "auth",
      });
    }
    return { ok: true };
  });
}
