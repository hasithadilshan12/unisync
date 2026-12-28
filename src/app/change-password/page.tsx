import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth/session";
import { Providers } from "@/components/providers";
import { ChangePasswordForm } from "./change-password-form";

export const metadata: Metadata = { title: "Change password" };

export default async function ChangePasswordPage() {
  const session = await getSessionUser();
  if (!session) redirect("/login");
  if (!session.user.mustChangePassword && session.user.role === "ADMIN") {
    // Admins changing their password voluntarily use the same page, but forced
    // changes always land here first.
  }
  return (
    <Providers>
      <ChangePasswordForm
        fullName={session.user.fullName}
        email={session.user.email}
        forced={session.user.mustChangePassword}
      />
    </Providers>
  );
}
