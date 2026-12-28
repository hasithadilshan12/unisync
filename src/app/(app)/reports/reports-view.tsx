"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  Download,
  MessageSquareWarning,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { api, ApiClientError, qs } from "@/lib/api-client";
import { errorMessage, useApi } from "@/lib/client-utils";
import {
  formatColomboDateRange,
  formatColomboDateTime,
  formatColomboShortDate,
} from "@/lib/time";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  PageHeader,
  Pagination,
  ReportStatusBadge,
  SearchInput,
  Skeleton,
  Tabs,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import { cn } from "@/lib/cn";
import type { Paged, ReportActivitySummary, ReportItem, Role, SubmitReportResponse } from "@/types/api";
import { NewReportDialog } from "./new-report-dialog";

const PAGE_SIZE = 10;

const STATUS_TABS = [
  { key: "active", label: "Active", query: "OPEN,UNDER_REVIEW" },
  { key: "open", label: "Open", query: "OPEN" },
  { key: "review", label: "Under review", query: "UNDER_REVIEW" },
  { key: "resolved", label: "Resolved", query: "RESOLVED" },
  { key: "dismissed", label: "Dismissed", query: "DISMISSED" },
  { key: "all", label: "All", query: "" },
];

function ActivityMini({ label, activity }: { label: string; activity: ReportActivitySummary | null }) {
  if (!activity) return null;
  return (
    <div className="min-w-0 rounded-xl border border-slate-100 bg-slate-50/70 p-3">
      <p className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">{label}</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <Badge tone="indigo">{activity.courseCode}</Badge>
        <span className="text-sm font-medium text-slate-900">{activity.title}</span>
      </div>
      <p className="mt-1 text-xs text-slate-500">
        {activity.courseTitle} · Section {activity.section}
      </p>
      {activity.startAt && activity.endAt ? (
        <p className="mt-0.5 text-xs text-slate-500">
          {formatColomboDateRange(activity.startAt, activity.endAt)}
        </p>
      ) : null}
    </div>
  );
}

