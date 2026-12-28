import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth/session";
import { OverridesView } from "./overrides-view";

export const metadata: Metadata = { title: "Override log" };

export default async function OverridesPage() {
  const session = await getSessionUser();
  if (!session) redirect("/login");
  if (session.user.role === "ADMIN") redirect("/admin/overrides");
  if (session.user.role !== "COORDINATOR") redirect("/dashboard");
  return <OverridesView role="COORDINATOR" basePath="/overrides" />;
}
