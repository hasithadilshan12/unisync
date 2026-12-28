import type { Metadata } from "next";
import { OverridesView } from "@/app/(app)/overrides/overrides-view";

export const metadata: Metadata = { title: "Override log" };

export default function AdminOverridesPage() {
  return <OverridesView role="ADMIN" basePath="/admin/overrides" />;
}
