import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth/session";
import { CalendarView } from "./calendar-view";

export const metadata: Metadata = { title: "Calendar" };

export default async function CalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ event?: string | string[] }>;
}) {
  const session = await getSessionUser();
  if (!session) redirect("/login");
  const sp = await searchParams;
  const eventId = typeof sp.event === "string" ? sp.event : undefined;

  return <CalendarView role={session.user.role} initialEventId={eventId} />;
}
