import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth/session";
import { Providers } from "@/components/providers";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

function safeNext(value: string | string[] | undefined): string {
  if (typeof value !== "string") return "";
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/login")) return "";
  return value;
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; expired?: string | string[] }>;
}) {
  const session = await getSessionUser();
  if (session) {
    redirect(session.user.mustChangePassword ? "/change-password" : "/dashboard");
  }
  const sp = await searchParams;
  return (
    <Providers>
      <LoginForm nextPath={safeNext(sp.next)} expired={sp.expired === "1"} />
    </Providers>
  );
}
