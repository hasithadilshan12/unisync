"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  BookOpen,
  CalendarClock,
  CalendarPlus,
  CalendarRange,
  CalendarX2,
  Clock,
  Eye,
  FileText,
  Info,
  Layers,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Repeat,
  RotateCcw,
  Send,
  Trash2,
  TriangleAlert,
  UserRound,
  Users,
} from "lucide-react";
import { api, ApiClientError, qs } from "@/lib/api-client";
import { errorMessage, useApi } from "@/lib/client-utils";
import { ACTIVITY_TYPE_LABELS, DEADLINE_TYPES, SESSION_TYPES } from "@/lib/constants";
import {
  formatColomboDateRange,
  formatColomboDateTime,
  formatMinutes,
} from "@/lib/time";
import {
  ActivityStatusBadge,
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  SectionCard,
  Select,
  Skeleton,
  Textarea,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import { cn } from "@/lib/cn";
import type {
  ActivityDetailResponse,
  OfferingActivitiesResponse,
  OfferingActivityItem,
  OfferingDetailResponse,
  OverrideRequiredDetails,
  Role,
} from "@/types/api";
import { ActivityFormDialog } from "./activity-form-dialog";
import { SeriesFormDialog } from "./series-form-dialog";
import { RescheduleDialog } from "./reschedule-dialog";
import { ActivityDetailDrawer } from "./activity-detail-drawer";
import { OverrideModal, type SuggestionChoice, type SuggestionConfig } from "./override-dialog";
import { EnrolmentsPanel, LecturersPanel, SectionEditor } from "./offering-admin-panels";

const PAGE_SIZE = 10;
type StatusTab = "ALL" | "DRAFT" | "PUBLISHED" | "CANCELLED";

function sessionMinutes(startAt: string | null, endAt: string | null): number {
  if (!startAt || !endAt) return 60;
  return Math.max(1, Math.round((new Date(endAt).getTime() - new Date(startAt).getTime()) / 60000));
}

function activityTime(a: OfferingActivityItem): string {
  if (a.schedulingKind === "DEADLINE") return `Due ${a.dueAt ? formatColomboDateTime(a.dueAt) : "—"}`;
  if (!a.startAt || !a.endAt) return "No time set";
  return formatColomboDateRange(a.startAt, a.endAt);
}

function previousTime(a: OfferingActivityItem): string | null {
  const from = a.rescheduledFrom;
  if (!from) return null;
  if (a.schedulingKind === "DEADLINE") {
    return from.oldDueAt ? formatColomboDateTime(from.oldDueAt) : null;
  }
  if (!from.oldStartAt || !from.oldEndAt) return null;
  return formatColomboDateRange(from.oldStartAt, from.oldEndAt);
}

export function OfferingWorkspace({
  offeringId,
  basePath,
  initialActivityId,
  initialSeriesId,
}: {
  offeringId: string;
  basePath: string;
  initialActivityId?: string | null;
  initialSeriesId?: string | null;
}) {
  const toast = useToast();
  const meRes = useApi<{ user: { id: string; role: Role } }>("/auth/me");
  const offeringRes = useApi<OfferingDetailResponse>(`/offerings/${offeringId}`);

  const [tick, setTick] = useState(0);
  const [statusTab, setStatusTab] = useState<StatusTab>("ALL");
  const [kind, setKind] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [seriesId, setSeriesId] = useState<string | null>(initialSeriesId ?? null);
  const [seriesMeta, setSeriesMeta] = useState<{ id: string; title: string } | null>(null);

  // Dialogs / drawers
  const [detailId, setDetailId] = useState<string | null>(initialActivityId ?? null);
  const [formState, setFormState] = useState<{ open: boolean; initial: ActivityDetailResponse | null }>({
    open: false,
    initial: null,
  });
  const [seriesOpen, setSeriesOpen] = useState(false);
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [editBusyId, setEditBusyId] = useState<string | null>(null);

  const [publishBusyId, setPublishBusyId] = useState<string | null>(null);
  const [override, setOverride] = useState<{ activity: OfferingActivityItem; details: OverrideRequiredDetails } | null>(null);
  const [overrideError, setOverrideError] = useState<string | null>(null);
  const [overrideBusy, setOverrideBusy] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<OfferingActivityItem | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [cancelTarget, setCancelTarget] = useState<OfferingActivityItem | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);

  const [seriesCancelOpen, setSeriesCancelOpen] = useState(false);
  const [seriesCancelDate, setSeriesCancelDate] = useState("");
  const [seriesCancelReason, setSeriesCancelReason] = useState("");
  const [seriesCancelError, setSeriesCancelError] = useState<string | null>(null);
  const [seriesCancelBusy, setSeriesCancelBusy] = useState(false);

  const [seriesOverride, setSeriesOverride] = useState<{ seriesId: string; details: OverrideRequiredDetails } | null>(null);
  const [seriesOverrideError, setSeriesOverrideError] = useState<string | null>(null);
  const [seriesOverrideBusy, setSeriesOverrideBusy] = useState(false);
  const [seriesPublishBusy, setSeriesPublishBusy] = useState(false);

  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 350);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  const offering = offeringRes.data?.offering ?? null;
  const access = offeringRes.data?.access ?? null;
  const canManageDrafts = access?.canManage ?? false;
  const canManagePublished = Boolean(
    access && (access.isAdmin || (offering?.termIsActive && (access.isLecturer || access.isCoordinatorScoped))),
  );
  const effectiveTab: StatusTab = canManageDrafts ? statusTab : "PUBLISHED";

  const typeParam =
    kind === "SESSION" ? SESSION_TYPES.join(",") : kind === "DEADLINE" ? DEADLINE_TYPES.join(",") : undefined;

  const activitiesQuery = qs({
    status: effectiveTab === "ALL" ? undefined : effectiveTab,
    includeCancelled: effectiveTab === "ALL" ? true : undefined,
    type: typeParam,
    q: search || undefined,
    seriesId: seriesId || undefined,
    page,
    pageSize: PAGE_SIZE,
    r: tick,
  });
  const activitiesRes = useApi<OfferingActivitiesResponse>(
    `/offerings/${offeringId}/activities${activitiesQuery}`,
  );
  const data = activitiesRes.data;

  const refreshAll = useCallback(() => {
    setTick((t) => t + 1);
    offeringRes.reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offeringRes.reload]);

  // ---- row actions -------------------------------------------------------

  async function openEdit(id: string) {
    setActionError(null);
    setEditBusyId(id);
    try {
      const detail = await api<ActivityDetailResponse>(`/activities/${id}`);
      if (!detail.permissions.canEdit) {
        toast.error("This draft cannot be edited", "It may belong to an archived term, or you do not manage it.");
        return;
      }
      setFormState({ open: true, initial: detail });
    } catch (err) {
      toast.error("Could not open the editor", errorMessage(err));
    } finally {
      setEditBusyId(null);
    }
  }

  async function publishDraft(a: OfferingActivityItem) {
    setActionError(null);
    setPublishBusyId(a.id);
    try {
      await api(`/activities/${a.id}/publish`, { method: "POST", body: {} });
      toast.success("Published", "Enrolled students were notified and it now appears on their calendar.");
      refreshAll();
    } catch (err) {
      if (err instanceof ApiClientError && err.code === "OVERRIDE_REQUIRED") {
        const d = (err.details ?? {}) as Partial<OverrideRequiredDetails>;
        setOverride({ activity: a, details: { conflicts: d.conflicts ?? [], workload: d.workload ?? null } });
        setOverrideError(null);
      } else {
        setActionError(errorMessage(err));
      }
    } finally {
      setPublishBusyId(null);
    }
  }

  async function submitOverride(reason: string) {
    if (!override) return;
    setOverrideError(null);
    setOverrideBusy(true);
    try {
      await api(`/activities/${override.activity.id}/publish`, {
        method: "POST",
        body: { overrideReason: reason },
      });
      toast.success(
        "Published with an override",
        "The override was logged and administrators and coordinators were notified.",
      );
      setOverride(null);
      refreshAll();
    } catch (err) {
      setOverrideError(errorMessage(err));
    } finally {
      setOverrideBusy(false);
    }
  }

  async function applyOverrideSuggestion(choice: SuggestionChoice) {
    if (!override) return;
    setOverrideError(null);
    setOverrideBusy(true);
    try {
      const body: Record<string, unknown> = { version: override.activity.version };
      if (choice.kind === "SESSION") {
        body.startAt = choice.startAt;
        body.endAt = choice.endAt;
      } else {
        body.dueAt = choice.dueAt;
      }
      await api(`/activities/${override.activity.id}`, { method: "PATCH", body });
      toast.success(
        "Draft moved to the suggested time",
        "Publish it again from the list or the detail panel. If it is still not clear you will see the warning again.",
      );
      setOverride(null);
      refreshAll();
    } catch (err) {
      setOverrideError(errorMessage(err));
    } finally {
      setOverrideBusy(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await api(`/activities/${deleteTarget.id}`, { method: "DELETE" });
      toast.success("Draft deleted", "The draft was removed before it was ever published.");
      setDeleteTarget(null);
      refreshAll();
    } catch (err) {
      setDeleteError(errorMessage(err));
    } finally {
      setDeleteBusy(false);
    }
  }

  async function confirmCancel() {
    if (!cancelTarget) return;
    const reason = cancelReason.trim();
    if (reason.length < 3) {
      setCancelError("Give a short reason for cancelling (at least 3 characters).");
      return;
    }
    setCancelBusy(true);
    setCancelError(null);
    try {
      await api(`/activities/${cancelTarget.id}/cancel`, { method: "POST", body: { reason } });
      toast.success("Activity cancelled", "Students and the lecturer were notified with your reason.");
      setCancelTarget(null);
      refreshAll();
    } catch (err) {
      setCancelError(errorMessage(err));
    } finally {
      setCancelBusy(false);
    }
  }

  // ---- series actions ----------------------------------------------------

  async function publishSeries(series: string, overrideReason?: string) {
    if (overrideReason) {
      setSeriesOverrideError(null);
      setSeriesOverrideBusy(true);
    } else {
      setActionError(null);
      setSeriesPublishBusy(true);
    }
    try {
      const result = await api<{ seriesId: string; publishedCount: number; activityIds: string[] }>(
        `/series/${series}/publish`,
        { method: "POST", body: overrideReason ? { overrideReason } : {} },
      );
      toast.success(
        "Series published",
        `${result.publishedCount} session${result.publishedCount === 1 ? "" : "s"} published. Enrolled students were notified.`,
      );
      setSeriesOverride(null);
      refreshAll();
    } catch (err) {
      if (err instanceof ApiClientError && err.code === "OVERRIDE_REQUIRED") {
        if (overrideReason) {
          setSeriesOverrideError(err.message);
        } else {
          const d = (err.details ?? {}) as Partial<OverrideRequiredDetails>;
          setSeriesOverride({ seriesId: series, details: d as OverrideRequiredDetails });
          setSeriesOverrideError(null);
        }
      } else if (overrideReason) {
        setSeriesOverrideError(errorMessage(err));
      } else {
        setActionError(errorMessage(err));
      }
    } finally {
      setSeriesPublishBusy(false);
      setSeriesOverrideBusy(false);
    }
  }

  async function confirmSeriesCancel() {
    if (!seriesId) return;
    const reason = seriesCancelReason.trim();
    if (!seriesCancelDate) {
      setSeriesCancelError("Choose the date from which sessions should be cancelled.");
      return;
    }
    if (reason.length < 3) {
      setSeriesCancelError("Give a short reason for cancelling (at least 3 characters).");
      return;
    }
    setSeriesCancelBusy(true);
    setSeriesCancelError(null);
    try {
      const result = await api<{ seriesId: string; cancelledCount: number }>(`/series/${seriesId}/cancel`, {
        method: "POST",
        body: { fromDate: seriesCancelDate, reason },
      });
      toast.success(
        "Sessions cancelled",
        `${result.cancelledCount} published session${result.cancelledCount === 1 ? "" : "s"} from ${seriesCancelDate} were cancelled and everyone was notified.`,
      );
      setSeriesCancelOpen(false);
      refreshAll();
    } catch (err) {
      setSeriesCancelError(errorMessage(err));
    } finally {
      setSeriesCancelBusy(false);
    }
  }

  // ---- render ------------------------------------------------------------

  if (offeringRes.error && !offeringRes.data) {
    return (
      <div>
        <BackLink basePath={basePath} />
        <ErrorState
          message={offeringRes.error.message}
          code={offeringRes.error.code}
          onRetry={offeringRes.reload}
        />
      </div>
    );
  }

  if (!offering || !access) {
    return (
      <div>
        <BackLink basePath={basePath} />
        <div className="space-y-4">
          <Skeleton className="h-9 w-72" />
          <Skeleton className="h-5 w-96 max-w-full" />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-20 rounded-2xl" />
            ))}
          </div>
          <Skeleton className="h-72 rounded-2xl" />
        </div>
      </div>
    );
  }

  const counts = offering.counts;
  const totalAll = counts.DRAFT + counts.PUBLISHED + counts.CANCELLED;
  const currentUserId = meRes.data?.user.id ?? null;
  const defaultLecturerId = offering.lecturers.some((l) => l.id === currentUserId) ? currentUserId : null;
  const meIsLecturer = offering.lecturers.some((l) => l.id === currentUserId);

  const tabs: { key: StatusTab; label: string; count: number }[] = [
    { key: "ALL", label: "All", count: totalAll },
    { key: "DRAFT", label: "Drafts", count: counts.DRAFT },
    { key: "PUBLISHED", label: "Published", count: counts.PUBLISHED },
    { key: "CANCELLED", label: "Cancelled", count: counts.CANCELLED },
  ];

  const overrideSuggestion: SuggestionConfig | null = override
    ? override.activity.schedulingKind === "SESSION"
      ? {
          offeringId,
          kind: "SESSION",
          sessionType: override.activity.type,
          durationMinutes: sessionMinutes(override.activity.startAt, override.activity.endAt),
          preferredStartIso: override.activity.startAt ?? undefined,
          lecturerId: override.activity.lecturerId,
        }
      : {
          offeringId,
          kind: "DEADLINE",
          estimatedHours: override.activity.estimatedHours ?? undefined,
          preferredDueAtIso: override.activity.dueAt ?? undefined,
          excludeActivityId: override.activity.id,
        }
    : null;

  const hasFilters = Boolean(search || kind || seriesId || (canManageDrafts && statusTab !== "ALL"));

  const seriesLabel = seriesMeta?.id === seriesId ? seriesMeta?.title : null;

  return (
    <div>
      <BackLink basePath={basePath} />

      <PageHeader
        title={`${offering.courseCode} — ${offering.courseTitle}`}
        icon={BookOpen}
        eyebrow={
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone="indigo">{offering.programmeCode}</Badge>
            <Badge tone="outline">Section {offering.section}</Badge>
            {offering.termIsActive ? (
              <Badge tone="emerald">Active term</Badge>
            ) : (
              <Badge tone="slate">Archived term</Badge>
            )}
            <span className="text-xs text-slate-500">
              {offering.programmeName} · {offering.termName}
            </span>
          </div>
        }
        description={
          <>
            {offering.credits} credits · {offering.termStartDate} to {offering.termEndDate} ·{" "}
            {offering.lecturers.length === 0
              ? "no lecturer assigned"
              : offering.lecturers.map((l) => l.fullName).join(", ")}
          </>
        }
        actions={
          <>
            <Link href="/calendar" className="inline-flex">
              <Button variant="outline">
                <CalendarRange className="size-4" aria-hidden /> Term calendar
              </Button>
            </Link>
            {canManageDrafts ? (
              <>
                <Button variant="outline" onClick={() => setSeriesOpen(true)}>
                  <Repeat className="size-4" aria-hidden /> Weekly series
                </Button>
                <Button
                  onClick={() => setFormState({ open: true, initial: null })}
                  disabled={!meIsLecturer && !access.isAdmin}
                >
                  <Plus className="size-4" aria-hidden /> New activity
                </Button>
              </>
            ) : null}
          </>
        }
      />

      {!offering.termIsActive ? (
        <Alert tone="warning" className="mb-4" title="This offering belongs to an archived term">
          Its schedule is kept for reference. {access.isAdmin
            ? "As an administrator you can still make changes, and they will be recorded in the history."
            : "Only an administrator can add, edit, publish, reschedule or cancel activities in an archived term."}
        </Alert>
      ) : !canManageDrafts && access.isCoordinatorScoped && !access.isLecturer ? (
        <Alert tone="info" className="mb-4" title="Coordinator view (read-only for drafts)">
          You can see this offering because you coordinate {offering.programmeCode}. Its lecturers manage
          drafts and publishing; you can view published activities and, in the active term, reschedule or cancel
          them.
        </Alert>
      ) : !canManageDrafts && !access.isAdmin && !access.isLecturer ? (
        <Alert tone="info" className="mb-4" title="Read-only view">
          You are not assigned as a lecturer on this offering, so you can only view its published activities.
        </Alert>
      ) : null}

      {actionError ? (
        <Alert
          tone="danger"
          className="mb-4"
          title="That action could not be completed"
          action={
            <Button variant="ghost" size="sm" onClick={() => setActionError(null)}>
              Dismiss
            </Button>
          }
        >
          {actionError}
        </Alert>
      ) : null}

      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <MiniStat icon={Users} label="Enrolled students" value={counts.students} tone="sky" />
        <MiniStat icon={Send} label="Published" value={counts.PUBLISHED} tone="emerald" />
        <MiniStat icon={FileText} label="Drafts" value={counts.DRAFT} tone="amber" />
        <MiniStat icon={CalendarX2} label="Cancelled" value={counts.CANCELLED} tone="slate" />
      </div>

      {canManageDrafts && !meIsLecturer && !access.isAdmin ? (
        <Alert tone="warning" className="mb-4">
          You are a coordinator viewing this offering but are not assigned as its lecturer. New activities default
          to you as conducting lecturer only if you are assigned; ask an administrator to assign you, or choose
          &ldquo;Not assigned&rdquo; when creating.
        </Alert>
      ) : null}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <SectionCard
            title="Activities"
            description="Sessions occupy the timetable; deadlines count towards student workload. Drafts are only visible to staff."
            bodyClassName="p-4 sm:p-5"
          >
            {seriesId ? (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3.5 py-2.5 text-sm text-indigo-900">
                <p className="flex items-center gap-1.5">
                  <Layers className="size-4 shrink-0 text-indigo-500" aria-hidden />
                  <span>
                    Showing only sessions from{" "}
                    <strong>{seriesLabel ? `“${seriesLabel}”` : "one weekly series"}</strong>
                    {data ? ` (${data.total})` : ""}.
                  </span>
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {canManagePublished && offering.termIsActive ? (
                    <>
                      {counts.DRAFT > 0 ? (
                        <Button
                          size="sm"
                          variant="outline"
                          loading={seriesPublishBusy}
                          disabled={Boolean(seriesOverride) || seriesOverrideBusy}
                          onClick={() => publishSeries(seriesId)}
                        >
                          <Send className="size-3.5" aria-hidden /> Publish series
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setSeriesCancelDate(offering.termStartDate);
                          setSeriesCancelReason("");
                          setSeriesCancelError(null);
                          setSeriesCancelOpen(true);
                        }}
                      >
                        <CalendarX2 className="size-3.5" aria-hidden /> Cancel from date
                      </Button>
                    </>
                  ) : null}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setSeriesId(null);
                      setSeriesMeta(null);
                      setPage(1);
                    }}
                  >
                    Show all activities
                  </Button>
                </div>
              </div>
            ) : null}

            {canManageDrafts ? (
              <div className="mb-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Filter by status">
                {tabs.map((t) => {
                  const active = statusTab === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        setStatusTab(t.key);
                        setPage(1);
                      }}
                      className={cn(
                        "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors",
                        active
                          ? "bg-indigo-600 text-white shadow-sm"
                          : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50",
                      )}
                    >
                      {t.label}
                      <span
                        className={cn(
                          "rounded-full px-1.5 py-0.5 text-[10px] leading-none font-semibold tabular-nums",
                          active ? "bg-white/20 text-white" : "bg-slate-100 text-slate-600",
                        )}
                      >
                        {t.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}

            <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
              <SearchInput
                value={searchInput}
                onChange={setSearchInput}
                placeholder="Search by title or description…"
                ariaLabel="Search activities"
                className="flex-1"
              />
              <Select
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by activity kind"
                className="sm:w-44"
              >
                <option value="">All kinds</option>
                <option value="SESSION">Sessions only</option>
                <option value="DEADLINE">Deadlines only</option>
              </Select>
            </div>

            {activitiesRes.error && !data ? (
              <ErrorState message={activitiesRes.error.message} code={activitiesRes.error.code} onRetry={activitiesRes.reload} />
            ) : null}

            {!data && activitiesRes.loading ? (
              <div className="space-y-2">
                {Array.from({ length: 4 }).map((_, i) => (
                  <Skeleton key={i} className="h-24 w-full rounded-xl" />
                ))}
              </div>
            ) : null}

            {data ? (
              <>
                {activitiesRes.error ? (
                  <Alert tone="danger" className="mb-3">
                    Could not refresh the list: {activitiesRes.error.message}
                  </Alert>
                ) : null}
                {data.data.length === 0 ? (
                  hasFilters || seriesId ? (
                    <EmptyState
                      icon={FileText}
                      title="No activities match these filters"
                      description={
                        seriesId
                          ? "This series has no activities in this status yet. Switch status or show all activities."
                          : "Try another search, status or kind — or clear the filters to see everything."
                      }
                      action={
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            if (seriesId) {
                              setSeriesId(null);
                              setSeriesMeta(null);
                            }
                            setSearchInput("");
                            setSearch("");
                            setKind("");
                            setStatusTab("ALL");
                            setPage(1);
                          }}
                        >
                          <RotateCcw className="size-3.5" aria-hidden /> Clear filters
                        </Button>
                      }
                    />
                  ) : canManageDrafts ? (
                    <EmptyState
                      icon={CalendarPlus}
                      title="No activities yet"
                      description="Create a session or deadline as a draft, or set up a weekly series for repeated classes. Nothing is shown to students until you publish it."
                      action={
                        <div className="flex flex-wrap justify-center gap-2">
                          <Button size="sm" onClick={() => setFormState({ open: true, initial: null })}>
                            <Plus className="size-3.5" aria-hidden /> New activity
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => setSeriesOpen(true)}>
                            <Repeat className="size-3.5" aria-hidden /> Weekly series
                          </Button>
                        </div>
                      }
                    />
                  ) : (
                    <EmptyState
                      icon={FileText}
                      title="Nothing published yet"
                      description="When the lecturers publish sessions or deadlines for this offering they will appear here and on the term calendar."
                    />
                  )
                ) : (
                  <>
                    <ul
                      className={cn("space-y-2 transition-opacity", activitiesRes.loading && "opacity-60")}
                      aria-busy={activitiesRes.loading}
                    >
                      {data.data.map((a) => (
                        <ActivityCard
                          key={a.id}
                          a={a}
                          canManageDrafts={canManageDrafts}
                          canManagePublished={canManagePublished && offering.termIsActive}
                          activeTerm={offering.termIsActive}
                          busy={
                            publishBusyId === a.id ||
                            editBusyId === a.id ||
                            deleteBusy ||
                            cancelBusy ||
                            overrideBusy ||
                            rescheduleId === a.id
                          }
                          onView={() => setDetailId(a.id)}
                          onEdit={() => void openEdit(a.id)}
                          onPublish={() => void publishDraft(a)}
                          onDelete={() => {
                            setDeleteError(null);
                            setDeleteTarget(a);
                          }}
                          onReschedule={() => setRescheduleId(a.id)}
                          onCancel={() => {
                            setCancelReason("");
                            setCancelError(null);
                            setCancelTarget(a);
                          }}
                          onSeries={() => {
                            setSeriesId(a.seriesId);
                            setSeriesMeta(null);
                            setPage(1);
                          }}
                        />
                      ))}
                    </ul>
                    <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onPage={setPage} />
                  </>
                )}
              </>
            ) : null}
          </SectionCard>

          {access.isAdmin ? (
            <SectionCard
              title="Enrolments"
              description="Students enrolled in this offering. Clash detection, workload warnings and notifications only consider enrolled students."
              bodyClassName="p-4 sm:p-5"
            >
              <EnrolmentsPanel offeringId={offering.id} onChanged={refreshAll} />
            </SectionCard>
          ) : null}
        </div>

        <div className="space-y-5">
          <SectionCard
            title="Offering details"
            description="Course, term and section information."
          >
            <dl className="space-y-2.5 text-sm">
              <DetailRow label="Course" value={`${offering.courseCode} — ${offering.courseTitle}`} />
              <DetailRow label="Credits" value={String(offering.credits)} />
              <DetailRow label="Programme" value={`${offering.programmeCode} — ${offering.programmeName}`} />
              <DetailRow label="Term" value={`${offering.termName}${offering.termIsActive ? " (active)" : " (archived)"}`} />
              <DetailRow label="Term dates" value={`${offering.termStartDate} to ${offering.termEndDate}`} />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <dt className="text-xs text-slate-500">Section</dt>
                <dd className="flex items-center gap-2">
                  <span className="font-medium text-slate-800">{offering.section}</span>
                  {access.isAdmin ? (
                    <SectionEditor offeringId={offering.id} section={offering.section} onChanged={refreshAll} />
                  ) : null}
                </dd>
              </div>
              <div className="border-t border-slate-100 pt-2.5">
                <dt className="text-xs text-slate-500">Programme coordinators</dt>
                <dd className="mt-1 text-slate-700">
                  {offering.coordinators.length === 0
                    ? "No coordinators assigned to this programme"
                    : offering.coordinators.map((c) => c.fullName).join(", ")}
                </dd>
              </div>
            </dl>
            <div className="mt-3 border-t border-slate-100 pt-3">
              <Link
                href="/calendar"
                className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-600 hover:text-indigo-700 hover:underline"
              >
                <Clock className="size-3.5" aria-hidden /> View everything on the term calendar
              </Link>
            </div>
          </SectionCard>

          <SectionCard
            title="Lecturers"
            description={
              access.isAdmin
                ? "Assigned lecturers manage activities for this offering."
                : "Staff who can create and publish activities for this offering."
            }
          >
            {access.isAdmin ? (
              <LecturersPanel offeringId={offering.id} lecturers={offering.lecturers} onChanged={refreshAll} />
            ) : offering.lecturers.length === 0 ? (
              <p className="text-sm text-slate-500">No lecturers assigned yet.</p>
            ) : (
              <ul className="space-y-2.5">
                {offering.lecturers.map((l) => (
                  <li key={l.id} className="flex items-start gap-2.5">
                    <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                      <UserRound className="size-3.5" aria-hidden />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900">
                        {l.fullName}
                        {currentUserId === l.id ? <span className="ml-1 text-xs text-slate-400">(you)</span> : null}
                      </p>
                      <p className="truncate text-xs text-slate-500">{l.email}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          {!access.isAdmin ? (
            <Alert tone="info" title="Need to change lecturers, students or the section?">
              An administrator manages offering details, lecturers and enrolments. Ask them to update{" "}
              {offering.courseCode} section {offering.section} on your behalf.
            </Alert>
          ) : null}
        </div>
      </div>

      {/* ---------------- Dialogs ---------------- */}

      {formState.open ? (
        <ActivityFormDialog
          open={formState.open}
          mode={formState.initial ? "edit" : "create"}
          offeringId={offering.id}
          termStartDate={offering.termStartDate}
          termEndDate={offering.termEndDate}
          lecturers={offering.lecturers}
          defaultLecturerId={defaultLecturerId}
          initial={formState.initial?.activity ?? null}
          onClose={() => setFormState({ open: false, initial: null })}
          onSaved={(id) => {
            setFormState({ open: false, initial: null });
            refreshAll();
            setDetailId(id);
          }}
        />
      ) : null}

      {canManageDrafts ? (
        <SeriesFormDialog
          open={seriesOpen}
          offeringId={offering.id}
          termStartDate={offering.termStartDate}
          termEndDate={offering.termEndDate}
          lecturers={offering.lecturers}
          defaultLecturerId={defaultLecturerId}
          onClose={() => setSeriesOpen(false)}
          onCreated={(id) => {
            setSeriesOpen(false);
            setSeriesId(id);
            setSeriesMeta(null);
            setStatusTab("ALL");
            setKind("");
            setSearchInput("");
            setSearch("");
            setPage(1);
            refreshAll();
          }}
        />
      ) : null}

      <RescheduleDialog
        open={Boolean(rescheduleId)}
        activityId={rescheduleId}
        onClose={() => setRescheduleId(null)}
        onDone={() => {
          setRescheduleId(null);
          refreshAll();
        }}
      />

      <ActivityDetailDrawer
        activityId={detailId}
        onClose={() => setDetailId(null)}
        onChanged={(message) => {
          refreshAll();
          if (message) toast.info(message);
        }}
        onEdit={(detail) => {
          setDetailId(null);
          setFormState({ open: true, initial: detail });
        }}
        onReschedule={(id) => {
          setDetailId(null);
          setRescheduleId(id);
        }}
        onViewSeries={(id) => {
          setDetailId(null);
          setSeriesId(id);
          setSeriesMeta(null);
          setPage(1);
        }}
      />

      <OverrideModal
        open={Boolean(override)}
        title="This needs an override before publishing"
        details={override?.details ?? null}
        busy={overrideBusy}
        error={overrideError}
        actionVerb="Publish"
        suggestion={overrideSuggestion}
        onClose={() => {
          if (overrideBusy) return;
          setOverride(null);
          setOverrideError(null);
        }}
        onConfirm={(reason) => void submitOverride(reason)}
        onApplySuggestion={(choice) => void applyOverrideSuggestion(choice)}
      />

      <OverrideModal
        open={Boolean(seriesOverride)}
        title="Some sessions in this series clash"
        details={seriesOverride?.details ?? null}
        busy={seriesOverrideBusy}
        error={seriesOverrideError}
        actionVerb="publish the series"
        suggestion={null}
        onClose={() => {
          if (seriesOverrideBusy) return;
          setSeriesOverride(null);
          setSeriesOverrideError(null);
        }}
        onConfirm={(reason) => {
          if (seriesOverride) void publishSeries(seriesOverride.seriesId, reason);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => !deleteBusy && setDeleteTarget(null)}
        onConfirm={confirmDelete}
        title="Delete this draft?"
        message={
          <>
            <strong>{deleteTarget?.title}</strong> has never been published, so no student has seen it. Deleting
            it cannot be undone.
            {deleteError ? (
              <span className="mt-2 block rounded-lg bg-rose-50 px-2.5 py-2 text-xs font-medium text-rose-700">
                {deleteError}
              </span>
            ) : null}
          </>
        }
        confirmLabel="Delete draft"
        tone="danger"
        loading={deleteBusy}
      />

      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => !cancelBusy && setCancelTarget(null)}
        title="Cancel this activity?"
        description={cancelTarget ? `${cancelTarget.title} · ${activityTime(cancelTarget)}` : undefined}
        size="md"
        busy={cancelBusy}
        footer={
          <>
            <Button variant="outline" onClick={() => setCancelTarget(null)} disabled={cancelBusy}>
              Keep activity
            </Button>
            <Button variant="danger" onClick={confirmCancel} loading={cancelBusy}>
              <CalendarX2 className="size-4" aria-hidden /> Cancel activity
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Alert tone="warning">
            Enrolled students and the conducting lecturer will be notified. The activity stays in the history and
            remains visible as <strong>Cancelled</strong> on the calendar — it cannot be undone.
          </Alert>
          {cancelError ? <Alert tone="danger">{cancelError}</Alert> : null}
          <Field
            label="Reason for cancelling"
            htmlFor="ws-cancel-reason"
            hint={`${cancelReason.trim().length}/500 characters · shown to students and stored in the history`}
            required
          >
            <Textarea
              id="ws-cancel-reason"
              rows={3}
              value={cancelReason}
              maxLength={500}
              onChange={(e) => {
                setCancelReason(e.target.value);
                setCancelError(null);
              }}
              placeholder="e.g. Public holiday; the session will be rescheduled later."
            />
          </Field>
        </div>
      </Modal>

      <Modal
        open={seriesCancelOpen}
        onClose={() => !seriesCancelBusy && setSeriesCancelOpen(false)}
        title="Cancel upcoming sessions in this series"
        description="Cancels the published sessions of this series that fall on or after the chosen date. Drafts are not affected."
        size="md"
        busy={seriesCancelBusy}
        footer={
          <>
            <Button variant="outline" onClick={() => setSeriesCancelOpen(false)} disabled={seriesCancelBusy}>
              Keep sessions
            </Button>
            <Button variant="danger" onClick={confirmSeriesCancel} loading={seriesCancelBusy}>
              <CalendarX2 className="size-4" aria-hidden /> Cancel sessions
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Alert tone="warning">
            Every enrolled student and the conducting lecturer will be notified for each cancelled session. This
            cannot be undone — cancelled sessions keep their history.
          </Alert>
          {seriesCancelError ? <Alert tone="danger">{seriesCancelError}</Alert> : null}
          <Field label="Cancel sessions from" htmlFor="series-cancel-date" hint="Inclusive, Asia/Colombo date" required>
            <input
              id="series-cancel-date"
              type="date"
              value={seriesCancelDate}
              min={offering.termStartDate}
              max={offering.termEndDate}
              onChange={(e) => {
                setSeriesCancelDate(e.target.value);
                setSeriesCancelError(null);
              }}
              className="h-9.5 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-xs focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/25 focus:outline-none"
            />
          </Field>
          <Field
            label="Reason for cancelling"
            htmlFor="series-cancel-reason"
            hint={`${seriesCancelReason.trim().length}/500 characters · shown in every notification and history entry`}
            required
          >
            <Textarea
              id="series-cancel-reason"
              rows={3}
              value={seriesCancelReason}
              maxLength={500}
              onChange={(e) => {
                setSeriesCancelReason(e.target.value);
                setSeriesCancelError(null);
              }}
              placeholder="e.g. The remaining lab sessions are replaced by the practical exam."
            />
          </Field>
        </div>
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Bits
// ---------------------------------------------------------------------------

function BackLink({ basePath }: { basePath: string }) {
  return (
    <Link
      href={basePath}
      className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 transition hover:text-indigo-700"
    >
      <ArrowLeft className="size-4" aria-hidden /> All offerings
    </Link>
  );
}

function MiniStat({
  icon: Icon,
  label,
  value,
  tone,
}: {
  icon: typeof Users;
  label: string;
  value: number;
  tone: "sky" | "emerald" | "amber" | "slate";
}) {
  const tones: Record<string, string> = {
    sky: "bg-sky-50 text-sky-600",
    emerald: "bg-emerald-50 text-emerald-600",
    amber: "bg-amber-50 text-amber-600",
    slate: "bg-slate-100 text-slate-600",
  };
  return (
    <Card className="flex items-center gap-3 p-3.5">
      <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl", tones[tone])}>
        <Icon className="size-4.5" aria-hidden />
      </span>
      <div className="min-w-0">
        <p className="text-xl leading-none font-semibold text-slate-900 tabular-nums">{value}</p>
        <p className="mt-1 truncate text-xs text-slate-500">{label}</p>
      </div>
    </Card>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-right text-sm font-medium text-slate-800">{value}</dd>
    </div>
  );
}

function ActivityCard({
  a,
  canManageDrafts,
  canManagePublished,
  activeTerm,
  busy,
  onView,
  onEdit,
  onPublish,
  onDelete,
  onReschedule,
  onCancel,
  onSeries,
}: {
  a: OfferingActivityItem;
  canManageDrafts: boolean;
  canManagePublished: boolean;
  activeTerm: boolean;
  busy: boolean;
  onView: () => void;
  onEdit: () => void;
  onPublish: () => void;
  onDelete: () => void;
  onReschedule: () => void;
  onCancel: () => void;
  onSeries: () => void;
}) {
  const prev = a.isRescheduled ? previousTime(a) : null;
  const isSession = a.schedulingKind === "SESSION";
  return (
    <li
      className={cn(
        "rounded-xl border bg-white p-3.5 transition-colors",
        a.status === "DRAFT" && "border-dashed border-amber-300 bg-amber-50/30",
        a.status === "PUBLISHED" && "border-slate-200 hover:border-indigo-200",
        a.status === "CANCELLED" && "border-slate-200 bg-slate-50/70",
      )}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <ActivityStatusBadge status={a.status} />
            <Badge tone={isSession ? "indigo" : "violet"}>
              {ACTIVITY_TYPE_LABELS[a.type] ?? a.typeLabel}
            </Badge>
            {a.isRescheduled ? (
              <Badge tone="amber" icon={RefreshCw}>
                Rescheduled
              </Badge>
            ) : null}
            {a.seriesId ? <Badge tone="outline">Series</Badge> : null}
          </div>

          <button
            type="button"
            onClick={onView}
            className={cn(
              "mt-1.5 block max-w-full text-left text-sm font-semibold transition-colors hover:text-indigo-700 hover:underline focus-visible:underline focus-visible:outline-none",
              a.status === "CANCELLED" ? "text-slate-500 line-through" : "text-slate-900",
            )}
          >
            {a.title}
          </button>

          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1 font-medium">
              <Clock className="size-3.5 text-slate-400" aria-hidden />
              {activityTime(a)}
            </span>
            {isSession && a.location ? (
              <span className="inline-flex items-center gap-1">
                <MapPin className="size-3.5 text-slate-400" aria-hidden /> {a.location}
              </span>
            ) : null}
            {!isSession && a.estimatedHours !== null ? (
              <span className="inline-flex items-center gap-1">
                <FileText className="size-3.5 text-slate-400" aria-hidden /> {a.estimatedHours} h effort
              </span>
            ) : null}
            <span className="inline-flex items-center gap-1">
              <UserRound className="size-3.5 text-slate-400" aria-hidden />
              {a.lecturerName ?? "No lecturer"}
            </span>
            {isSession && a.startAt && a.endAt ? (
              <span className="text-slate-400">{formatMinutes(sessionMinutes(a.startAt, a.endAt))}</span>
            ) : null}
          </div>

          {a.description ? (
            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500">{a.description}</p>
          ) : null}

          {a.isRescheduled ? (
            <p className="mt-1.5 rounded-lg border border-amber-200/80 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900">
              <span className="font-semibold">Was:</span>{" "}
              <span className="line-through decoration-amber-700/40">{prev ?? "an earlier time"}</span>
              {a.rescheduledFrom?.reason ? <> · {a.rescheduledFrom.reason}</> : null}
            </p>
          ) : null}

          {a.status === "CANCELLED" ? (
            <p className="mt-1 text-xs text-slate-500">Cancelled — open the details to see the reason in the history.</p>
          ) : null}

          {a.seriesId && canManagePublished ? (
            <button
              type="button"
              onClick={onSeries}
              className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"
            >
              <Layers className="size-3.5" aria-hidden /> Show this series only
            </button>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:justify-end">
          <Button variant="outline" size="sm" onClick={onView}>
            <Eye className="size-3.5" aria-hidden /> Details
          </Button>

          {a.status === "DRAFT" && canManageDrafts ? (
            <>
              <Button variant="outline" size="sm" onClick={onEdit} disabled={busy}>
                <Pencil className="size-3.5" aria-hidden /> Edit
              </Button>
              <Button size="sm" onClick={onPublish} loading={busy} disabled={busy}>
                <Send className="size-3.5" aria-hidden /> Publish
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                onClick={onDelete}
                disabled={busy}
                aria-label={`Delete draft ${a.title}`}
              >
                <Trash2 className="size-3.5" aria-hidden />
              </Button>
            </>
          ) : null}

          {a.status === "PUBLISHED" && canManagePublished && activeTerm ? (
            <>
              <Button variant="outline" size="sm" onClick={onReschedule} disabled={busy}>
                <CalendarClock className="size-3.5" aria-hidden /> Reschedule
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                onClick={onCancel}
                disabled={busy}
              >
                <CalendarX2 className="size-3.5" aria-hidden /> Cancel
              </Button>
            </>
          ) : null}

          {a.status === "PUBLISHED" && canManagePublished && !activeTerm ? (
            <span className="text-[11px] text-slate-400">Admin only (archived)</span>
          ) : null}
        </div>
      </div>

      {a.status === "DRAFT" && !canManageDrafts ? (
        <p className="mt-2 flex items-center gap-1 text-[11px] text-slate-400">
          <Info className="size-3.5" aria-hidden /> Drafts can only be changed by the offering&apos;s lecturers in the active term.
        </p>
      ) : null}
      {a.status === "PUBLISHED" && !canManagePublished ? (
        <p className="mt-2 flex items-center gap-1 text-[11px] text-slate-400">
          <TriangleAlert className="size-3.5" aria-hidden /> Rescheduling and cancelling require the lecturer of this offering or its programme coordinator.
        </p>
      ) : null}
    </li>
  );
}
