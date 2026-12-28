import type { Metadata } from "next";
import { OfferingWorkspace } from "@/app/(app)/offerings/[id]/offering-workspace";

export const metadata: Metadata = { title: "Offering workspace" };

export default async function AdminOfferingWorkspacePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ activity?: string | string[]; seriesId?: string | string[] }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const pick = (v: string | string[] | undefined) => (typeof v === "string" && v ? v : null);

  return (
    <OfferingWorkspace
      offeringId={id}
      basePath="/admin/offerings"
      initialActivityId={pick(sp.activity)}
      initialSeriesId={pick(sp.seriesId)}
    />
  );
}
