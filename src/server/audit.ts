import "server-only";
import { db } from "@/db";
import { auditLogs } from "@/db/schema";

/** Appends an admin/security-relevant event to the audit log. */
export async function writeAudit(entry: {
  userId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: Record<string, unknown>;
}): Promise<void> {
  await db.insert(auditLogs).values({
    userId: entry.userId ?? null,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    details: entry.details ?? null,
  });
}
