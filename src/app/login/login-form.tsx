"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Bell,
  CalendarCheck2,
  Eye,
  EyeOff,
  GraduationCap,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { api, ApiClientError } from "@/lib/api-client";
import { Alert, Button, Field, Input } from "@/components/ui";
import { ThemeToggle } from "@/components/theme-toggle";
import { APP_TAGLINE } from "@/lib/constants";

const DEMO_ACCOUNTS = [
  { label: "Admin", email: "admin@unisync.test", hint: "Full access" },
  { label: "Coordinator", email: "nimal@unisync.test", hint: "IT2010 + scope" },
  { label: "Lecturer", email: "kasun@unisync.test", hint: "IT2020" },
  { label: "Student", email: "student1@unisync.test", hint: "Enrolled in 2 courses" },
];

const HIGHLIGHTS = [
  {
    icon: CalendarCheck2,
    title: "Clash-free timetables",
    text: "The scheduler checks every draft against published sessions for overlapping times, shared students and the same lecturer before it goes live.",
  },
  {
    icon: ShieldCheck,
    title: "Warnings, not walls",
    text: "When a clash or heavy deadline is unavoidable, you can override it with a written reason. Admins and coordinators are notified automatically.",
  },
  {
    icon: Bell,
    title: "Balanced student workload",
    text: "Students see deadlines and effort hours side by side, with high-workload weeks flagged early and reminders sent before every due date.",
  },
];

