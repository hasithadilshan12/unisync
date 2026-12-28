import { assertCronSecret } from "@/server/cron";
import { handleApi } from "@/server/http";
import { runReminderJob } from "@/server/notifications/service";

async function run(request: Request) {
  return handleApi(async () => {
    assertCronSecret(request);
    return runReminderJob(new Date());
  });
}

/** GET is accepted so Vercel Cron (which issues GET with the Bearer header) works. */
export async function GET(request: Request) {
  return run(request);
}

export async function POST(request: Request) {
  return run(request);
}
