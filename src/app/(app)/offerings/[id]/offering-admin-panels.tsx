"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Pencil,
  Plus,
  Search,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { api, ApiClientError, qs } from "@/lib/api-client";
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
  Pagination,
  SearchInput,
  Select,
  Skeleton,
  Table,
  tdClass,
  thClass,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import type {
  AdminUser,
  OfferingEnrolmentsResponse,
  OfferingLecturer,
  Paged,
  StructureOptionsResponse,
} from "@/types/api";

// ---------------------------------------------------------------------------
// Section label editor (admin)
// ---------------------------------------------------------------------------

export function SectionEditor({
  offeringId,
  section,
  onChanged,
}: {
  offeringId: string;
  section: string;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(section);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editing) setValue(section);
  }, [section, editing]);

  async function save() {
    const trimmed = value.trim();
    setFormError(null);
    if (!trimmed) {
      setError("Section label is required.");
      return;
    }
    if (trimmed.length > 40) {
      setError("Section label must be at most 40 characters.");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await api(`/offerings/${offeringId}`, { method: "PATCH", body: { section: trimmed } });
      toast.success("Section updated", `This offering is now labelled “${trimmed}”.`);
      setEditing(false);
      onChanged();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.fieldErrors?.section?.[0] ?? null);
        setFormError(err.message);
      } else {
        setFormError(errorMessage(err));
      }
    } finally {
      setSaving(false);
    }
  }

  if (!editing) {
    return (
      <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
        <Pencil className="size-3.5" aria-hidden /> Edit section
      </Button>
    );
  }

  return (
    <Modal
      open
      onClose={() => !saving && setEditing(false)}
      title="Edit section label"
      description="Sections distinguish parallel offerings of the same course in the same term (e.g. Main, Lab Group A, Batch 2)."
      size="sm"
      busy={saving}
      footer={
        <>
          <Button variant="outline" onClick={() => setEditing(false)} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={save} loading={saving}>
            Save section
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {formError ? <Alert tone="danger">{formError}</Alert> : null}
        <Field label="Section label" htmlFor="edit-section" error={error ?? undefined} required>
          <Input
            id="edit-section"
            value={value}
            maxLength={40}
            onChange={(e) => {
              setValue(e.target.value);
              setError(null);
            }}
            aria-invalid={Boolean(error) || undefined}
          />
        </Field>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Lecturers panel (admin)
// ---------------------------------------------------------------------------

export function LecturersPanel({
  offeringId,
  lecturers,
  onChanged,
}: {
  offeringId: string;
  lecturers: OfferingLecturer[];
  onChanged: () => void;
}) {
  const toast = useToast();
  const options = useApi<StructureOptionsResponse>("/structure/options");
  const [selected, setSelected] = useState("");
  const [adding, setAdding] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<OfferingLecturer | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  const currentIds = useMemo(() => new Set(lecturers.map((l) => l.id)), [lecturers]);
  const available = (options.data?.lecturers ?? []).filter((l) => !currentIds.has(l.id));

  async function add() {
    if (!selected) {
      setFormError("Choose a lecturer to assign.");
      return;
    }
    setAdding(true);
    setFormError(null);
    try {
      await api(`/offerings/${offeringId}/lecturers`, {
        method: "POST",
        body: { lecturerId: selected },
      });
      toast.success("Lecturer assigned", "They can now manage activities for this offering.");
      setSelected("");
      onChanged();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setAdding(false);
    }
  }

  async function remove() {
    if (!removing) return;
    setRemoveBusy(true);
    setRemoveError(null);
    try {
      await api(`/offerings/${offeringId}/lecturers${qs({ lecturerId: removing.id })}`, {
        method: "DELETE",
      });
      toast.success("Lecturer removed", `${removing.fullName} can no longer manage this offering.`);
      setRemoving(null);
      onChanged();
    } catch (err) {
      setRemoveError(errorMessage(err));
    } finally {
      setRemoveBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      {lecturers.length === 0 ? (
        <p className="text-sm text-slate-500">
          No lecturers are assigned. Without a lecturer, only administrators can create or change activities.
        </p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          {lecturers.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900">
                  {l.fullName}{" "}
                  {l.role === "COORDINATOR" ? (
                    <Badge tone="violet" className="ml-1 align-middle">
                      Coordinator
                    </Badge>
                  ) : null}
                </p>
                <p className="truncate text-xs text-slate-500">{l.email}</p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                onClick={() => {
                  setRemoveError(null);
                  setRemoving(l);
                }}
              >
                <UserMinus className="size-3.5" aria-hidden /> Remove
              </Button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <Field label="Assign a lecturer" htmlFor="add-lecturer" className="flex-1" error={formError ?? undefined}>
          <Select
            id="add-lecturer"
            value={selected}
            onChange={(e) => {
              setSelected(e.target.value);
              setFormError(null);
            }}
            disabled={!options.data}
          >
            <option value="">
              {options.data
                ? available.length === 0
                  ? "All active lecturers are already assigned"
                  : "Choose an active lecturer or coordinator…"
                : "Loading lecturers…"}
            </option>
            {available.map((l) => (
              <option key={l.id} value={l.id}>
                {l.fullName} — {l.email} ({l.roleLabel})
              </option>
            ))}
          </Select>
        </Field>
        <Button variant="outline" onClick={add} loading={adding} disabled={!selected}>
          <UserPlus className="size-4" aria-hidden /> Assign
        </Button>
      </div>
      <p className="text-xs text-slate-500">
        Only active lecturer and coordinator accounts can be assigned. Change a user&apos;s role under Users if
        they are missing.
      </p>

      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => !removeBusy && setRemoving(null)}
        onConfirm={remove}
        title="Remove this lecturer?"
        message={
          <>
            <strong>{removing?.fullName}</strong> will lose access to this offering. Activities they conduct
            stay on the timetable. Remove them from public listings only if the assignment is wrong.
            {removeError ? (
              <span className="mt-2 block rounded-lg bg-rose-50 px-2.5 py-2 text-xs font-medium text-rose-700">
                {removeError}
              </span>
            ) : null}
          </>
        }
        confirmLabel="Remove lecturer"
        tone="danger"
        loading={removeBusy}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Enrolments panel (admin)
// ---------------------------------------------------------------------------

const ENROL_PAGE_SIZE = 10;

export function EnrolmentsPanel({
  offeringId,
  onChanged,
}: {
  offeringId: string;
  onChanged: () => void;
}) {
  const toast = useToast();
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [addOpen, setAddOpen] = useState(false);
  const [removing, setRemoving] = useState<OfferingEnrolmentsResponse["data"][number] | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const res = useApi<OfferingEnrolmentsResponse>(
    `/offerings/${offeringId}/enrollments${qs({ q: search || undefined, page, pageSize: ENROL_PAGE_SIZE })}`,
  );
  const data = res.data;

  async function remove() {
    if (!removing) return;
    setRemoveBusy(true);
    setRemoveError(null);
    try {
      await api(`/offerings/${offeringId}/enrollments${qs({ studentId: removing.studentId })}`, {
        method: "DELETE",
      });
      toast.success("Student unenrolled", `${removing.fullName} was removed from this offering.`);
      setRemoving(null);
      res.reload();
      onChanged();
    } catch (err) {
      setRemoveError(errorMessage(err));
    } finally {
      setRemoveBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <SearchInput
          value={searchInput}
          onChange={setSearchInput}
          placeholder="Search by name, email or registration number…"
          ariaLabel="Search enrolled students"
          className="sm:max-w-sm"
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => setAddOpen(true)}>
            <Plus className="size-3.5" aria-hidden /> Add students
          </Button>
        </div>
      </div>
      <p className="text-xs text-slate-500">
        Enrolled students receive notifications for published activities and are counted in clash and workload
        checks. Enrolling many students at once? Use the{" "}
        <a href="/admin/import" className="font-medium text-indigo-600 hover:underline">
          enrolment CSV import
        </a>
        .
      </p>

      {res.error && !data ? <ErrorState message={res.error.message} onRetry={res.reload} /> : null}

      {!data && res.loading ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-11 w-full" />
          ))}
        </div>
      ) : null}

      {data ? (
        <>
          {res.error ? <Alert tone="danger">Could not refresh: {res.error.message}</Alert> : null}
          {data.data.length === 0 ? (
            <EmptyState
              icon={Users}
              title={search ? "No enrolled students match this search" : "No students enrolled yet"}
              description={
                search
                  ? "Try a different name, email or registration number."
                  : "Add students one by one or import an enrolment CSV. Clash detection and workload warnings only consider enrolled students."
              }
              action={
                search ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setSearchInput("");
                      setSearch("");
                    }}
                  >
                    Clear search
                  </Button>
                ) : (
                  <Button size="sm" onClick={() => setAddOpen(true)}>
                    <Plus className="size-3.5" aria-hidden /> Add students
                  </Button>
                )
              }
            />
          ) : (
            <div className={res.loading ? "opacity-60 transition-opacity" : undefined} aria-busy={res.loading}>
              <Table>
                <thead>
                  <tr>
                    <th className={thClass}>Student</th>
                    <th className={thClass}>Registration</th>
                    <th className={thClass}>Email</th>
                    <th className={thClass}>Status</th>
                    <th className={thClass}>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.data.map((s) => (
                    <tr key={s.studentId}>
                      <td className={`${tdClass} font-medium text-slate-900`}>{s.fullName}</td>
                      <td className={`${tdClass} tabular-nums`}>{s.registrationNo ?? "—"}</td>
                      <td className={`${tdClass} text-xs`}>{s.email}</td>
                      <td className={tdClass}>
                        {s.isActive ? <Badge tone="emerald">Active</Badge> : <Badge tone="slate">Inactive</Badge>}
                      </td>
                      <td className={`${tdClass} text-right`}>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                          onClick={() => {
                            setRemoveError(null);
                            setRemoving(s);
                          }}
                        >
                          <X className="size-3.5" aria-hidden /> Unenroll
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
              <Pagination
                page={page}
                pageSize={ENROL_PAGE_SIZE}
                total={data.total}
                onPage={setPage}
              />
            </div>
          )}
        </>
      ) : null}

      <AddStudentsDialog
        open={addOpen}
        offeringId={offeringId}
        onClose={() => setAddOpen(false)}
        onAdded={() => {
          setAddOpen(false);
          res.reload();
          onChanged();
        }}
      />

      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => !removeBusy && setRemoving(null)}
        onConfirm={remove}
        title="Unenroll this student?"
        message={
          <>
            <strong>{removing?.fullName}</strong>
            {removing?.registrationNo ? ` (${removing.registrationNo})` : ""} will no longer see this
            offering&apos;s activities on their calendar, workload or notifications. Their past submissions are
            not affected.
            {removeError ? (
              <span className="mt-2 block rounded-lg bg-rose-50 px-2.5 py-2 text-xs font-medium text-rose-700">
                {removeError}
              </span>
            ) : null}
          </>
        }
        confirmLabel="Unenroll student"
        tone="danger"
        loading={removeBusy}
      />
    </div>
  );
}

function AddStudentsDialog({
  open,
  offeringId,
  onClose,
  onAdded,
}: {
  open: boolean;
  offeringId: string;
  onClose: () => void;
  onAdded: () => void;
}) {
  const toast = useToast();
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSearchInput("");
    setSearch("");
    setSelected([]);
    setError(null);
    setSaving(false);
  }, [open]);

  useEffect(() => {
    const t = window.setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const studentsRes = useApi<Paged<AdminUser>>(
    open
      ? `/users${qs({ role: "STUDENT", isActive: "true", q: search || undefined, page: 1, pageSize: 25 })}`
      : null,
  );

  const students = studentsRes.data?.data ?? [];

  function toggle(id: string) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function submit() {
    if (selected.length === 0) {
      setError("Select at least one student.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const result = await api<{ added: number; skipped: number; totalRequested: number }>(
        `/offerings/${offeringId}/enrollments`,
        { method: "POST", body: { studentIds: selected } },
      );
      toast.success(
        "Students enrolled",
        `${result.added} added${result.skipped > 0 ? `, ${result.skipped} already enrolled` : ""}.`,
      );
      onAdded();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose()}
      title="Add students to this offering"
      description="Only active student accounts are listed. Hold Ctrl/Cmd to select several, or tick the boxes below."
      size="lg"
      busy={saving}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={submit} loading={saving} disabled={selected.length === 0}>
            Enroll {selected.length > 0 ? `${selected.length} student${selected.length === 1 ? "" : "s"}` : "students"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <SearchInput
          value={searchInput}
          onChange={setSearchInput}
          placeholder="Search students by name, email or registration number…"
          ariaLabel="Search students to add"
        />
        {studentsRes.error && !studentsRes.data ? (
          <ErrorState message={studentsRes.error.message} onRetry={studentsRes.reload} />
        ) : null}
        {!studentsRes.data && studentsRes.loading ? (
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-12 w-full" />
            ))}
          </div>
        ) : null}
        {studentsRes.data ? (
          studentsRes.data.data.length === 0 ? (
            <EmptyState
              icon={Search}
              title="No active students found"
              description={
                search
                  ? "No active student matches that search. Check the spelling or create the account under Users."
                  : "There are no active student accounts yet. Create them under Users or import the students CSV."
              }
            />
          ) : (
            <div className="thin-scroll max-h-72 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 p-2">
              {students.map((s) => (
                <label
                  key={s.id}
                  className="flex cursor-pointer items-start gap-2.5 rounded-lg px-2 py-2 hover:bg-slate-50"
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 rounded border-slate-300 accent-indigo-600"
                    checked={selected.includes(s.id)}
                    onChange={() => toggle(s.id)}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-slate-900">{s.fullName}</span>
                    <span className="block truncate text-xs text-slate-500">
                      {s.registrationNo ? `${s.registrationNo} · ` : ""}
                      {s.email}
                      {s.programmeCode ? ` · ${s.programmeCode}` : ""}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          )
        ) : null}
        {selected.length > 0 ? (
          <p className="text-xs text-slate-500">
            {selected.length} selected. Already-enrolled students are skipped automatically.
          </p>
        ) : null}
        <p className="text-xs text-slate-500">
          Tip: to enrol a whole batch from a spreadsheet, use the{" "}
          <a href="/admin/import" className="font-medium text-indigo-600 hover:underline">
            enrolment CSV import
          </a>{" "}
          instead.
        </p>
      </div>
    </Modal>
  );
}
