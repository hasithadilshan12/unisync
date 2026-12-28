import type { Metadata } from "next";
import { ReportsView } from "@/app/(app)/reports/reports-view";

export const metadata: Metadata = { title: "Conflict reports" };

export default function AdminReportsPage() {
  return <ReportsView role="ADMIN" basePath="/admin/reports" />;
}
