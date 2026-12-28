import type { Metadata } from "next";
import { OfferingsView } from "@/app/(app)/offerings/offerings-view";

export const metadata: Metadata = { title: "Offerings" };

export default function AdminOfferingsPage() {
  return <OfferingsView role="ADMIN" basePath="/admin/offerings" />;
}
