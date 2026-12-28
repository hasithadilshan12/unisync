import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth/session";
import { OfferingWorkspace } from "./offering-workspace";

export const metadata: Metadata = { title: "Offering workspace" };

export default async function OfferingWorkspacePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ activity?: string | string[]; seriesId?: string | string[] }>;
}) {
  const session = await getSessionUser();
  if (!session) redirect("/login");
  if (session.user.role === "STUDENT") redirect("/dashboard");
  const { id } = await params;
  const sp = await searchParams;
  const pick = (v: string | string[] | undefined) => (typeof v === "string" && v ? v : null);

  return (
    <OfferingWorkspace
      offeringId={id}
      basePath="/offerings"
      initialActivityId={pick(sp.activity)}
      initialSeriesId={pick(sp.seriesId)}
    />
  );
}
