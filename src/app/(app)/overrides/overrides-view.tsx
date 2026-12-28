"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowLeftRight,
  Download,
  FileText,
  Filter,
  Gauge,
  ShieldAlert,
  TriangleAlert,
  UserRound,
} from "lucide-react";
import { qs } from "@/lib/api-client";
import { useApi } from "@/lib/client-utils";
import { ROLE_LABELS } from "@/lib/constants";
import {
  formatColomboDateRange,
  formatColomboDateTime,
} from "@/lib/time";
import {
  ActivityStatusBadge,
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  PageHeader,
  Pagination,
  Select,
  Skeleton,
  StatCard,
  Tabs,
} from "@/components/ui";
import { cn } from "@/lib/cn";
import type {
  OverrideActivityInfo,
  OverrideItem,
  OverridesResponse,
  Paged,
  ProgrammeItem,
  Role,
  TermItem,
} from "@/types/api";

const PAGE_SIZE = 10;

function activityWhen(a: OverrideActivityInfo): string {
  if (a.schedulingKind === "DEADLINE") {
    return `Due ${a.dueAt ? formatColomboDateTime(a.dueAt) : "—"}${
      a.estimatedHours !== null ? ` · ${a.estimatedHours} h effort` : ""
    }`;
  }
  return a.startAt && a.endAt ? formatColomboDateRange(a.startAt, a.endAt) : "No time set";
}

