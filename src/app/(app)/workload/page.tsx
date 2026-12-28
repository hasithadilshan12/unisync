import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth/session";
import { StudentWorkload } from "./student-workload";
import { StaffWorkload } from "./staff-workload";

export const metadata: Metadata = { title: "Workload" };

export default async function WorkloadPage() {
  const session = await getSessionUser();
  if (!session) redirect("/login");
  const role = session.user.role;
  return role === "STUDENT" ? <StudentWorkload /> : <StaffWorkload role={role} />;
}
