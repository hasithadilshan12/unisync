import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth/session";
import { AppShell } from "@/components/app-shell";
import { Providers } from "@/components/providers";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await getSessionUser();
  if (!session) redirect("/login?expired=1");
  if (session.user.mustChangePassword) redirect("/change-password");

  return (
    <Providers>
      <AppShell user={session.user}>{children}</AppShell>
    </Providers>
  );
}
