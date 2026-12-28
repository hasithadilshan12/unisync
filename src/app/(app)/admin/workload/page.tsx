import type { Metadata } from "next";
import { StaffWorkload } from "@/app/(app)/workload/staff-workload";

export const metadata: Metadata = { title: "Workload overview" };

export default function AdminWorkloadPage() {
  return <StaffWorkload role="ADMIN" />;
}
