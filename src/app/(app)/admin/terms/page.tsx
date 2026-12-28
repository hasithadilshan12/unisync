import type { Metadata } from "next";
import { TermsView } from "./terms-view";

export const metadata: Metadata = { title: "Terms" };

export default function AdminTermsPage() {
  return <TermsView />;
}
