import type { Metadata } from "next";
import { CoordinatorsView } from "./coordinators-view";

export const metadata: Metadata = { title: "Programme coordinators" };

export default function AdminCoordinatorsPage() {
  return <CoordinatorsView />;
}
