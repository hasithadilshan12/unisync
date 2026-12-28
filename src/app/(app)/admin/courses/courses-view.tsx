"use client";

import { useEffect, useState } from "react";
import {
  BookOpen,
  Pencil,
  Plus,
  Power,
  PowerOff,
  RotateCcw,
} from "lucide-react";
import { api, ApiClientError, qs } from "@/lib/api-client";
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
  SearchInput,
  Select,
  Skeleton,
  Table,
  tdClass,
  thClass,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import type { CourseItem, ProgrammeItem } from "@/types/api";

const CODE_PATTERN = /^[A-Z0-9-]{2,20}$/;

export function CoursesView() {
  const toast = useToast();
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [programmeId, setProgrammeId] = useState("");

  useEffect(() => {
    const t = window.setTimeout(() => setSearch(searchInput.trim()), 350);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const programmesRes = useApi<{ data: ProgrammeItem[] }>("/programmes");
  const res = useApi<{ data: CourseItem[] }>(
    `/courses${qs({ programmeId: programmeId || undefined, q: search || undefined })}`,
  );
  const data = res.data;

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CourseItem | null>(null);
  const [deactivating, setDeactivating] = useState<CourseItem | null>(null);
  const [busy, setBusy] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const courses = data?.data ?? [];
  const programmes = programmesRes.data?.data ?? [];
  const hasFilters = Boolean(search || programmeId);

  async function deactivate() {
    if (!deactivating) return;
    setBusy(true);
    try {
      await api(`/courses/${deactivating.id}`, { method: "PATCH", body: { isActive: false } });
      toast.success("Course deactivated", `${deactivating.code} is hidden when creating new offerings.`);
      setDeactivating(null);
      res.reload();
    } catch (err) {
      setActionError(errorMessage(err));
      setDeactivating(null);
    } finally {
      setBusy(false);
    }
  }

  async function reactivate(c: CourseItem) {
    setTogglingId(c.id);
    setActionError(null);
    try {
      await api(`/courses/${c.id}`, { method: "PATCH", body: { isActive: true } });
      toast.success("Course reactivated", `${c.code} is available again.`);
      res.reload();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setTogglingId(null);
    }
  }

  return (
    <div>
      <PageHeader
        title="Courses"
        icon={BookOpen}
        description="Courses are catalogue entries owned by a programme (code, title, credits). An offering places a course in a term. Students are enrolled in offerings."
        actions={
          <Button
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
            disabled={programmes.length === 0}
          >
            <Plus className="size-4" aria-hidden /> New course
          </Button>
        }
      />

      {programmesRes.data && programmes.length === 0 ? (
        <Alert tone="warning" className="mb-4" title="Create a programme first">
          Every course belongs to a programme. Go to{" "}
          <a href="/admin/programmes" className="font-semibold underline">
            Programmes
          </a>{" "}
          and add one before creating courses.
        </Alert>
      ) : null}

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

      <Card className="mb-4 p-3.5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
          <Field label="Search" htmlFor="course-search" className="lg:col-span-2">
            <SearchInput
              value={searchInput}
              onChange={setSearchInput}
              placeholder="Search by course code or title…"
              ariaLabel="Search courses"
            />
          </Field>
          <Field label="Programme" htmlFor="course-programme">
            <Select
              id="course-programme"
              value={programmeId}
              onChange={(e) => setProgrammeId(e.target.value)}
            >
              <option value="">All programmes</option>
              {programmes.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                  {p.isActive ? "" : " (inactive)"}
                </option>
              ))}
            </Select>
          </Field>
          {hasFilters ? (
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearchInput("");
                  setSearch("");
                  setProgrammeId("");
                }}
              >
                <RotateCcw className="size-3.5" aria-hidden /> Clear filters
              </Button>
              {data ? <span className="text-xs text-slate-500">{data.data.length} found</span> : null}
            </div>
          ) : null}
        </div>
      </Card>

      {res.error && !data ? <ErrorState message={res.error.message} onRetry={res.reload} /> : null}

      {!data && res.loading ? (
        <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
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
          {courses.length === 0 ? (
            <EmptyState
              icon={BookOpen}
              title={hasFilters ? "No courses match these filters" : "No courses yet"}
              description={
                hasFilters
                  ? "Try a different search or programme, or clear the filters."
                  : programmes.length === 0
                    ? "Create a programme first, then add its courses here."
                    : "Add the courses your programmes offer. Each course needs a unique code, a title and a credit value."
              }
              action={
                hasFilters ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setSearchInput("");
                      setSearch("");
                      setProgrammeId("");
                    }}
                  >
                    Clear filters
                  </Button>
                ) : programmes.length > 0 ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      setEditing(null);
                      setFormOpen(true);
                    }}
                  >
                    <Plus className="size-4" aria-hidden /> New course
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <Card className={res.loading ? "overflow-hidden opacity-60 transition-opacity" : "overflow-hidden transition-opacity"}>
              <Table>
                <thead>
                  <tr>
                    <th className={thClass}>Code</th>
                    <th className={thClass}>Title</th>
                    <th className={thClass}>Programme</th>
                    <th className={thClass}>Credits</th>
                    <th className={thClass}>Offerings</th>
                    <th className={thClass}>Status</th>
                    <th className={thClass}>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {courses.map((c) => (
                    <tr key={c.id}>
                      <td className={`${tdClass} font-mono text-xs font-semibold whitespace-nowrap text-indigo-700`}>
                        {c.code}
                      </td>
                      <td className={`${tdClass} min-w-48 font-medium text-slate-900`}>{c.title}</td>
                      <td className={tdClass}>
                        <Badge tone="outline">{c.programmeCode}</Badge>
                      </td>
                      <td className={`${tdClass} tabular-nums`}>{c.credits}</td>
                      <td className={`${tdClass} tabular-nums`}>{c.offeringCount}</td>
                      <td className={tdClass}>
                        {c.isActive ? <Badge tone="emerald">Active</Badge> : <Badge tone="slate">Inactive</Badge>}
                      </td>
                      <td className={`${tdClass} text-right whitespace-nowrap`}>
                        <div className="inline-flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setEditing(c);
                              setFormOpen(true);
                            }}
                          >
                            <Pencil className="size-3.5" aria-hidden /> Edit
                          </Button>
                          {c.isActive ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                              onClick={() => setDeactivating(c)}
                            >
                              <PowerOff className="size-3.5" aria-hidden /> Deactivate
                            </Button>
                          ) : (
                            <Button
                              variant="outline"
                              size="sm"
                              loading={togglingId === c.id}
                              onClick={() => void reactivate(c)}
                            >
                              <Power className="size-3.5" aria-hidden /> Reactivate
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          )}
        </>
      ) : null}

      <CourseFormDialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editing={editing}
        programmes={programmes}
        onSaved={() => {
          setFormOpen(false);
          res.reload();
        }}
      />

      <ConfirmDialog
        open={Boolean(deactivating)}
        onClose={() => !busy && setDeactivating(null)}
        onConfirm={deactivate}
        title="Deactivate this course?"
        message={
          <>
            <strong>
              {deactivating?.code} — {deactivating?.title}
            </strong>{" "}
            will no longer be offered when creating new offerings. Existing offerings, activities, timetables and
            history are untouched, and you can reactivate it at any time.
          </>
        }
        confirmLabel="Deactivate course"
        tone="danger"
        loading={busy}
      />
    </div>
  );
}

