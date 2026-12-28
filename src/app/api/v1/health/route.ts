import { sql } from "drizzle-orm";
import { db } from "@/db";

/**
 * Liveness + database readiness probe. Returns 503 when the database cannot be
 * reached so uptime monitors and deploy checks see a failing status.
 */
export async function GET() {
  const time = new Date().toISOString();
  const headers = { "Cache-Control": "no-store" };

  try {
    await db.execute(sql`select 1`);
    return Response.json({ status: "ok", service: "unisync", db: "up", time }, { headers });
  } catch (error) {
    console.error("[health] database check failed:", error);
    return Response.json(
      { status: "degraded", service: "unisync", db: "down", time },
      { status: 503, headers },
    );
  }
}
