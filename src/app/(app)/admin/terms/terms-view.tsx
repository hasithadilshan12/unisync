"use client";

import { useEffect, useState } from "react";
import {
  CalendarDays,
  CheckCircle2,
  Pencil,
  Plus,
  Power,
} from "lucide-react";
import { api, ApiClientError } from "@/lib/api-client";
import { errorMessage, useApi } from "@/lib/client-utils";
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  PageHeader,
  SectionCard,
  Skeleton,
  Table,
  tdClass,
  thClass,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import type { TermItem } from "@/types/api";

export function TermsView() {
  const toast = useToast();
  const res = useApi<{ data: TermItem[] }>("/terms");
  const data = res.data;

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<TermItem | null>(null);
  const [activating, setActivating] = useState<TermItem | null>(null);
  const [busy, setBusy] = useState(false);

  const terms = data?.data ?? [];
  const activeTerm = terms.find((t) => t.isActive) ?? null;

  async function activate() {
    if (!activating) return;
    setBusy(true);
    try {
      await api(`/terms/${activating.id}/activate`, { method: "POST" });
      toast.success("Active term changed", `${activating.name} is now the active term.`);
      setActivating(null);
      res.reload();
    } catch (err) {
      toast.error("Could not activate term", errorMessage(err));
      setActivating(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="Academic terms"
        icon={CalendarDays}
        description="Every offering, activity and override belongs to a term. Only one term is active at a time: new offerings use it, and lecturers can only change schedules in the active term."
        actions={
          <Button
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            <Plus className="size-4" aria-hidden /> New term
          </Button>
        }
      />

      {res.error && !data ? <ErrorState message={res.error.message} onRetry={res.reload} /> : null}

      {!data && res.loading ? (
        <div className="space-y-3">
          <Skeleton className="h-16 w-full rounded-2xl" />
          <Skeleton className="h-64 w-full rounded-2xl" />
        </div>
      ) : null}

      {data ? (
        <>
          {res.error ? (
            <Alert tone="danger" className="mb-4">
              Could not refresh: {res.error.message}
            </Alert>
          ) : null}

          {activeTerm ? (
            <Alert tone="info" className="mb-4" title={`Active term: ${activeTerm.name}`}>
              {activeTerm.startDate} to {activeTerm.endDate}. Sessions and deadlines must fall inside these dates.
              Changing the active term affects every user immediately.
            </Alert>
          ) : terms.length > 0 ? (
            <Alert tone="warning" className="mb-4" title="No active term">
              Nobody can create new offerings or publish activities until you activate a term.
            </Alert>
          ) : null}

          <SectionCard
            title="All terms"
            description="Newest start date first. Editing dates is allowed, but sessions already scheduled outside the new range are not moved automatically."
            bodyClassName="p-0 sm:p-0"
          >
            {terms.length === 0 ? (
              <div className="p-5">
                <EmptyState
                  icon={CalendarDays}
                  title="No terms yet"
                  description="Create a term with a name and start/end dates, then activate it. The included demo data uses “2026 Semester 1”."
                  action={
                    <Button
                      size="sm"
                      onClick={() => {
                        setEditing(null);
                        setFormOpen(true);
                      }}
                    >
                      <Plus className="size-4" aria-hidden /> New term
                    </Button>
                  }
                />
              </div>
            ) : (
              <div className={res.loading ? "opacity-60 transition-opacity" : "transition-opacity"}>
                <Table>
                  <thead>
                    <tr>
                      <th className={thClass}>Term</th>
                      <th className={thClass}>Starts</th>
                      <th className={thClass}>Ends</th>
                      <th className={thClass}>Offerings</th>
                      <th className={thClass}>Status</th>
                      <th className={thClass}>
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {terms.map((t) => (
                      <tr key={t.id} className={t.isActive ? "bg-success-soft/40" : undefined}>
                        <td className={`${tdClass} font-semibold text-slate-900`}>{t.name}</td>
                        <td className={`${tdClass} tabular-nums`}>{t.startDate}</td>
                        <td className={`${tdClass} tabular-nums`}>{t.endDate}</td>
                        <td className={`${tdClass} tabular-nums`}>{t.offeringCount}</td>
                        <td className={tdClass}>
                          {t.isActive ? (
                            <Badge tone="emerald" icon={CheckCircle2}>
                              Active
                            </Badge>
                          ) : (
                            <Badge tone="slate">Inactive</Badge>
                          )}
                        </td>
                        <td className={`${tdClass} text-right whitespace-nowrap`}>
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setEditing(t);
                                setFormOpen(true);
                              }}
                            >
                              <Pencil className="size-3.5" aria-hidden /> Edit
                            </Button>
                            {!t.isActive ? (
                              <Button variant="outline" size="sm" onClick={() => setActivating(t)}>
                                <Power className="size-3.5" aria-hidden /> Activate
                              </Button>
                            ) : (
                              <span className="px-2 text-xs text-slate-400">In use</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </div>
            )}
          </SectionCard>
        </>
      ) : null}

      <TermFormDialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editing={editing}
        onSaved={() => {
          setFormOpen(false);
          res.reload();
        }}
      />

      <ConfirmDialog
        open={Boolean(activating)}
        onClose={() => !busy && setActivating(null)}
        onConfirm={activate}
        title="Make this the active term?"
        message={
          <>
            <strong>{activating?.name}</strong> ({activating?.startDate} to {activating?.endDate}) will become the
            active term for everyone.
            {activeTerm ? (
              <>
                {" "}
                <strong>{activeTerm.name}</strong> will stop being active: its offerings become view-only for
                lecturers and coordinators (administrators can still change them).
              </>
            ) : null}{" "}
            Calendars, dashboards, workload checks and new offerings will use {activating?.name} straight away.
          </>
        }
        confirmLabel="Activate term"
        tone="success"
        loading={busy}
      />
    </div>
  );
}

function TermFormDialog({
  open,
  onClose,
  editing,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  editing: TermItem | null;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(editing?.name ?? "");
    setStartDate(editing?.startDate ?? "");
    setEndDate(editing?.endDate ?? "");
    setErrors({});
    setFormError(null);
    setSaving(false);
  }, [open, editing]);

  async function submit() {
    setFormError(null);
    const next: Record<string, string> = {};
    const n = name.trim();
    if (n.length < 2) next.name = "Name must be at least 2 characters.";
    else if (n.length > 100) next.name = "Name must be at most 100 characters.";
    if (!startDate) next.startDate = "Choose a start date.";
    if (!endDate) next.endDate = "Choose an end date.";
    else if (startDate && endDate <= startDate) next.endDate = "End date must be after the start date.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSaving(true);
    try {
      if (editing) {
        await api(`/terms/${editing.id}`, {
          method: "PATCH",
          body: { name: n, startDate, endDate },
        });
        toast.success("Term updated", `${n} now runs ${startDate} to ${endDate}.`);
      } else {
        await api("/terms", { method: "POST", body: { name: n, startDate, endDate } });
        toast.success("Term created", `“${n}” is inactive until you activate it.`);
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
      title={editing ? "Edit term" : "New term"}
      description="Term dates are inclusive Asia/Colombo calendar dates. Sessions and deadlines must fall between them."
      size="md"
      busy={saving}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={submit} loading={saving}>
            {editing ? "Save changes" : "Create term"}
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
        <Field label="Term name" htmlFor="term-name" error={errors.name ?? undefined} required>
          <Input
            id="term-name"
            value={name}
            maxLength={100}
            onChange={(e) => {
              setName(e.target.value);
              setErrors((p) => ({ ...p, name: "" }));
            }}
            placeholder="e.g. 2026 Semester 2"
            aria-invalid={Boolean(errors.name) || undefined}
          />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Start date" htmlFor="term-start" error={errors.startDate ?? undefined} required>
            <Input
              id="term-start"
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setErrors((p) => ({ ...p, startDate: "" }));
              }}
              aria-invalid={Boolean(errors.startDate) || undefined}
            />
          </Field>
          <Field label="End date" htmlFor="term-end" error={errors.endDate ?? undefined} required>
            <Input
              id="term-end"
              type="date"
              value={endDate}
              min={startDate || undefined}
              onChange={(e) => {
                setEndDate(e.target.value);
                setErrors((p) => ({ ...p, endDate: "" }));
              }}
              aria-invalid={Boolean(errors.endDate) || undefined}
            />
          </Field>
        </div>
        {editing?.isActive ? (
          <Alert tone="warning">
            This is the active term. Changing its dates immediately affects which sessions and deadlines are
            accepted and how workload windows are calculated.
          </Alert>
        ) : null}
        <button type="submit" className="sr-only" tabIndex={-1} aria-hidden>
          {editing ? "Save changes" : "Create term"}
        </button>
      </form>
    </Modal>
  );
}