export function OverridesView({ role, basePath }: { role: Role; basePath: string }) {
  const isAdmin = role === "ADMIN";
  const [kind, setKind] = useState("ALL");
  const [termId, setTermId] = useState("");
  const [programmeId, setProgrammeId] = useState("");
  const [page, setPage] = useState(1);

  const termsRes = useApi<{ data: TermItem[] }>("/terms");
  const programmesRes = useApi<{ data: ProgrammeItem[] }>("/programmes");

  const query = qs({
    termId: termId || undefined,
    programmeId: programmeId || undefined,
    kind: kind === "ALL" ? undefined : kind,
    page,
    pageSize: PAGE_SIZE,
  });
  const res = useApi<Paged<OverrideItem> & Omit<OverridesResponse, "data">>(`/admin/overrides${query}`);
  const data = res.data;

  const filtersActive = Boolean(kind !== "ALL" || termId || programmeId);

  // Tabs counts: when a kind filter is active the API's summary only reflects
  // that kind, so show counts only when viewing all kinds.
  const summary = data?.summary;
  const tabs = [
    { key: "ALL", label: "All kinds", count: kind === "ALL" && summary ? summary.total : undefined },
    { key: "CONFLICT", label: "Clashes", count: kind === "CONFLICT" && summary ? summary.conflict : undefined },
    { key: "WORKLOAD", label: "Workload", count: kind === "WORKLOAD" && summary ? summary.workload : undefined },
  ];

  function clearFilters() {
    setKind("ALL");
    setTermId("");
    setProgrammeId("");
    setPage(1);
  }

  const workspaceBase = basePath.startsWith("/admin") || isAdmin ? "/admin/offerings" : "/offerings";
  const csvHref = isAdmin
    ? `/api/v1/admin/exports/overrides.csv${qs({
        termId: data?.term?.id ?? (termId || undefined),
        kind: kind === "ALL" ? undefined : kind,
      })}`
    : null;

  return (
    <div>
      <PageHeader
        title="Override log"
        icon={ShieldAlert}
        description={
          isAdmin
            ? "Every time a lecturer or coordinator published or rescheduled something despite a clash or workload warning, it is recorded here with their reason."
            : "Overrides recorded for programmes you coordinate. A lecturer can publish or reschedule despite a clash or workload warning only by giving a reason, and you are notified when they do."
        }
        actions={
          csvHref ? (
            <a href={csvHref} className="inline-flex">
              <Button variant="outline">
                <Download className="size-4" aria-hidden /> Export CSV
              </Button>
            </a>
          ) : undefined
        }
      />

      {!data && res.loading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-24 rounded-2xl" />
            ))}
          </div>
          <Skeleton className="h-80 rounded-2xl" />
        </div>
      ) : null}

      {res.error && !data ? <ErrorState message={res.error.message} code={res.error.code} onRetry={res.reload} /> : null}

      {data ? (
        <>
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-medium tracking-wide text-slate-400 uppercase">Term</p>
              {data.term ? (
                <p className="flex flex-wrap items-center gap-2 text-base font-semibold text-slate-900">
                  {data.term.name}
                  {data.term.isActive ? <Badge tone="emerald">Active term</Badge> : <Badge tone="slate">Archived term</Badge>}
                </p>
              ) : (
                <p className="text-base font-semibold text-slate-500">No term selected</p>
              )}
            </div>
            {!isAdmin ? (
              <p className="text-xs text-slate-500">
                Showing overrides that involve a programme you coordinate.
              </p>
            ) : null}
          </div>

          {!data.term ? (
            <EmptyState
              icon={ShieldAlert}
              title="No terms exist yet"
              description="Overrides are tracked per term. Once an administrator creates a term and lecturers start publishing, overrides will appear here."
            />
          ) : (
            <>
              {res.error ? (
                <Alert tone="danger" className="mb-4">
                  Could not refresh: {res.error.message}
                </Alert>
              ) : null}

              <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <StatCard
                  label={filtersActive ? "Matching overrides" : "Overrides"}
                  value={summary?.total ?? 0}
                  hint="for the current filters"
                  icon={ShieldAlert}
                  tone="indigo"
                />
                <StatCard
                  label="Clash overrides"
                  value={summary?.conflict ?? 0}
                  hint="published despite overlapping sessions"
                  icon={TriangleAlert}
                  tone="amber"
                />
                <StatCard
                  label="Workload overrides"
                  value={summary?.workload ?? 0}
                  hint="published despite workload warnings"
                  icon={Gauge}
                  tone="violet"
                />
              </div>

              <Card
                className={cn("overflow-hidden", res.loading && data.data.length > 0 && "opacity-70")}
              >
                <div className="space-y-3 border-b border-slate-100 p-4">
                  <Tabs
                    items={tabs}
                    value={kind}
                    onChange={(k) => {
                      setKind(k);
                      setPage(1);
                    }}
                    className="sm:max-w-md"
                  />
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
                    <Field label="Term" htmlFor="ov-term">
                      <Select
                        id="ov-term"
                        value={termId}
                        onChange={(e) => {
                          setTermId(e.target.value);
                          setPage(1);
                        }}
                      >
                        <option value="">Active term (default)</option>
                        {(termsRes.data?.data ?? []).map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                            {t.isActive ? " (active)" : ""}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Programme" htmlFor="ov-programme">
                      <Select
                        id="ov-programme"
                        value={programmeId}
                        onChange={(e) => {
                          setProgrammeId(e.target.value);
                          setPage(1);
                        }}
                      >
                        <option value="">All programmes{isAdmin ? "" : " in my scope"}</option>
                        {(programmesRes.data?.data ?? []).map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.code} — {p.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    {filtersActive ? (
                      <div className="flex items-center gap-2 lg:col-span-2 lg:justify-end">
                        <Button variant="ghost" size="sm" onClick={clearFilters}>
                          <Filter className="size-3.5" aria-hidden /> Clear filters
                        </Button>
                        <span className="text-xs text-slate-500">
                          {data.total} override{data.total === 1 ? "" : "s"} match
                        </span>
                      </div>
                    ) : null}
                  </div>
                </div>

                {data.data.length === 0 ? (
                  <div className="p-5">
                    <EmptyState
                      icon={ShieldAlert}
                      title={
                        filtersActive ? "No overrides match these filters" : "No overrides recorded in this term"
                      }
                      description={
                        filtersActive
                          ? "Try clearing the kind, programme or term filter to widen the search."
                          : "This is good news: every published session and deadline so far was clear of clashes and workload concentration. If someone overrides a warning, it appears here with their reason."
                      }
                      action={
                        filtersActive ? (
                          <Button variant="outline" size="sm" onClick={clearFilters}>
                            Clear filters
                          </Button>
                        ) : undefined
                      }
                    />
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {data.data.map((o) => (
                      <OverrideCard key={o.id} o={o} workspaceBase={workspaceBase} />
                    ))}
                  </ul>
                )}
              </Card>

              <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} />
            </>
          )}
        </>
      ) : null}
    </div>
  );
}

// Re-use the app's Card component under a local alias for readability above.

