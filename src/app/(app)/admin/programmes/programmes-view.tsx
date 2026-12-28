"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  GraduationCap,
  Pencil,
  Plus,
  Power,
  PowerOff,
  UserCog,
  Users,
} from "lucide-react";
import { api, ApiClientError } from "@/lib/api-client";
import { errorMessage, useApi } from "@/lib/client-utils";
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  PageHeader,
  Skeleton,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import type { ProgrammeItem } from "@/types/api";

const CODE_PATTERN = /^[A-Z0-9-]{2,20}$/;

export function ProgrammesView() {
  const toast = useToast();
  const res = useApi<{ data: ProgrammeItem[] }>("/programmes");
  const data = res.data;

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ProgrammeItem | null>(null);
  const [deactivating, setDeactivating] = useState<ProgrammeItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [reactivatingId, setReactivatingId] = useState<string | null>(null);

  async function deactivate() {
    if (!deactivating) return;
    setBusy(true);
    try {
      await api(`/programmes/${deactivating.id}`, { method: "DELETE" });
      toast.success("Programme deactivated", `${deactivating.code} is now inactive. Existing courses and offerings are kept.`);
      setDeactivating(null);
      res.reload();
    } catch (err) {
      setActionError(errorMessage(err));
      setDeactivating(null);
    } finally {
      setBusy(false);
    }
  }

  async function reactivate(p: ProgrammeItem) {
    setReactivatingId(p.id);
    setActionError(null);
    try {
      await api(`/programmes/${p.id}`, { method: "PATCH", body: { isActive: true } });
      toast.success("Programme reactivated", `${p.code} is active again.`);
      res.reload();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setReactivatingId(null);
    }
  }

  const programmes = data?.data ?? [];

  return (
    <div>
      <PageHeader
        title="Programmes"
        icon={GraduationCap}
        description="Degree programmes group courses, students and coordinators. A coordinator sees every offering in the programmes they are assigned to."
        actions={
          <Button
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus className="size-4" aria-hidden /> New programme
          </Button>
        }
      />

      {actionError ? (
        <Alert
          tone="danger"
          className="mb-4"
          action={
            <Button variant="ghost" size="sm" onClick={() => setActionError(null)}>
              Dismiss
            </Button>
          }
        >
          {actionError}
        </Alert>
      ) : null}

      {res.error && !data ? <ErrorState message={res.error.message} onRetry={res.reload} /> : null}

      {!data && res.loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-56 rounded-2xl" />
          ))}
        </div>
      ) : null}

      {data ? (
        <>
          {res.error ? (
            <Alert tone="danger" className="mb-4">
              Could not refresh: {res.error.message}
            </Alert>
          ) : null}
          {programmes.length === 0 ? (
            <EmptyState
              icon={GraduationCap}
              title="No programmes yet"
              description="Create your first programme (for example “BSIT — Bachelor of Science in Information Technology”). Courses, students and offerings all belong to a programme."
              action={
                <Button
                  size="sm"
                  onClick={() => {
                    setEditing(null);
                    setFormOpen(true);
                  }}
                >
                  <Plus className="size-4" aria-hidden /> New programme
                </Button>
              }
            />
          ) : (
            <div
              className={res.loading ? "grid grid-cols-1 gap-4 opacity-60 transition-opacity md:grid-cols-2 xl:grid-cols-3" : "grid grid-cols-1 gap-4 transition-opacity md:grid-cols-2 xl:grid-cols-3"}
              aria-busy={res.loading}
            >
              {programmes.map((p) => (
                <Card key={p.id} className="flex flex-col p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone="indigo">{p.code}</Badge>
                      {p.isActive ? <Badge tone="emerald">Active</Badge> : <Badge tone="slate">Inactive</Badge>}
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setEditing(p);
                          setFormOpen(true);
                        }}
                        aria-label={`Edit ${p.code}`}
                      >
                        <Pencil className="size-3.5" aria-hidden /> Edit
                      </Button>
                    </div>
                  </div>
                  <h2 className="mt-2 text-base leading-snug font-semibold text-slate-900">{p.name}</h2>

                  <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
                    <div className="rounded-lg bg-slate-50 px-2.5 py-2">
                      <dt className="flex items-center gap-1 text-[11px] font-medium tracking-wide text-slate-500 uppercase">
                        <BookOpen className="size-3" aria-hidden /> Courses
                      </dt>
                      <dd className="mt-0.5 font-semibold text-slate-900 tabular-nums">{p.courseCount}</dd>
                    </div>
                    <div className="rounded-lg bg-slate-50 px-2.5 py-2">
                      <dt className="flex items-center gap-1 text-[11px] font-medium tracking-wide text-slate-500 uppercase">
                        <UserCog className="size-3" aria-hidden /> Coordinators
                      </dt>
                      <dd className="mt-0.5 font-semibold text-slate-900 tabular-nums">{p.coordinators.length}</dd>
                    </div>
                  </dl>

                  <div className="mt-3 flex-1">
                    <p className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">Coordinated by</p>
                    {p.coordinators.length === 0 ? (
                      <p className="mt-1 flex items-start gap-1.5 text-xs text-slate-500">
                        <Users className="mt-0.5 size-3.5 shrink-0 text-slate-400" aria-hidden />
                        No coordinator assigned yet.
                      </p>
                    ) : (
                      <ul className="mt-1 flex flex-wrap gap-1.5">
                        {p.coordinators.map((c) => (
                          <li key={c.id}>
                            <Badge tone="violet">{c.fullName}</Badge>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                    <Link
                      href={`/admin/coordinators?programmeId=${p.id}`}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-600 hover:text-indigo-700 hover:underline"
                    >
                      <UserCog className="size-3.5" aria-hidden /> Manage coordinators
                    </Link>
                    {p.isActive ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                        onClick={() => setDeactivating(p)}
                      >
                        <PowerOff className="size-3.5" aria-hidden /> Deactivate
                      </Button>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        loading={reactivatingId === p.id}
                        onClick={() => void reactivate(p)}
                      >
                        <Power className="size-3.5" aria-hidden /> Reactivate
                      </Button>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          )}
        </>
      ) : null}

      <ProgrammeFormDialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editing={editing}
        onSaved={() => {
          setFormOpen(false);
          res.reload();
        }}
      />

      <ConfirmDialog
        open={Boolean(deactivating)}
        onClose={() => !busy && setDeactivating(null)}
        onConfirm={deactivate}
        title="Deactivate this programme?"
        message={
          <>
            <strong>
              {deactivating?.code} — {deactivating?.name}
            </strong>{" "}
            will be hidden from pickers when creating new courses, offerings or users. Existing courses, offerings,
            enrolments and coordinators are kept, and you can reactivate it at any time.
          </>
        }
        confirmLabel="Deactivate programme"
        tone="danger"
        loading={busy}
      />
    </div>
  );
}

function ProgrammeFormDialog({
  open,
  onClose,
  editing,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  editing: ProgrammeItem | null;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCode(editing?.code ?? "");
    setName(editing?.name ?? "");
    setErrors({});
    setFormError(null);
    setSaving(false);
  }, [open, editing]);

  async function submit() {
    setFormError(null);
    const next: Record<string, string> = {};
    const c = code.trim().toUpperCase();
    const n = name.trim();
    if (!c) next.code = "Code is required.";
    else if (!CODE_PATTERN.test(c)) next.code = "Use 2–20 uppercase letters, numbers or hyphens (e.g. BSIT).";
    if (n.length < 2) next.name = "Name must be at least 2 characters.";
    else if (n.length > 150) next.name = "Name must be at most 150 characters.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSaving(true);
    try {
      if (editing) {
        await api(`/programmes/${editing.id}`, { method: "PATCH", body: { code: c, name: n } });
        toast.success("Programme updated", `${c} — ${n}`);
      } else {
        await api("/programmes", { method: "POST", body: { code: c, name: n } });
        toast.success("Programme created", `${c} — ${n}`);
      }
      onSaved();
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

  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose()}
      title={editing ? "Edit programme" : "New programme"}
      description="Programme codes are short uppercase identifiers used across courses, users and reports."
      size="md"
      busy={saving}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={submit} loading={saving}>
            {editing ? "Save changes" : "Create programme"}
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
        <Field
          label="Programme code"
          htmlFor="prog-code"
          error={errors.code ?? undefined}
          hint="2–20 characters: letters, numbers and hyphens. Shown on badges and in CSV imports."
          required
        >
          <Input
            id="prog-code"
            value={code}
            maxLength={20}
            onChange={(e) => {
              setCode(e.target.value.toUpperCase());
              setErrors((p) => ({ ...p, code: "" }));
            }}
            placeholder="e.g. BSIT"
            className="font-mono uppercase"
            aria-invalid={Boolean(errors.code) || undefined}
          />
        </Field>
        <Field label="Programme name" htmlFor="prog-name" error={errors.name ?? undefined} required>
          <Input
            id="prog-name"
            value={name}
            maxLength={150}
            onChange={(e) => {
              setName(e.target.value);
              setErrors((p) => ({ ...p, name: "" }));
            }}
            placeholder="e.g. Bachelor of Science in Information Technology"
            aria-invalid={Boolean(errors.name) || undefined}
          />
        </Field>
        <button type="submit" className="sr-only" tabIndex={-1} aria-hidden>
          {editing ? "Save changes" : "Create programme"}
        </button>
      </form>
    </Modal>
  );
}
