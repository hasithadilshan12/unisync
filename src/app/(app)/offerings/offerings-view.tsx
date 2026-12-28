"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  Plus,
  RotateCcw,
  UserRound,
} from "lucide-react";
import { api, ApiClientError, qs } from "@/lib/api-client";
import { errorMessage, useApi } from "@/lib/client-utils";
import { formatColomboShortDate } from "@/lib/time";
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  Skeleton,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import { cn } from "@/lib/cn";
import type {
  OfferingListItem,
  Paged,
  Role,
  StructureOptionsResponse,
} from "@/types/api";

const PAGE_SIZE = 12;

export function OfferingsView({
  role,
  basePath,
}: {
  role: Role;
  basePath: string;
}) {
  const router = useRouter();
  const isAdmin = role === "ADMIN";

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [programmeId, setProgrammeId] = useState("");
  const [termId, setTermId] = useState("");
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const options = useApi<StructureOptionsResponse>("/structure/options");
  const query = qs({
    q: search || undefined,
    programmeId: programmeId || undefined,
    termId: termId || undefined,
    page,
    pageSize: PAGE_SIZE,
  });
  const res = useApi<Paged<OfferingListItem>>(`/offerings${query}`);
  const data = res.data;

  const filtersActive = Boolean(search || programmeId || termId);
  function clearFilters() {
    setSearchInput("");
    setSearch("");
    setProgrammeId("");
    setTermId("");
    setPage(1);
  }

  const terms = options.data?.terms ?? [];
  const programmes = options.data?.programmes ?? [];

  return (
    <div>
      <PageHeader
        title="Offerings"
        icon={BookOpen}
        description={
          isAdmin
            ? "Course offerings in every term. Open one to manage its lecturers, enrolments, sessions and deadlines."
            : "Offerings assigned to you this term, plus offerings in programmes you coordinate (read-only)."
        }
        actions={
          isAdmin ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="size-4" aria-hidden /> New offering
            </Button>
          ) : undefined
        }
      />

      <Card className="mb-4 p-3.5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
          <Field label="Search" htmlFor="off-search" className="lg:col-span-2">
            <SearchInput
              value={searchInput}
              onChange={setSearchInput}
              placeholder="Course code, title, programme, section or term…"
              ariaLabel="Search offerings"
            />
          </Field>
          <Field label="Programme" htmlFor="off-programme">
            <Select
              id="off-programme"
              value={programmeId}
              onChange={(e) => {
                setProgrammeId(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All programmes</option>
              {programmes.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Term" htmlFor="off-term">
            <Select
              id="off-term"
              value={termId}
              onChange={(e) => {
                setTermId(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All terms</option>
              {terms.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {t.isActive ? " (active)" : ""}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {filtersActive ? (
          <div className="mt-3 flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              <RotateCcw className="size-3.5" aria-hidden /> Clear filters
            </Button>
            <span className="text-xs text-slate-500">
              {data ? `${data.total} offering${data.total === 1 ? "" : "s"} found` : "Filtering…"}
            </span>
          </div>
        ) : null}
      </Card>

      {res.error && !data ? <ErrorState message={res.error.message} onRetry={res.reload} /> : null}

      {!data && res.loading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-52 rounded-2xl" />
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

          {data.data.length === 0 ? (
            <EmptyState
              icon={BookOpen}
              title={
                filtersActive
                  ? "No offerings match these filters"
                  : isAdmin
                    ? "No offerings yet"
                    : "No offerings in your scope yet"
              }
              description={
                filtersActive
                  ? "Try clearing the search or choosing a different programme or term."
                  : isAdmin
                    ? "Create an offering to link a course to a term and assign lecturers. You can then add students and schedule sessions."
                    : "Offerings appear here once an administrator assigns you as a lecturer, or once you coordinate a programme that has offerings."
              }
              action={
                filtersActive ? (
                  <Button variant="outline" size="sm" onClick={clearFilters}>
                    Clear filters
                  </Button>
                ) : isAdmin ? (
                  <Button size="sm" onClick={() => setCreateOpen(true)}>
                    <Plus className="size-4" aria-hidden /> New offering
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <div
                className={cn(
                  "grid grid-cols-1 gap-4 transition-opacity md:grid-cols-2 xl:grid-cols-3",
                  res.loading && "opacity-60",
                )}
                aria-busy={res.loading}
              >
                {data.data.map((o) => (
                  <OfferingCard key={o.id} offering={o} basePath={basePath} />
                ))}
              </div>
              <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} />
            </>
          )}
        </>
      ) : null}

      {isAdmin ? (
        <CreateOfferingDialog
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          options={options.data}
          onCreated={(id) => {
            setCreateOpen(false);
            toastAndGo(router, basePath, id);
          }}
        />
      ) : null}
    </div>
  );
}

function toastAndGo(router: ReturnType<typeof useRouter>, basePath: string, id: string) {
  router.push(`${basePath}/${id}`);
}

function OfferingCard({ offering, basePath }: { offering: OfferingListItem; basePath: string }) {
  const router = useRouter();
  const readOnly = offering.isCoordinatorScoped && !offering.isLecturer;
  return (
    <Card className="flex flex-col p-4 transition hover:border-indigo-200 hover:shadow-md">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="indigo">{offering.courseCode}</Badge>
            {offering.termIsActive ? (
              <Badge tone="emerald">Active term</Badge>
            ) : (
              <Badge tone="slate">{offering.termName}</Badge>
            )}
            {readOnly ? (
              <Badge tone="amber">View only</Badge>
            ) : offering.isLecturer ? (
              <Badge tone="sky">Lecturer</Badge>
            ) : null}
          </div>
          <h2 className="mt-2 line-clamp-2 text-base leading-snug font-semibold text-slate-900">
            {offering.courseTitle}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {offering.programmeCode} · Section {offering.section} ·{" "}
            {offering.termIsActive ? offering.termName : `${offering.termName} (archived)`}
          </p>
        </div>
      </div>

      <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
        <CalendarDays className="size-3.5 text-slate-400" aria-hidden />
        {formatColomboShortDate(`${offering.termStartDate}T00:00:00+05:30`)} –{" "}
        {formatColomboShortDate(`${offering.termEndDate}T00:00:00+05:30`)}
      </p>

      <div className="mt-3 grid grid-cols-4 gap-1.5 text-center">
        <MiniStat label="Students" value={offering.counts.students} />
        <MiniStat label="Published" value={offering.counts.PUBLISHED} tone="emerald" />
        <MiniStat label="Drafts" value={offering.counts.DRAFT} tone="amber" />
        <MiniStat label="Cancelled" value={offering.counts.CANCELLED} tone="slate" />
      </div>

      <div className="mt-3 flex items-start gap-1.5 text-xs text-slate-600">
        <UserRound className="mt-0.5 size-3.5 shrink-0 text-slate-400" aria-hidden />
        <span className="line-clamp-2">
          {offering.lecturers.length === 0
            ? "No lecturer assigned yet"
            : offering.lecturers.map((l) => l.fullName).join(", ")}
        </span>
      </div>

      <div className="mt-4 flex items-center justify-end border-t border-slate-100 pt-3">
        <Button size="sm" variant="outline" onClick={() => router.push(`${basePath}/${offering.id}`)}>
          Open workspace <ArrowRight className="size-3.5" aria-hidden />
        </Button>
      </div>
    </Card>
  );
}

function MiniStat({
  label,
  value,
  tone = "slate",
}: {
  label: string;
  value: number;
  tone?: "slate" | "emerald" | "amber";
}) {
  const toneClass =
    tone === "emerald"
      ? "text-emerald-700"
      : tone === "amber"
        ? "text-amber-700"
        : "text-slate-800";
  return (
    <div className="rounded-lg bg-slate-50 px-1 py-1.5">
      <p className={cn("text-sm font-semibold tabular-nums", toneClass)}>{value}</p>
      <p className="text-[10px] font-medium tracking-wide text-slate-400 uppercase">{label}</p>
    </div>
  );
}

function CreateOfferingDialog({
  open,
  onClose,
  options,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  options: StructureOptionsResponse | null;
  onCreated: (id: string) => void;
}) {
  const toast = useToast();
  const [courseId, setCourseId] = useState("");
  const [termId, setTermId] = useState("");
  const [section, setSection] = useState("Main");
  const [lecturerIds, setLecturerIds] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCourseId("");
    setTermId(options?.activeTermId ?? "");
    setSection("Main");
    setLecturerIds([]);
    setErrors({});
    setFormError(null);
    setSaving(false);
  }, [open, options?.activeTermId]);

  const coursesByProgramme = useMemo(() => {
    const list = (options?.courses ?? []).filter((c) => c.isActive);
    const groups = new Map<string, { label: string; items: typeof list }>();
    const programmes = options?.programmes ?? [];
    for (const c of list) {
      const p = programmes.find((pr) => pr.id === c.programmeId);
      const key = c.programmeId;
      if (!groups.has(key)) groups.set(key, { label: p ? `${p.code} — ${p.name}` : "Other", items: [] });
      groups.get(key)!.items.push(c);
    }
    return [...groups.entries()].sort((a, b) => a[1].label.localeCompare(b[1].label));
  }, [options]);

  const lecturers = options?.lecturers ?? [];

  function toggleLecturer(id: string) {
    setLecturerIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function submit() {
    setFormError(null);
    const next: Record<string, string[]> = {};
    if (!courseId) next.courseId = ["Choose a course."];
    if (!termId) next.termId = ["Choose a term."];
    if (!section.trim()) next.section = ["Section label is required."];
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setSaving(true);
    try {
      const result = await api<{ offering: { id: string } }>("/offerings", {
        method: "POST",
        body: {
          courseId,
          termId,
          section: section.trim(),
          lecturerIds,
        },
      });
      toast.success("Offering created", "Add lecturers, students and activities in the workspace.");
      onCreated(result.offering.id);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrors(err.fieldErrors ?? {});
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
      onClose={onClose}
      title="New offering"
      description="An offering places a course in a term with a section label. Students enrol in offerings and lecturers schedule its activities."
      size="lg"
      busy={saving}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={submit} loading={saving} disabled={!options}>
            Create offering
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {formError ? <Alert tone="danger">{formError}</Alert> : null}
        {!options ? (
          <p className="text-sm text-slate-500">Loading courses and terms…</p>
        ) : (
          <>
            <Field label="Course" htmlFor="new-off-course" error={errors.courseId?.[0]} required>
              <Select
                id="new-off-course"
                value={courseId}
                onChange={(e) => setCourseId(e.target.value)}
                aria-invalid={Boolean(errors.courseId) || undefined}
              >
                <option value="">Select a course…</option>
                {coursesByProgramme.map(([programmeId, group]) => (
                  <optgroup key={programmeId} label={group.label}>
                    {group.items.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.title}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            </Field>
            {options.courses.length === 0 ? (
              <Alert tone="info">
                No active courses exist yet. Create courses first.
              </Alert>
            ) : null}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Term" htmlFor="new-off-term" error={errors.termId?.[0]} required>
                <Select
                  id="new-off-term"
                  value={termId}
                  onChange={(e) => setTermId(e.target.value)}
                  aria-invalid={Boolean(errors.termId) || undefined}
                >
                  <option value="">Select a term…</option>
                  {options.terms.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                      {t.isActive ? " (active)" : ""}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="Section"
                htmlFor="new-off-section"
                error={errors.section?.[0]}
                hint="e.g. Main, Lab Group A, Batch 2"
                required
              >
                <Input
                  id="new-off-section"
                  value={section}
                  onChange={(e) => setSection(e.target.value)}
                  maxLength={40}
                  aria-invalid={Boolean(errors.section) || undefined}
                />
              </Field>
            </div>
            <Field
              label="Lecturers (optional)"
              error={errors.lecturerIds?.[0]}
              hint="Only active lecturers and coordinators can be assigned. You can change this later."
            >
              {lecturers.length === 0 ? (
                <p className="text-sm text-slate-500">No active lecturers available yet.</p>
              ) : (
                <div className="thin-scroll grid grid-cols-1 max-h-48 gap-1.5 overflow-y-auto rounded-xl border border-slate-200 p-2 sm:grid-cols-2">
                  {lecturers.map((l) => (
                    <Checkbox
                      key={l.id}
                      label={
                        <span>
                          {l.fullName} <span className="text-xs text-slate-400">({l.roleLabel})</span>
                        </span>
                      }
                      checked={lecturerIds.includes(l.id)}
                      onChange={() => toggleLecturer(l.id)}
                    />
                  ))}
                </div>
              )}
            </Field>
          </>
        )}
      </div>
    </Modal>
  );
}