export function ReportsView({
  role,
  basePath,
  initialActivityId,
}: {
  role: Role;
  basePath: string;
  initialActivityId?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const isStudent = role === "STUDENT";
  const isAdmin = role === "ADMIN";

  const [tab, setTab] = useState("active");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [newOpen, setNewOpen] = useState(Boolean(initialActivityId));
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const tabQuery = STATUS_TABS.find((t) => t.key === tab)?.query ?? "";
  const query = qs({
    status: tabQuery || undefined,
    q: search || undefined,
    page,
    pageSize: PAGE_SIZE,
  });
  const res = useApi<Paged<ReportItem>>(`/conflict-reports${query}`);
  const data = res.data?.data ?? [];
  const total = res.data?.total ?? 0;

  function changeTab(key: string) {
    setTab(key);
    setPage(1);
  }

  async function confirmReport(id: string) {
    setConfirmingId(id);
    try {
      await api(`/conflict-reports/${id}/confirm`, { method: "POST" });
      toast.success("Confirmation added", "Your lecturers and coordinator can see that you are affected too.");
      res.reload();
    } catch (err) {
      if (err instanceof ApiClientError && (err.code === "ALREADY_CONFIRMED" || err.code === "REPORT_CLOSED")) {
        toast.info("Already recorded", err.message);
        res.reload();
      } else {
        toast.error("Could not confirm the report", errorMessage(err));
      }
    } finally {
      setConfirmingId(null);
    }
  }

  function handleCreated(result: SubmitReportResponse) {
    setNewOpen(false);
    if (result.deduplicated) {
      if (result.confirmed) {
        toast.info(
          "Added as a confirmation",
          "This clash was already reported, so your submission confirmed the existing report.",
        );
      } else {
        toast.info("Already reported", "You had already reported or confirmed this clash.");
      }
    } else {
      toast.success("Report submitted", "Your lecturers, coordinator and admin have been notified.");
    }
    router.replace(`/reports/${result.report.id}`);
  }

  function closeNew() {
    setNewOpen(false);
    if (initialActivityId) router.replace(basePath);
  }

  const heading = isStudent
    ? {
        title: "Conflict reports",
        description:
          "Report published sessions that overlap in time. You can also confirm a classmate's report to show that you are affected too.",
      }
    : {
        title: "Conflict reports",
        description: isAdmin
          ? "Student-reported clashes across the university. Open a report to review it, then resolve or dismiss it with a note — students are notified of every change."
          : "Student-reported overlaps affecting the offerings in your scope. Open a report to see both sessions and, for coordinators, update its status.",
      };

  return (
    <div>
      <PageHeader
        title={heading.title}
        icon={MessageSquareWarning}
        description={heading.description}
        actions={
          <>
            {isAdmin ? (
              <a
                href="/api/v1/admin/exports/reports.csv"
                download
                className="inline-flex h-9.5 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <Download className="size-4" aria-hidden /> Export CSV
              </a>
            ) : null}
            {isStudent ? (
              <Button onClick={() => setNewOpen(true)}>
                <Plus className="size-4" aria-hidden /> Report a clash
              </Button>
            ) : null}
          </>
        }
      />

      <Card className="mb-4 p-3.5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Tabs
            items={STATUS_TABS.map((t) => ({ key: t.key, label: t.label }))}
            value={tab}
            onChange={changeTab}
            className="sm:max-w-full"
          />
          <div className="flex items-center gap-2">
            <SearchInput
              value={searchInput}
              onChange={setSearchInput}
              placeholder="Search descriptions…"
              ariaLabel="Search conflict reports"
              className="w-full sm:w-60"
            />
            {res.loading ? (
              <RefreshCw className="size-4 shrink-0 animate-spin text-indigo-500" aria-hidden />
            ) : null}
          </div>
        </div>
      </Card>

      {res.error && !res.data ? <ErrorState message={res.error.message} onRetry={res.reload} /> : null}

      {!res.data && res.loading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-44 rounded-2xl" />
          ))}
        </div>
      ) : null}

      {res.data ? (
        <>
          {res.error ? (
            <Alert tone="danger" className="mb-4">
              Could not refresh: {res.error.message}
            </Alert>
          ) : null}

          {data.length === 0 ? (
            <EmptyState
              icon={isStudent ? ShieldCheck : CheckCircle2}
              title={
                search
                  ? "No reports match your search"
                  : tab === "active"
                    ? "No active conflict reports"
                    : "No reports in this view"
              }
              description={
                search
                  ? "Try a different word or clear the search box."
                  : isStudent
                    ? "If two published sessions in your enrolled courses overlap in time, report it here so it can be fixed."
                    : "When students report overlapping sessions in your scope, they will show up here for review."
              }
              action={
                isStudent && !search && tab === "active" ? (
                  <Button onClick={() => setNewOpen(true)}>
                    <ShieldAlert className="size-4" aria-hidden /> Report a clash
                  </Button>
                ) : search ? (
                  <Button variant="outline" size="sm" onClick={() => setSearchInput("")}>
                    Clear search
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="space-y-3">
              {data.map((r) => {
                const active = r.status === "OPEN" || r.status === "UNDER_REVIEW";
                const canConfirm = isStudent && active && !r.reportedByMe && !r.confirmedByMe;
                return (
                  <Card key={r.id} className={cn("p-4 sm:p-5", active && "border-l-4 border-l-rose-400")}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <ReportStatusBadge status={r.status} />
                        <Badge tone="outline">{r.confirmationCount} confirmation{r.confirmationCount === 1 ? "" : "s"}</Badge>
                        {r.reportedByMe ? <Badge tone="indigo">Reported by you</Badge> : null}
                        {r.confirmedByMe ? <Badge tone="emerald">You confirmed</Badge> : null}
                      </div>
                      <span className="text-xs text-slate-400">
                        Reported {formatColomboShortDate(r.createdAt)}
                      </span>
                    </div>

                    <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <ActivityMini label="Session A" activity={r.activities.low} />
                      <ActivityMini label="Session B" activity={r.activities.high} />
                    </div>

                    <p className="mt-3 rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm leading-relaxed text-slate-700">
                      “{r.description}”
                    </p>

                    {isAdmin && r.reporter ? (
                      <p className="mt-2.5 text-xs text-slate-500">
                        <span className="font-medium text-slate-600">Reporter:</span> {r.reporter.fullName}
                        {r.reporter.registrationNo ? ` (${r.reporter.registrationNo})` : ""} · {r.reporter.email}
                      </p>
                    ) : null}

                    {!active && r.resolutionNote ? (
                      <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
                        <span className="font-medium text-slate-700">Resolution note:</span> {r.resolutionNote}
                        {r.resolvedAt ? ` · ${formatColomboDateTime(r.resolvedAt)}` : ""}
                      </p>
                    ) : null}

                    <div className="mt-3.5 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
                      {canConfirm ? (
                        <Button
                          variant="outline"
                          size="sm"
                          loading={confirmingId === r.id}
                          onClick={() => confirmReport(r.id)}
                        >
                          <CheckCircle2 className="size-3.5" aria-hidden /> I am affected too
                        </Button>
                      ) : null}
                      <Link href={`/reports/${r.id}`}>
                        <Button size="sm" variant={r.canResolve ? "primary" : "outline"}>
                          {r.canResolve ? "Review report" : "View details"}
                          <ArrowRight className="size-3.5" aria-hidden />
                        </Button>
                      </Link>
                    </div>
                  </Card>
                );
              })}
              <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPage={setPage} />
            </div>
          )}
        </>
      ) : null}

      {isStudent ? (
        <NewReportDialog
          open={newOpen}
          onClose={closeNew}
          initialActivityId={initialActivityId}
          onCreated={handleCreated}
        />
      ) : null}
    </div>
  );
}