export function LoginForm({ nextPath, expired }: { nextPath: string; expired: boolean }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});
    if (!email.trim() || !password) {
      setError("Enter your email and password to sign in.");
      return;
    }
    setSubmitting(true);
    try {
      const result = await api<{ user: { mustChangePassword: boolean } }>("/auth/login", {
        method: "POST",
        body: { email: email.trim(), password },
        handleAuth: false,
      });
      const target = result.user.mustChangePassword ? "/change-password" : nextPath || "/dashboard";
      router.replace(target);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFieldErrors(err.fieldErrors ?? {});
        setError(
          err.code === "TOO_MANY_ATTEMPTS"
            ? "Too many failed attempts. Your account is locked for a few minutes."
            : err.message,
        );
      } else {
        setError("Could not sign in right now. Please try again.");
      }
      setSubmitting(false);
    }
  }

  function applyDemo(demoEmail: string) {
    setEmail(demoEmail);
    setPassword("Password@123");
    setError(null);
    setFieldErrors({});
  }

  return (
    <div className="flex min-h-dvh flex-col lg:flex-row">
      {/* Brand panel */}
      <aside className="relative hidden overflow-hidden bg-linear-to-br from-indigo-950 via-indigo-800 to-indigo-600 p-10 text-white lg:flex lg:w-[46%] lg:flex-col lg:justify-between xl:p-14">
        <div className="bg-grid pointer-events-none absolute inset-0" aria-hidden />
        <div className="pointer-events-none absolute -top-24 -right-24 size-96 rounded-full bg-indigo-400/25 blur-3xl" aria-hidden />
        <div className="pointer-events-none absolute -bottom-32 -left-16 size-96 rounded-full bg-sky-400/20 blur-3xl" aria-hidden />

        <div className="relative">
          <div className="flex items-center gap-3">
            <span className="flex size-11 items-center justify-center rounded-2xl bg-surface/15 ring-1 ring-white/25 backdrop-blur">
              <GraduationCap className="size-6" aria-hidden />
            </span>
            <div>
              <p className="text-xl font-semibold tracking-tight">UniSync</p>
              <p className="text-xs text-indigo-200">Academic Scheduling Platform</p>
            </div>
          </div>

          <div className="mt-16 max-w-lg">
            <p className="inline-flex items-center gap-1.5 rounded-full bg-surface/10 px-3 py-1 text-xs font-medium text-indigo-100 ring-1 ring-white/20">
              <Sparkles className="size-3.5" aria-hidden /> Connect. Prevent. Balance.
            </p>
            <h1 className="mt-5 text-4xl leading-tight font-semibold tracking-tight xl:text-[2.75rem]">
              One shared timetable for every lecture, deadline and student.
            </h1>
            <p className="mt-4 text-base leading-relaxed text-indigo-100">{APP_TAGLINE}</p>
          </div>

          <ul className="mt-12 space-y-5">
            {HIGHLIGHTS.map((item) => (
              <li key={item.title} className="flex gap-3.5">
                <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface/10 ring-1 ring-white/15">
                  <item.icon className="size-4.5" aria-hidden />
                </span>
                <div>
                  <p className="text-sm font-semibold">{item.title}</p>
                  <p className="mt-0.5 max-w-md text-sm leading-relaxed text-indigo-200/90">{item.text}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-indigo-300/80">
          Built for lecturers, coordinators, administrators and students · Times shown in Colombo (UTC+05:30)
        </p>
      </aside>

      {/* Sign-in panel */}
      <main className="relative flex flex-1 items-center justify-center overflow-hidden px-4 py-10 sm:px-8">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-64 bg-linear-to-b from-surface/70 to-transparent dark:from-white/[0.04]" aria-hidden />
        <div className="absolute top-4 right-4 z-10">
          <ThemeToggle />
        </div>
        <div className="relative w-full max-w-md">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <span className="flex size-11 items-center justify-center rounded-2xl bg-linear-to-br from-indigo-500 to-violet-600 text-white shadow-lg shadow-indigo-600/25">
              <GraduationCap className="size-6" aria-hidden />
            </span>
            <div>
              <p className="text-xl font-semibold tracking-tight text-slate-900">UniSync</p>
              <p className="text-xs text-slate-500">{APP_TAGLINE}</p>
            </div>
          </div>

          <h2 className="text-2xl font-semibold tracking-tight text-slate-900">Welcome back</h2>
          <p className="mt-1.5 text-sm text-slate-500">
            Sign in with the account provided by your administrator. Accounts are created by the
            academic office — there is no public sign-up.
          </p>

          {expired ? (
            <Alert tone="warning" className="mt-5" title="Your session has ended">
              Please sign in again to continue where you left off.
            </Alert>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-xl border border-danger-line bg-danger-soft px-3.5 py-3 text-sm text-danger"
            >
              <AlertCircle className="mt-0.5 size-4.5 shrink-0 text-danger" aria-hidden />
              <span>{error}</span>
            </div>
          ) : null}

          <form onSubmit={onSubmit} className="mt-6 space-y-4" noValidate>
            <Field label="Email address" htmlFor="login-email" error={fieldErrors.email?.[0]} required>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
                <Input
                  id="login-email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  autoFocus
                  placeholder="you@university.edu"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  aria-invalid={Boolean(fieldErrors.email) || undefined}
                  className="h-11 pl-9.5"
                />
              </div>
            </Field>

            <Field label="Password" htmlFor="login-password" error={fieldErrors.password?.[0]} required>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
                <Input
                  id="login-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-invalid={Boolean(fieldErrors.password) || undefined}
                  className="h-11 pr-10 pl-9.5"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
                </button>
              </div>
            </Field>

            <Button type="submit" size="lg" loading={submitting} className="w-full">
              {submitting ? "Signing in…" : "Sign in"}
            </Button>
          </form>

          <div className="mt-8 rounded-2xl border border-slate-200/80 bg-surface/80 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_12px_32px_-20px_rgba(15,23,42,0.22)] backdrop-blur">
            <div className="flex items-center gap-2">
              <Users className="size-4 text-accent" aria-hidden />
              <p className="text-sm font-semibold text-slate-800">Demo accounts</p>
              <span className="ml-auto rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">
                Password@123
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Seeded for evaluation. Click an account to fill the form, then press Sign in.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => applyDemo(acc.email)}
                  className="group rounded-xl border border-slate-200 bg-surface px-3 py-2 text-left transition hover:border-accent-line hover:bg-accent-soft/60"
                >
                  <span className="block text-xs font-semibold text-slate-800 group-hover:text-accent">
                    {acc.label}
                  </span>
                  <span className="block truncate text-[11px] text-slate-500">{acc.email}</span>
                  <span className="mt-0.5 block text-[11px] text-slate-400">{acc.hint}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
