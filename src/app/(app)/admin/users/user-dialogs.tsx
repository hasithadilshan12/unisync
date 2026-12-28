"use client";

import { useEffect, useState, type ReactNode } from "react";import { useRouter } from "next/navigation";
import {
  Check,
  Copy,
  KeyRound,
  Mail,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { api, ApiClientError } from "@/lib/api-client";
import { errorMessage } from "@/lib/client-utils";
import { ROLE_LABELS } from "@/lib/constants";
import { formatColomboDateTime } from "@/lib/time";
import {
  Alert,
  Badge,
  Button,
  Field,
  Input,
  Modal,
  Select,
  Skeleton,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import type { AdminUser, AdminUserDetail, ProgrammeItem, Role } from "@/types/api";

export const ROLE_TONE: Record<Role, "sky" | "indigo" | "violet" | "rose"> = {
  STUDENT: "sky",
  LECTURER: "indigo",
  COORDINATOR: "violet",
  ADMIN: "rose",
};

export const ROLES: Role[] = ["STUDENT", "LECTURER", "COORDINATOR", "ADMIN"];

export function RoleBadge({ role }: { role: Role }) {
  return <Badge tone={ROLE_TONE[role] ?? "slate"}>{ROLE_LABELS[role] ?? role}</Badge>;
}

/** Returns an error message when a password would be rejected by the server. */
export function passwordProblem(password: string): string | null {
  if (password.length < 8) return "Password must be at least 8 characters long.";
  if (password.length > 100) return "Password must be at most 100 characters long.";
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return "Password must include at least one letter and one number.";
  }
  return null;
}

// ---------------------------------------------------------------------------
// Create / edit user
// ---------------------------------------------------------------------------

export type UserSavedResult =
  | { mode: "create"; name: string; email: string; role: Role; temporaryPassword: string | null }
  | { mode: "edit"; userId: string; name: string; role: Role };

export function UserFormDialog({
  open,
  onClose,
  editing,
  programmes,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  editing: AdminUser | null;
  programmes: ProgrammeItem[];
  onSaved: (result: UserSavedResult) => void;
}) {
  const [role, setRole] = useState<Role>("STUDENT");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [registrationNo, setRegistrationNo] = useState("");
  const [programmeId, setProgrammeId] = useState("");
  const [contactNo, setContactNo] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setRole(editing?.role ?? "STUDENT");
    setFullName(editing?.fullName ?? "");
    setEmail(editing?.email ?? "");
    setRegistrationNo(editing?.registrationNo ?? "");
    setProgrammeId(editing?.programmeId ?? "");
    setContactNo(editing?.contactNo ?? "");
    setPassword("");
    setErrors({});
    setFormError(null);
    setSaving(false);
  }, [open, editing]);

  const isStudent = role === "STUDENT";
  const isEdit = Boolean(editing);

  function clearError(key: string) {
    setErrors((p) => ({ ...p, [key]: "" }));
  }

  async function submit() {
    setFormError(null);
    const next: Record<string, string> = {};
    const name = fullName.trim();
    const mail = email.trim().toLowerCase();
    if (name.length < 2) next.fullName = "Full name must be at least 2 characters.";
    else if (name.length > 150) next.fullName = "Full name must be at most 150 characters.";
    if (!mail) next.email = "Email is required.";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) next.email = "Enter a valid email address.";
    if (isStudent) {
      if (!registrationNo.trim()) next.registrationNo = "Registration number is required for students.";
      else if (registrationNo.trim().length > 40) next.registrationNo = "Registration number is too long.";
      if (!programmeId) next.programmeId = "Select the student's programme.";
    }
    if (contactNo.trim().length > 30) next.contactNo = "Contact number is too long.";
    if (!isEdit && password) {
      const problem = passwordProblem(password);
      if (problem) next.password = problem;
    }
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSaving(true);
    try {
      if (editing) {
        const body: Record<string, unknown> = {
          fullName: name,
          email: mail,
          role,
          contactNo: contactNo.trim() || null,
        };
        if (isStudent) {
          body.registrationNo = registrationNo.trim();
          body.programmeId = programmeId;
        }
        const result = await api<{ user: AdminUser }>(`/users/${editing.id}`, { method: "PATCH", body });
        onSaved({
          mode: "edit",
          userId: editing.id,
          name: result.user.fullName,
          role: result.user.role,
        });
      } else {
        const body: Record<string, unknown> = {
          email: mail,
          fullName: name,
          role,
          contactNo: contactNo.trim() || null,
        };
        if (isStudent) {
          body.registrationNo = registrationNo.trim();
          body.programmeId = programmeId;
        }
        if (password) body.password = password;
        const result = await api<{ user: AdminUser; temporaryPassword: string | null }>("/users", {
          method: "POST",
          body,
        });
        onSaved({
          mode: "create",
          name: result.user.fullName,
          email: result.user.email,
          role: result.user.role,
          temporaryPassword: result.temporaryPassword,
        });
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        const mapped: Record<string, string> = {};
        for (const [k, v] of Object.entries(err.fieldErrors ?? {})) {
          if (v?.[0]) mapped[k] = v[0];
        }
        setErrors(mapped);
        setFormError(err.message);
      } else {
        setFormError(errorMessage(err));
      }
      setSaving(false);
    }
  }

  const roleHint: Record<Role, string> = {
    STUDENT: "Can view their timetable, workload, deadlines and notifications, and report clashes.",
    LECTURER: "Manages activities for offerings they are assigned to, and views workload and conflicts.",
    COORDINATOR: "Lecturer powers plus programme-wide view, conflict reports and overrides for coordinated programmes.",
    ADMIN: "Full access: programmes, terms, courses, offerings, users, workload rules, overrides and audit log.",
  };

  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose()}
      title={editing ? "Edit user" : "New user"}
      description={
        editing
          ? "Changing an email or role takes effect immediately. A role change signs the user out of all sessions."
          : "Accounts are created by an administrator. The user must change their password at first login."
      }
      size="lg"
      busy={saving}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={submit} loading={saving}>
            {editing ? "Save changes" : "Create user"}
          </Button>
        </>
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        noValidate
      >
        {formError ? <Alert tone="danger">{formError}</Alert> : null}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Full name" htmlFor="user-fullname" error={errors.fullName ?? undefined} required>
            <Input
              id="user-fullname"
              value={fullName}
              maxLength={150}
              onChange={(e) => {
                setFullName(e.target.value);
                clearError("fullName");
              }}
              placeholder="e.g. Kasun Perera"
              autoComplete="off"
              aria-invalid={Boolean(errors.fullName) || undefined}
            />
          </Field>
          <Field label="Email address" htmlFor="user-email" error={errors.email ?? undefined} required>
            <Input
              id="user-email"
              type="email"
              value={email}
              maxLength={254}
              onChange={(e) => {
                setEmail(e.target.value);
                clearError("email");
              }}
              placeholder="name@university.edu"
              autoComplete="off"
              aria-invalid={Boolean(errors.email) || undefined}
            />
          </Field>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            label="Role"
            htmlFor="user-role"
            error={errors.role ?? undefined}
            hint={roleHint[role]}
            required
          >
            <Select
              id="user-role"
              value={role}
              onChange={(e) => {
                setRole(e.target.value as Role);
                setErrors({});
              }}
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Contact number"
            htmlFor="user-contact"
            error={errors.contactNo ?? undefined}
            hint="Optional."
          >
            <Input
              id="user-contact"
              value={contactNo}
              maxLength={30}
              onChange={(e) => {
                setContactNo(e.target.value);
                clearError("contactNo");
              }}
              placeholder="+94 77 123 4567"
            />
          </Field>
        </div>

        {isStudent ? (
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-sky-200 bg-sky-50/60 p-3.5 sm:grid-cols-2">
            <Field
              label="Registration number"
              htmlFor="user-reg"
              error={errors.registrationNo ?? undefined}
              hint="Unique per student, e.g. IT/2026/101."
              required
            >
              <Input
                id="user-reg"
                value={registrationNo}
                maxLength={40}
                onChange={(e) => {
                  setRegistrationNo(e.target.value);
                  clearError("registrationNo");
                }}
                aria-invalid={Boolean(errors.registrationNo) || undefined}
              />
            </Field>
            <Field label="Programme" htmlFor="user-programme" error={errors.programmeId ?? undefined} required>
              <Select
                id="user-programme"
                value={programmeId}
                onChange={(e) => {
                  setProgrammeId(e.target.value);
                  clearError("programmeId");
                }}
                aria-invalid={Boolean(errors.programmeId) || undefined}
              >
                <option value="">Select a programme…</option>
                {programmes.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                    {p.isActive ? "" : " (inactive)"}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        ) : null}

        {!isEdit ? (
          <Field
            label="Initial password (optional)"
            htmlFor="user-password"
            error={errors.password ?? undefined}
            hint="Leave blank to generate a temporary password automatically. At least 8 characters with a letter and a number. The user must change it at first login."
          >
            <Input
              id="user-password"
              type="text"
              value={password}
              maxLength={100}
              onChange={(e) => {
                setPassword(e.target.value);
                clearError("password");
              }}
              placeholder="Leave blank to auto-generate"
              autoComplete="new-password"
              className="font-mono"
              aria-invalid={Boolean(errors.password) || undefined}
            />
          </Field>
        ) : editing?.role === "STUDENT" && role !== "STUDENT" ? (
          <Alert tone="warning">
            Changing this account from Student to {ROLE_LABELS[role]} clears its registration number and programme.
          </Alert>
        ) : null}

        <button type="submit" className="sr-only" tabIndex={-1} aria-hidden>
          {editing ? "Save changes" : "Create user"}
        </button>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Reset password
// ---------------------------------------------------------------------------

export function ResetPasswordDialog({
  user,
  onClose,
  onDone,
}: {
  user: AdminUser | null;
  onClose: () => void;
  onDone: (result: { name: string; email: string; role: Role; temporaryPassword: string | null }) => void;
}) {
  const [newPassword, setNewPassword] = useState("");
  const [useCustom, setUseCustom] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user) return;
    setNewPassword("");
    setUseCustom(false);
    setError(null);
    setFieldError(null);
    setSaving(false);
  }, [user]);

  async function submit() {
    if (!user) return;
    setError(null);
    setFieldError(null);
    if (useCustom && newPassword) {
      const problem = passwordProblem(newPassword);
      if (problem) {
        setFieldError(problem);
        return;
      }
    }
    setSaving(true);
    try {
      const body: Record<string, unknown> = {};
      if (useCustom && newPassword) body.newPassword = newPassword;
      const result = await api<{ user: AdminUser; temporaryPassword: string | null }>(
        `/users/${user.id}/reset-password`,
        { method: "POST", body },
      );
      onDone({
        name: user.fullName,
        email: user.email,
        role: user.role,
        temporaryPassword: result.temporaryPassword,
      });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFieldError(err.fieldErrors?.newPassword?.[0] ?? null);
        setError(err.message);
      } else {
        setError(errorMessage(err));
      }
      setSaving(false);
    }
  }

  return (
    <Modal
      open={Boolean(user)}
      onClose={() => !saving && onClose()}
      title="Reset password"
      description={
        user ? (
          <span>
            For <strong className="text-slate-700">{user.fullName}</strong> ({user.email}). All of their existing
            sessions are signed out immediately.
          </span>
        ) : undefined
      }
      size="md"
      busy={saving}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={submit} loading={saving}>
            <KeyRound className="size-4" aria-hidden /> Reset password
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Alert tone="info">
          The user will be signed out everywhere and must choose a new password the next time they sign in. You
          will see the temporary password once and can copy it to share securely.
        </Alert>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <div className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3.5">
          <label className="flex cursor-pointer items-start gap-2.5 text-sm text-slate-700">
            <input
              type="radio"
              name="reset-mode"
              className="mt-1 accent-indigo-600"
              checked={!useCustom}
              onChange={() => {
                setUseCustom(false);
                setFieldError(null);
              }}
            />
            <span>
              <span className="font-medium text-slate-900">Generate a temporary password</span>
              <span className="block text-xs text-slate-500">
                Recommended. Creates a random password you can share once.
              </span>
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-2.5 text-sm text-slate-700">
            <input
              type="radio"
              name="reset-mode"
              className="mt-1 accent-indigo-600"
              checked={useCustom}
              onChange={() => {
                setUseCustom(true);
                setFieldError(null);
              }}
            />
            <span>
              <span className="font-medium text-slate-900">Set a specific temporary password</span>
              <span className="block text-xs text-slate-500">
                At least 8 characters with a letter and a number.
              </span>
            </span>
          </label>
          {useCustom ? (
            <Field label="Temporary password" htmlFor="reset-custom" error={fieldError ?? undefined} className="mt-1">
              <Input
                id="reset-custom"
                type="text"
                value={newPassword}
                maxLength={100}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  setFieldError(null);
                }}
                placeholder="Temporary password"
                className="font-mono"
                autoComplete="off"
                aria-invalid={Boolean(fieldError) || undefined}
              />
            </Field>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// One-time temporary password display
// ---------------------------------------------------------------------------

export function TempPasswordDialog({
  open,
  onClose,
  heading,
  target,
  password,
  note,
}: {
  open: boolean;
  onClose: () => void;
  heading: string;
  target: { name: string; email: string; role: Role } | null;
  password: string | null;
  note?: ReactNode;
}) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (open) setCopied(false);
  }, [open, password]);

  async function copy() {
    if (!password) return;
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      toast.success("Copied", "The temporary password is on your clipboard.");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Could not copy automatically", "Select the password and copy it manually.");
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={heading}
      description={
        target ? (
          <span>
            {target.name} · {target.email} · {ROLE_LABELS[target.role]}
          </span>
        ) : undefined
      }
      size="md"
      footer={<Button onClick={onClose}>Done</Button>}
    >
      <div className="space-y-4">
        <Alert tone="warning" title="Shown only once">
          Copy this temporary password now and share it with the user through a trusted channel. It will not be
          shown again. They must change it at first sign-in.
        </Alert>
        {note ? <div className="text-sm leading-relaxed text-slate-600">{note}</div> : null}
        <div>
          <p className="mb-1.5 text-xs font-semibold tracking-wide text-slate-500 uppercase">Temporary password</p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 font-mono text-base font-semibold tracking-wide text-slate-900 select-all">
              {password ?? "—"}
            </code>
            <Button variant="outline" onClick={() => void copy()} aria-label="Copy temporary password">
              {copied ? <Check className="size-4 text-emerald-600" aria-hidden /> : <Copy className="size-4" aria-hidden />}
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        </div>
        {target ? (
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs leading-relaxed text-slate-600">
            <p className="font-semibold text-slate-800">Message you can send</p>
            <p className="mt-1">
              Hi {target.name.split(" ")[0]}, your UniSync account ({target.email}) has been set up. Sign in and
              change your password when prompted. Temporary password: <strong>{password}</strong>
            </p>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Detail drawer
// ---------------------------------------------------------------------------

export function UserDetailDrawer({
  userId,
  onClose,
  onEdit,
}: {
  userId: string | null;
  onClose: () => void;
  onEdit: (u: AdminUser) => void;
}) {
  const router = useRouter();
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now] = useState(() => Date.now());
  const open = Boolean(userId);

  useEffect(() => {
    if (!userId) {
      setDetail(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    setDetail(null);
    api<{ user: AdminUserDetail }>(`/users/${userId}`)
      .then((res) => {
        if (active) setDetail(res.user);
      })
      .catch((err: unknown) => {
        if (active) setError(errorMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId]);

  const u = detail;

  return (
    <Modal
      open={open}
      onClose={onClose}
      variant="drawer"
      title={u ? u.fullName : "User details"}
      description={u ? u.email : undefined}
      footer={
        u && userId ? (
          <>
            <Button variant="outline" onClick={onClose}>
              Close
            </Button>
            <Button
              onClick={() => {
                onEdit(u);
              }}
            >
              Edit user
            </Button>
          </>
        ) : (
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        )
      }
    >
      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-28 w-full rounded-xl" />
          <Skeleton className="h-32 w-full rounded-xl" />
        </div>
      ) : error ? (
        <Alert tone="danger" title="Could not load this user">
          {error}
        </Alert>
      ) : !u ? null : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-1.5">
            <RoleBadge role={u.role} />
            {u.isActive ? <Badge tone="emerald">Active</Badge> : <Badge tone="rose">Deactivated</Badge>}
            {u.mustChangePassword ? (
              <Badge tone="amber" icon={ShieldCheck}>
                Must change password
              </Badge>
            ) : null}
            {u.lockedUntil && new Date(u.lockedUntil).getTime() > now ? (
              <Badge tone="rose">Locked until {formatColomboDateTime(u.lockedUntil)}</Badge>
            ) : null}
          </div>

          <dl className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="flex items-center gap-1.5 text-xs text-slate-500">
                <Mail className="size-3.5" aria-hidden /> Email
              </dt>
              <dd className="mt-0.5 font-medium break-all text-slate-800">{u.email}</dd>
            </div>
            <div>
              <dt className="flex items-center gap-1.5 text-xs text-slate-500">
                <UserRound className="size-3.5" aria-hidden /> Full name
              </dt>
              <dd className="mt-0.5 font-medium text-slate-800">{u.fullName}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Contact number</dt>
              <dd className="mt-0.5 text-slate-800">{u.contactNo || "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Registration number</dt>
              <dd className="mt-0.5 text-slate-800">{u.registrationNo || "—"}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Programme</dt>
              <dd className="mt-0.5 text-slate-800">
                {u.programmeCode ? `${u.programmeCode} — ${u.programmeName ?? ""}` : "—"}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Last sign-in</dt>
              <dd className="mt-0.5 text-slate-800">{u.lastLoginAt ? formatColomboDateTime(u.lastLoginAt) : "Never"}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Account created</dt>
              <dd className="mt-0.5 text-slate-800">{formatColomboDateTime(u.createdAt)}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Last updated</dt>
              <dd className="mt-0.5 text-slate-800">{formatColomboDateTime(u.updatedAt)}</dd>
            </div>
          </dl>

          {u.role === "COORDINATOR" ? (
            <section>
              <h3 className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                Coordinated programmes
              </h3>
              {u.coordinatedProgrammes.length === 0 ? (
                <p className="text-sm text-slate-500">
                  Not coordinating any programme yet. Assign programmes from the Coordinators page.
                </p>
              ) : (
                <ul className="flex flex-wrap gap-1.5">
                  {u.coordinatedProgrammes.map((p) => (
                    <li key={p.programmeId}>
                      <Badge tone="violet">
                        {p.programmeCode} — {p.programmeName}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
              <button
                type="button"
                className="mt-2 inline-flex text-xs font-medium text-indigo-600 hover:underline"
                onClick={() => {
                  onClose();
                  router.push("/admin/coordinators");
                }}
              >
                Manage programme coordinators →
              </button>
            </section>
          ) : null}

          {(u.role === "LECTURER" || u.role === "COORDINATOR") && (
            <section>
              <h3 className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                Teaching offerings ({u.teachingOfferings.length})
              </h3>
              {u.teachingOfferings.length === 0 ? (
                <p className="text-sm text-slate-500">Not assigned as a lecturer on any offering yet.</p>
              ) : (
                <ul className="space-y-1.5">
                  {u.teachingOfferings.map((o) => (
                    <li
                      key={o.offeringId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm"
                    >
                      <span className="min-w-0">
                        <span className="font-medium text-slate-900">
                          {o.courseCode} — {o.courseTitle}
                        </span>
                        <span className="block text-xs text-slate-500">Section {o.section}</span>
                      </span>
                      <button
                        type="button"
                        className="text-xs font-medium text-indigo-600 hover:underline"
                        onClick={() => {
                          onClose();
                          router.push(`/admin/offerings/${o.offeringId}`);
                        }}
                      >
                        Open workspace →
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      )}
    </Modal>
  );
}
