"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { KeyRound, Mail, Save, ShieldCheck, UserRound } from "lucide-react";
import { api, ApiClientError } from "@/lib/api-client";
import { errorMessage, useApi } from "@/lib/client-utils";
import { ROLE_LABELS } from "@/lib/constants";
import {
  Alert,
  Badge,
  Button,
  ErrorState,
  Field,
  Input,
  PageHeader,
  SectionCard,
  Skeleton,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import type { Role } from "@/types/api";

type MeResponse = {
  user: {
    id: string;
    email: string;
    fullName: string;
    role: Role;
    registrationNo: string | null;
    programmeId: string | null;
    contactNo: string | null;
    mustChangePassword: boolean;
  };
};

const CONTACT_PATTERN = /^[0-9+\-()\s]{7,30}$/;

export default function ProfilePage() {
  const toast = useToast();
  const res = useApi<MeResponse>("/auth/me");
  const user = res.data?.user ?? null;

  const [fullName, setFullName] = useState("");
  const [contactNo, setContactNo] = useState("");
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  // Seed the form once the profile loads (and after a save refreshes it).
  useEffect(() => {
    if (!user) return;
    setFullName(user.fullName);
    setContactNo(user.contactNo ?? "");
    setDirty(false);
  }, [user]);

  if (res.error && !user) return <ErrorState message={res.error.message} onRetry={res.reload} />;

  if (!user) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-9 w-48" />
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <Skeleton className="h-72 rounded-2xl lg:col-span-2" />
          <Skeleton className="h-56 rounded-2xl" />
        </div>
      </div>
    );
  }

  const trimmedName = fullName.trim();
  const trimmedContact = contactNo.trim();
  const nameError =
    errors.fullName?.[0] ??
    (dirty && trimmedName.length > 0 && trimmedName.length < 2
      ? "Full name must be at least 2 characters."
      : undefined);
  const contactError =
    errors.contactNo?.[0] ??
    (trimmedContact && !CONTACT_PATTERN.test(trimmedContact)
      ? "Enter a valid contact number (digits, spaces, +, - and brackets only)."
      : undefined);

  async function save() {
    setFormError(null);
    const next: Record<string, string[]> = {};
    if (trimmedName.length < 2) next.fullName = ["Full name must be at least 2 characters."];
    if (trimmedName.length > 150) next.fullName = ["Full name is too long."];
    if (trimmedContact && !CONTACT_PATTERN.test(trimmedContact)) {
      next.contactNo = ["Enter a valid contact number (digits, spaces, +, - and brackets only)."];
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSaving(true);
    try {
      const result = await api<MeResponse>("/me", {
        method: "PATCH",
        body: { fullName: trimmedName, contactNo: trimmedContact || null },
      });
      res.setData(result);
      toast.success("Profile updated", "Your details have been saved.");
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrors(err.fieldErrors ?? {});
        setFormError(err.message);
      } else {
        setFormError(errorMessage(err));
      }
    } finally {
      setSaving(false);
    }
  }

  const changed =
    trimmedName !== user.fullName.trim() || trimmedContact !== (user.contactNo ?? "").trim();

  return (
    <div>
      <PageHeader
        title="Profile"
        icon={UserRound}
        description="Your account details. Only administrators can change your email address, role or programme."
        eyebrow={
          <span className="inline-flex flex-wrap items-center gap-2">
            <Badge tone="indigo">{ROLE_LABELS[user.role] ?? user.role}</Badge>
            <span className="text-sm text-slate-500">{user.email}</span>
          </span>
        }
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <SectionCard
          className="lg:col-span-2"
          title="Personal details"
          description="Your name is shown to students on timetables, notifications and class lists."
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
            noValidate
          >
            {formError ? <Alert tone="danger">{formError}</Alert> : null}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Full name" htmlFor="profile-name" error={nameError} required>
                <Input
                  id="profile-name"
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    setDirty(true);
                    if (errors.fullName) setErrors((p) => ({ ...p, fullName: [] }));
                  }}
                  maxLength={150}
                  autoComplete="name"
                  aria-invalid={Boolean(nameError) || undefined}
                />
              </Field>
              <Field
                label="Contact number"
                htmlFor="profile-contact"
                error={contactError}
                hint="Optional — used by the academic office to reach you."
              >
                <Input
                  id="profile-contact"
                  value={contactNo}
                  onChange={(e) => {
                    setContactNo(e.target.value);
                    setDirty(true);
                    if (errors.contactNo) setErrors((p) => ({ ...p, contactNo: [] }));
                  }}
                  maxLength={30}
                  placeholder="e.g. +94 77 123 4567"
                  autoComplete="tel"
                  aria-invalid={Boolean(contactError) || undefined}
                />
              </Field>
              <Field label="Email address" htmlFor="profile-email" hint="Contact an administrator to change your email.">
                <div className="relative">
                  <Mail
                    className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400"
                    aria-hidden
                  />
                  <Input id="profile-email" value={user.email} readOnly disabled className="pl-9" />
                </div>
              </Field>
              {user.role === "STUDENT" ? (
                <Field label="Registration number" htmlFor="profile-reg" hint="Assigned by the academic office.">
                  <Input id="profile-reg" value={user.registrationNo ?? "—"} readOnly disabled />
                </Field>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
              <Button type="submit" loading={saving} disabled={!changed}>
                <Save className="size-4" aria-hidden /> Save changes
              </Button>
              {changed ? (
                <Button
                  variant="ghost"
                  disabled={saving}
                  onClick={() => {
                    setFullName(user.fullName);
                    setContactNo(user.contactNo ?? "");
                    setErrors({});
                    setFormError(null);
                    setDirty(false);
                  }}
                >
                  Discard changes
                </Button>
              ) : (
                <span className="text-xs text-slate-400">No unsaved changes</span>
              )}
            </div>
          </form>
        </SectionCard>

        <div className="space-y-5">
          <SectionCard title="Account security" description="Passwords are stored as salted hashes and never shown.">
            <div className="space-y-3 text-sm text-slate-600">
              <p className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-500" aria-hidden />
                <span>
                  Changing your password signs out your other sessions. Use at least 8 characters with a
                  letter and a number.
                </span>
              </p>
              <Link href="/change-password" className="inline-flex">
                <Button variant="outline">
                  <KeyRound className="size-4" aria-hidden /> Change password
                </Button>
              </Link>
            </div>
          </SectionCard>

          <SectionCard title="Role and access" description="What your account can do in UniSync.">
            <p className="text-sm font-semibold text-slate-900">{ROLE_LABELS[user.role] ?? user.role}</p>
            <p className="mt-1 text-sm leading-relaxed text-slate-500">
              {user.role === "ADMIN"
                ? "Full access: manage programmes, terms, courses, offerings, users, workload rules, overrides and audit logs."
                : user.role === "COORDINATOR"
                  ? "Lecturer access plus programme coordinator tools: see all offerings in coordinated programmes, review conflict reports and view overrides."
                  : user.role === "LECTURER"
                    ? "Create and publish sessions and deadlines for your offerings, see workload warnings and conflict reports for your students."
                    : "View your timetable, workload, deadlines and notifications, and report or confirm session clashes."}
            </p>
          </SectionCard>
        </div>
      </div>
    </div>
  );
}
