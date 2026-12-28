import type { Metadata } from "next";
import { SettingsView } from "./settings-view";

export const metadata: Metadata = { title: "Workload rules & suggestions" };

export default function AdminSettingsPage() {
  return <SettingsView />;
}
