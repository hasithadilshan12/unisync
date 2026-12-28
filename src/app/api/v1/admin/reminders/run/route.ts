import { requireUser } from "@/server/auth/guards";
import { requireRole } from "@/server/auth/guards";
import { assertSameOrigin, handleApi } from "@/server/http";
import { runReminderJob } from "@/server/notifications/service";

/** Manual reminder job trigger for admins (FR-I3 helper; same job as cron). */
export async function POST(request: Request) {
  return handleApi(async () => {
    assertSameOrigin(request);
    const user = await requireUser();
    requireRole(user, "ADMIN");
    return runReminderJob(new Date());
  });
}