function OverrideCard({ o, workspaceBase }: { o: OverrideItem; workspaceBase: string }) {
  const a = o.activity;
  const b = o.conflictingActivity;
  const isConflict = o.kind === "CONFLICT";
  return (
    <li className="p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {isConflict ? (
            <Badge tone="amber" icon={TriangleAlert}>
              Clash override
            </Badge>
          ) : (
            <Badge tone="violet" icon={Gauge}>
              Workload override
            </Badge>
          )}
          {a?.programmeCode ? <Badge tone="outline">{a.programmeCode}</Badge> : null}
          {a?.termName ? <span className="text-xs text-slate-500">{a.termName}</span> : null}
        </div>
        <p className="text-xs text-slate-400">{formatColomboDateTime(o.createdAt)}</p>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2 lg:grid-cols-[1fr_auto_1fr] lg:items-stretch">
        <ActivitySide label="Activity" a={a} workspaceBase={workspaceBase} />
        <div className="flex items-center justify-center text-slate-400">
          {isConflict ? (
            <>
              <ArrowLeftRight className="hidden size-4 lg:block" aria-hidden />
              <span className="text-[11px] font-semibold tracking-wide text-amber-700 uppercase lg:hidden">
                overlaps with
              </span>
            </>
          ) : (
            <span className="px-2 text-center text-[11px] font-semibold tracking-wide text-violet-700 uppercase">
              workload warning
            </span>
          )}
        </div>
        {isConflict ? (
          <ActivitySide label="Conflicting published session" a={b} workspaceBase={workspaceBase} />
        ) : (
          <div className="rounded-xl border border-violet-200/80 bg-violet-50/60 p-3 text-xs leading-relaxed text-violet-900">
            <p className="font-semibold">Why this was flagged</p>
            <p className="mt-1">
              Publishing or moving this deadline would have pushed enrolled students to a medium or high workload
              level within the term&apos;s workload window. The lecturer chose to keep this date and gave a
              reason.
            </p>
            {a?.schedulingKind === "DEADLINE" ? (
              <p className="mt-1 font-medium">{activityWhen(a)}</p>
            ) : null}
          </div>
        )}
      </div>

      <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5">
        <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Reason given</p>
        <p className="mt-1 text-sm leading-relaxed whitespace-pre-line text-slate-700">“{o.reason}”</p>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
        <span className="inline-flex items-center gap-1">
          <UserRound className="size-3.5 text-slate-400" aria-hidden />
          Overridden by{" "}
          <span className="font-medium text-slate-700">{o.overriddenBy?.fullName ?? "Former user"}</span>
        </span>
        {o.overriddenBy ? (
          <Badge tone={o.overriddenBy.role === "ADMIN" ? "violet" : o.overriddenBy.role === "COORDINATOR" ? "sky" : "slate"}>
            {ROLE_LABELS[o.overriddenBy.role] ?? o.overriddenBy.roleLabel}
          </Badge>
        ) : null}
        {o.overriddenBy?.email ? <span className="text-slate-400">{o.overriddenBy.email}</span> : null}
      </div>
    </li>
  );
}

function ActivitySide({
  label,
  a,
  workspaceBase,
}: {
  label: string;
  a: OverrideActivityInfo | null;
  workspaceBase: string;
}) {
  if (!a) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-3 text-xs text-slate-500">
        {label}: this activity is no longer available (deleted before it was ever published).
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3">
      <p className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">{label}</p>
      <div className="mt-1 flex flex-wrap items-center gap-1.5">
        <Badge tone="indigo">{a.courseCode}</Badge>
        <Badge tone="violet">{a.typeLabel}</Badge>
        <ActivityStatusBadge status={a.status} />
      </div>
      <p className="mt-1.5 text-sm font-semibold text-slate-900">{a.title}</p>
      <p className="text-xs text-slate-500">
        {a.courseTitle} · Section {a.section}
      </p>
      <p className="mt-1.5 flex items-start gap-1.5 text-xs font-medium text-slate-700">
        <FileText className="mt-0.5 size-3.5 shrink-0 text-slate-400" aria-hidden />
        {activityWhen(a)}
      </p>
      <Link
        href={`${workspaceBase}/${a.offeringId}?activity=${a.id}`}
        className="mt-2 inline-flex text-xs font-medium text-indigo-600 hover:text-indigo-700 hover:underline"
      >
        Open in offering workspace →
      </Link>
    </div>
  );
}
