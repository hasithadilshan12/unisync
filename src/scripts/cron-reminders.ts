/**
 * Local/manual reminder job runner:
 *   npm run cron:reminders
 * Uses DATABASE_URL from .env. Same idempotent job the cron endpoint runs.
 */
import "dotenv/config";
import { pgClient } from "../db";
import { runReminderJob } from "../server/notifications/service";

async function main() {
  const result = await runReminderJob(new Date());
  console.log(
    `Reminder job finished at ${result.runAt}: ${result.newlyScheduled} reminder(s) scheduled, ${result.sent} sent.`,
  );
}

main()
  .then(async () => {
    await pgClient.end();
    process.exit(0);
  })
  .catch(async (error) => {
    console.error("Reminder job failed:", error);
    await pgClient.end().catch(() => undefined);
    process.exit(1);
  });
