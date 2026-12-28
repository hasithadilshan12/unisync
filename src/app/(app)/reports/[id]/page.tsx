import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth/session";
import { ReportDetailView } from "./report-detail-view";

export const metadata: Metadata = { title: "Conflict report" };

export default async function ReportDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getSessionUser();
  if (!session) redirect("/login");
  const { id } = await params;
  return <ReportDetailView reportId={id} role={session.user.role} />;
}
