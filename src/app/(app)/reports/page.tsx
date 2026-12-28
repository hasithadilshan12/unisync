import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth/session";
import { ReportsView } from "./reports-view";

export const metadata: Metadata = { title: "Conflict reports" };

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ activity?: string | string[] }>;
}) {
  const session = await getSessionUser();
  if (!session) redirect("/login");
  const sp = await searchParams;
  const activityId = typeof sp.activity === "string" ? sp.activity : undefined;
  return (
    <ReportsView
      role={session.user.role}
      basePath="/reports"
      initialActivityId={activityId}
    />
  );
}
