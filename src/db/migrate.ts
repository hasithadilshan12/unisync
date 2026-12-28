/**
 * Applies pending SQL migrations from ./drizzle using drizzle-orm's migrator.
 * Run with: npm run db:migrate
 */
import "dotenv/config";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { db, pgClient } from "./index";

async function main() {
  await migrate(db, { migrationsFolder: "./drizzle" });
  console.log("Migrations applied successfully.");
}

main()
  .then(async () => {
    await pgClient.end();
    process.exit(0);
  })
  .catch(async (error) => {
    console.error("Migration failed:", error);
    await pgClient.end().catch(() => undefined);
    process.exit(1);
  });
