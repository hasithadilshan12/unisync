import type { Metadata } from "next";
import { ProgrammesView } from "./programmes-view";

export const metadata: Metadata = { title: "Programmes" };

export default function AdminProgrammesPage() {
  return <ProgrammesView />;
}
