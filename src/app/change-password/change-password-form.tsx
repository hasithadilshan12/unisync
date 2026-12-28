"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Eye, EyeOff, GraduationCap, KeyRound, Lock, ShieldCheck } from "lucide-react";
import { api, ApiClientError } from "@/lib/api-client";
import { Alert, Button, Card, Field, Input } from "@/components/ui";
import { useToast } from "@/components/toast";
import { ThemeToggle } from "@/components/theme-toggle";

function policyHint(password: string): string | null {
  if (password.length < 8) return "Use at least 8 characters.";
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return "Include at least one letter and one number.";
  }
  if (password.length > 100) return "Use at most 100 characters.";
  return null;
}

export function ChangePasswordForm({
  fullName,
  email,
  forced,
}: {
  fullName: string;
  email: string;
  forced: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const hint = newPassword ? policyHint(newPassword) : null;
  const mismatch = confirmPassword.length > 0 && confirmPassword !== newPassword;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);
    const nextErrors: Record<string, string[]> = {};
    if (!currentPassword) nextErrors.currentPassword = ["Enter your current or temporary password."];
    const policy = policyHint(newPassword);
    if (policy) nextErrors.newPassword = [policy];
    if (newPassword && newPassword === currentPassword) {
      nextErrors.newPassword = ["New password must be different from the current password."];
    }
    if (confirmPassword !== newPassword) nextErrors.confirmPassword = ["Passwords do not match."];
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      await api("/auth/change-password", {
        method: "POST",
        body: { currentPassword, newPassword },
        handleAuth: false,
      });
      toast.success("Password updated", "You are signed in with your new password.");
      router.replace("/dashboard");
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrors(err.fieldErrors ?? {});
        setFormError(err.message);
      } else {
        setFormError("Could not change your password. Please try again.");
      }
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-linear-to-b from-accent-soft/70 via-slate-50 to-slate-100 px-4 py-10">
      <div className="absolute top-4 right-4 z-10">
        <ThemeToggle />
      </div>
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-lg shadow-indigo-600/25">
            <GraduationCap className="size-6" aria-hidden />
          </span>
          <div className="text-left">
            <p className="text-xl font-semibold tracking-tight text-slate-900">UniSync</p>
            <p className="text-xs text-slate-500">Account security</p>
          </div>
        </div>

        <Card className="p-6 sm:p-7">
          <div className="flex items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent ring-1 ring-accent-line">
              <KeyRound className="size-5" aria-hidden />
            </span>
            <div>
              <h1 className="text-lg font-semibold text-slate-900">
                {forced ? "Set your own password" : "Change your password"}
              </h1>
              <p className="mt-0.5 text-sm text-slate-500">
                {email} · {fullName}
              </p>
            </div>
          </div>

          {forced ? (
            <Alert tone="warning" className="mt-4" title="Temporary password in use">
              Your account was created with a temporary password. Choose a personal password now
              to unlock the rest of UniSync. After this step you will be taken to your dashboard.
            </Alert>
          ) : (
            <p className="mt-4 text-sm text-slate-500">
              Changing your password signs out all other devices. You will stay signed in on this
              one.
            </p>
          )}

          {formError ? (
            <Alert tone="danger" className="mt-4">
              {formError}
            </Alert>
          ) : null}

          <form onSubmit={onSubmit} className="mt-5 space-y-4" noValidate>
            <Field
              label={forced ? "Temporary password" : "Current password"}
              htmlFor="cp-current"
              error={errors.currentPassword?.[0]}
              required
            >
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
                <Input
                  id="cp-current"
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  autoFocus
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="h-11 pr-10 pl-9.5"
                  aria-invalid={Boolean(errors.currentPassword) || undefined}
                />
                <button
                  type="button"
                  onClick={() => setShow((v) => !v)}
                  className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                  aria-label={show ? "Hide passwords" : "Show passwords"}
                >
                  {show ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
                </button>
              </div>
            </Field>

            <Field
              label="New password"
              htmlFor="cp-new"
              error={errors.newPassword?.[0] ?? (hint ?? undefined)}
              hint={
                <span className={hint ? "text-warning" : "text-slate-500"}>
                  At least 8 characters with at least one letter and one number.
                </span>
              }
              required
            >
              <Input
                id="cp-new"
                type={show ? "text" : "password"}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="h-11"
                aria-invalid={Boolean(errors.newPassword) || Boolean(hint) || undefined}
              />
            </Field>

            <Field
              label="Confirm new password"
              htmlFor="cp-confirm"
              error={errors.confirmPassword?.[0] ?? (mismatch ? "Passwords do not match." : undefined)}
              required
            >
              <Input
                id="cp-confirm"
                type={show ? "text" : "password"}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="h-11"
                aria-invalid={mismatch || Boolean(errors.confirmPassword) || undefined}
              />
            </Field>

            <Button type="submit" size="lg" loading={submitting} className="w-full">
              <ShieldCheck className="size-4.5" aria-hidden />
              {forced ? "Save password & continue" : "Update password"}
            </Button>
          </form>
        </Card>

        {!forced ? (
          <div className="mt-5 text-center">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-accent"
            >
              <ArrowLeft className="size-4" aria-hidden /> Back to dashboard
            </Link>
          </div>
        ) : null}
      </div>
    </div>
  );
}