function CourseFormDialog({
  open,
  onClose,
  editing,
  programmes,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  editing: CourseItem | null;
  programmes: ProgrammeItem[];
  onSaved: () => void;
}) {
  const toast = useToast();
  const [programmeId, setProgrammeId] = useState("");
  const [code, setCode] = useState("");
  const [title, setTitle] = useState("");
  const [credits, setCredits] = useState("3");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setProgrammeId(editing?.programmeId ?? "");
    setCode(editing?.code ?? "");
    setTitle(editing?.title ?? "");
    setCredits(editing ? String(editing.credits) : "3");
    setErrors({});
    setFormError(null);
    setSaving(false);
  }, [open, editing]);

  async function submit() {
    setFormError(null);
    const next: Record<string, string> = {};
    const c = code.trim().toUpperCase();
    const t = title.trim();
    const cr = Number(credits);
    if (!programmeId) next.programmeId = "Select a programme.";
    if (!c) next.code = "Code is required.";
    else if (!CODE_PATTERN.test(c)) next.code = "Use 2–20 uppercase letters, numbers or hyphens (e.g. IT2010).";
    if (t.length < 2) next.title = "Title must be at least 2 characters.";
    else if (t.length > 200) next.title = "Title must be at most 200 characters.";
    if (!Number.isInteger(cr) || cr < 0 || cr > 60) next.credits = "Credits must be a whole number between 0 and 60.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSaving(true);
    try {
      if (editing) {
        await api(`/courses/${editing.id}`, {
          method: "PATCH",
          body: { programmeId, code: c, title: t, credits: cr },
        });
        toast.success("Course updated", `${c} — ${t}`);
      } else {
        await api("/courses", { method: "POST", body: { programmeId, code: c, title: t, credits: cr } });
        toast.success("Course created", `${c} — ${t}. Create an offering to schedule it in a term.`);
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
      title={editing ? "Edit course" : "New course"}
      description="Course codes are unique across the whole system and appear on timetables and reports."
      size="md"
      busy={saving}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={submit} loading={saving}>
            {editing ? "Save changes" : "Create course"}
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
        <Field label="Programme" htmlFor="course-form-programme" error={errors.programmeId ?? undefined} required>
          <Select
            id="course-form-programme"
            value={programmeId}
            onChange={(e) => {
              setProgrammeId(e.target.value);
              setErrors((p) => ({ ...p, programmeId: "" }));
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
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_2fr]">
          <Field label="Course code" htmlFor="course-code" error={errors.code ?? undefined} required>
            <Input
              id="course-code"
              value={code}
              maxLength={20}
              onChange={(e) => {
                setCode(e.target.value.toUpperCase());
                setErrors((p) => ({ ...p, code: "" }));
              }}
              placeholder="e.g. IT2040"
              className="font-mono uppercase"
              aria-invalid={Boolean(errors.code) || undefined}
            />
          </Field>
          <Field label="Title" htmlFor="course-title" error={errors.title ?? undefined} required>
            <Input
              id="course-title"
              value={title}
              maxLength={200}
              onChange={(e) => {
                setTitle(e.target.value);
                setErrors((p) => ({ ...p, title: "" }));
              }}
              placeholder="e.g. Database Systems"
              aria-invalid={Boolean(errors.title) || undefined}
            />
          </Field>
        </div>
        <Field
          label="Credits"
          htmlFor="course-credits"
          error={errors.credits ?? undefined}
          hint="Shown on offerings to help staff judge student load. Does not affect workload calculations."
          className="sm:max-w-40"
        >
          <Input
            id="course-credits"
            type="number"
            min={0}
            max={60}
            step={1}
            value={credits}
            onChange={(e) => {
              setCredits(e.target.value);
              setErrors((p) => ({ ...p, credits: "" }));
            }}
            aria-invalid={Boolean(errors.credits) || undefined}
          />
        </Field>
        <button type="submit" className="sr-only" tabIndex={-1} aria-hidden>
          {editing ? "Save changes" : "Create course"}
        </button>
      </form>
    </Modal>
  );
}
