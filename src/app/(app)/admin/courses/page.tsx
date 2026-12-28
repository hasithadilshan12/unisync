import type { Metadata } from "next";
import { CoursesView } from "./courses-view";

export const metadata: Metadata = { title: "Courses" };

export default function AdminCoursesPage() {
  return <CoursesView />;
}
