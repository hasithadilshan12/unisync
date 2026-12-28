import { assertCronSecret } from "@/server/cron";
import { handleApi } from "@/server/http";
import { runReminderJob } from "@/server/notifications/service";

async function run(request: Request) {
  return handleApi(async () => {
    assertCronSecret(request);
    return runReminderJob(new Date());
  });
}

/** Alias of /api/v1/cron/reminders, matching the `vercel.json` cron path. */
export async function GET(request: Request) {
  return run(request);
}

export async function POST(request: Request) {
  return run(request);
}
