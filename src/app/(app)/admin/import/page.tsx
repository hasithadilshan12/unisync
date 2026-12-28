import type { Metadata } from "next";
import { ImportsView } from "./imports-view";

export const metadata: Metadata = { title: "Bulk import" };

export default function AdminImportPage() {
  return <ImportsView />;
}
