import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth/session";
import { OfferingsView } from "./offerings-view";

export const metadata: Metadata = { title: "Offerings" };

export default async function OfferingsPage() {
  const session = await getSessionUser();
  if (!session) redirect("/login");
  if (session.user.role === "STUDENT") redirect("/dashboard");
  return <OfferingsView role={session.user.role} basePath="/offerings" />;
}
