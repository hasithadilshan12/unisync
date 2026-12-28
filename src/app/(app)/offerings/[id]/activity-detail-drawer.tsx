"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  CalendarClock,
  CalendarX2,
  Clock,
  FileText,
  History,
  MapPin,
  Pencil,
  Send,
  Trash2,
  UserRound,
} from "lucide-react";
import { api, ApiClientError } from "@/lib/api-client";
import { errorMessage } from "@/lib/client-utils";
import { ACTIVITY_TYPE_LABELS } from "@/lib/constants";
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
  ConfirmDialog,
  EmptyState,
  Field,
  Modal,
  Skeleton,
  Textarea,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import { cn } from "@/lib/cn";
import type {
  ActivityDetailResponse,
  ActivityHistoryItem,
  OverrideRequiredDetails,
} from "@/types/api";
import {
  OverrideModal,
  type SuggestionChoice,
  type SuggestionConfig,
} from "./override-dialog";

function durationMinutes(start: string | null, end: string | null): number {
  if (!start || !end) return 60;
  return Math.max(1, Math.round((new Date(end).getTime() - new Date(start).getTime()) / 60000));
}

const HISTORY_LABELS: Record<string, string> = {
  CREATED: "Created as draft",
  UPDATED: "Draft edited",
  PUBLISHED: "Published",
  RESCHEDULED: "Rescheduled",
  CANCELLED: "Cancelled",
  DRAFT_DELETED: "Draft deleted",
};

const HISTORY_TONES: Record<string, "slate" | "indigo" | "emerald" | "amber" | "rose"> = {
  CREATED: "slate",
  UPDATED: "indigo",
  PUBLISHED: "emerald",
  RESCHEDULED: "amber",
  CANCELLED: "rose",
  DRAFT_DELETED: "slate",
};

export function ActivityDetailDrawer({
  activityId,
  onClose,
  onChanged,
  onEdit,
  onReschedule,
  onViewSeries,
}: {
  activityId: string | null;
  onClose: () => void;
  onChanged: (message?: string) => void;
  onEdit: (detail: ActivityDetailResponse) => void;
  onReschedule: (id: string) => void;
  onViewSeries?: (seriesId: string) => void;
}) {
  const toast = useToast();
  const open = Boolean(activityId);
  const [detail, setDetail] = useState<ActivityDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Publish override
  const [override, setOverride] = useState<OverrideRequiredDetails | null>(null);
  const [overrideError, setOverrideError] = useState<string | null>(null);
  const [overrideBusy, setOverrideBusy] = useState(false);

  // Cancel
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);

  // Delete
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (!activityId) {
      setDetail(null);
      return;
    }
    let active = true;
    setLoading(true);
    setLoadError(null);
    setActionError(null);
    setOverride(null);
    setOverrideError(null);
    setCancelOpen(false);
    setDeleteOpen(false);
    api<ActivityDetailResponse>(`/activities/${activityId}`)
      .then((res) => {
        if (!active) return;
        setDetail(res);
      })
      .catch((err: unknown) => {
        if (active) {
          setDetail(null);
          setLoadError(errorMessage(err));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activityId, tick]);

  const activity = detail && detail.activity.id === activityId ? detail.activity : null;
  const permissions = detail?.permissions;

  async function publish(overrideReason?: string) {
    if (!activity) return;
    if (overrideReason) {
      setOverrideBusy(true);
      setOverrideError(null);
    } else {
      setBusy("publish");
      setActionError(null);
    }
    try {
      await api(`/activities/${activity.id}/publish`, {
        method: "POST",
        body: { overrideReason: overrideReason ?? null },
      });
      toast.success(
        overrideReason ? "Published with an override" : "Published",
        overrideReason
          ? "The override was logged and administrators and coordinators were notified."
          : "Enrolled students were notified and it now appears on their calendar.",
      );
      setOverride(null);
      setOverrideBusy(false);
      setBusy(null);
      reload();
      onChanged();
    } catch (err) {
      if (err instanceof ApiClientError && err.code === "OVERRIDE_REQUIRED") {
        if (overrideReason) {
          setOverrideError(err.message);
          setOverrideBusy(false);
        } else {
          const d = (err.details ?? {}) as Partial<OverrideRequiredDetails>;
          setOverride({ conflicts: d.conflicts ?? [], workload: d.workload ?? null });
          setOverrideError(null);
          setBusy(null);
        }
        return;
      }
      const msg = errorMessage(err);
      if (overrideReason) {
        setOverrideError(msg);
        setOverrideBusy(false);
      } else {
        setActionError(msg);
        setBusy(null);
      }
    }
  }

  async function applySuggestion(choice: SuggestionChoice) {
    if (!activity) return;
    setOverrideBusy(true);
    setOverrideError(null);
    try {
      const body: Record<string, unknown> = { version: activity.version };
      if (choice.kind === "SESSION") {
        body.startAt = choice.startAt;
        body.endAt = choice.endAt;
      } else {
        body.dueAt = choice.dueAt;
      }
      await api(`/activities/${activity.id}`, { method: "PATCH", body });
      toast.success(
        "Draft updated to the suggested time",
        "Review it, then publish when ready. If it is still not clear, you will see the warning again.",
      );
      setOverride(null);
      setOverrideBusy(false);
      reload();
      onChanged();
    } catch (err) {
      setOverrideError(errorMessage(err));
      setOverrideBusy(false);
    }
  }

  async function confirmCancel() {
    if (!activity) return;
    const trimmed = cancelReason.trim();
    if (trimmed.length < 3) {
      setCancelError("Give a short reason for cancelling (at least 3 characters).");
      return;
    }
    setCancelBusy(true);
    setCancelError(null);
    try {
      await api(`/activities/${activity.id}/cancel`, {
        method: "POST",
        body: { reason: trimmed },
      });
      toast.success("Activity cancelled", "Students and the lecturer were notified with your reason.");
      setCancelOpen(false);
      setCancelBusy(false);
      reload();
      onChanged();
    } catch (err) {
      setCancelError(errorMessage(err));
      setCancelBusy(false);
    }
  }

  async function confirmDelete() {
    if (!activity) return;
    setDeleteBusy(true);
    setActionError(null);
    try {
      await api(`/activities/${activity.id}`, { method: "DELETE" });
      toast.success("Draft deleted", "The draft was removed before it was ever published.");
      setDeleteOpen(false);
      setDeleteBusy(false);
      onChanged();
      onClose();
    } catch (err) {
      setDeleteBusy(false);
      setDeleteOpen(false);
      setActionError(errorMessage(err));
    }
  }

  const suggestion: SuggestionConfig | null = activity
    ? activity.schedulingKind === "SESSION"
      ? {
          offeringId: activity.offeringId,
          kind: "SESSION",
          sessionType: activity.type,
          durationMinutes: durationMinutes(activity.startAt, activity.endAt),
          preferredStartIso: activity.startAt ?? undefined,
          lecturerId: activity.lecturerId,
        }
      : {
          offeringId: activity.offeringId,
          kind: "DEADLINE",
          estimatedHours: activity.estimatedHours ?? undefined,
          preferredDueAtIso: activity.dueAt ?? undefined,
          excludeActivityId: activity.id,
        }
    : null;

  return (
    <>
      <Modal
        open={open}
        onClose={() => !busy && onClose()}
        variant="drawer"
        title={activity ? activity.title : "Activity"}
        description={
          activity ? (
            <span className="flex flex-wrap items-center gap-1.5">
              <Badge tone="indigo">{activity.courseCode}</Badge>
              <span>
                {activity.courseTitle} Â· Section {activity.offeringSection}
              </span>
            </span>
          ) : undefined
        }
        footer={
          activity ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {permissions?.canEdit ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onEdit(detail!)}
                    disabled={Boolean(busy) || overrideBusy}
                  >
                    <Pencil className="size-3.5" aria-hidden /> Edit draft
                  </Button>
                ) : null}
                {permissions?.canDelete ? (
                  <Button
                    variant="danger-soft"
                    size="sm"
                    onClick={() => setDeleteOpen(true)}
                    disabled={Boolean(busy) || overrideBusy}
                  >
                    <Trash2 className="size-3.5" aria-hidden /> Delete
                  </Button>
                ) : null}
                {permissions?.canReschedule ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => onReschedule(activity.id)}
                    disabled={Boolean(busy) || overrideBusy}
                  >
                    <CalendarClock className="size-3.5" aria-hidden /> Reschedule
                  </Button>
                ) : null}
                {permissions?.canCancel ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setCancelReason("");
                      setCancelError(null);
                      setCancelOpen(true);
                    }}
                    disabled={Boolean(busy) || overrideBusy}
                  >
                    <CalendarX2 className="size-3.5" aria-hidden /> Cancel activity
                  </Button>
                ) : null}
              </div>
              {permissions?.canPublish ? (
                <Button size="sm" onClick={() => publish()} loading={busy === "publish"} disabled={overrideBusy}>
                  <Send className="size-3.5" aria-hidden /> Publish
                </Button>
              ) : null}
            </div>
          ) : (
            <Button variant="outline" onClick={onClose}>
              Close
            </Button>
          )
        }
      >
        {loading && !activity ? (
          <div className="space-y-4">
            <div className="flex gap-2">
              <Skeleton className="h-6 w-20 rounded-full" />
              <Skeleton className="h-6 w-28 rounded-full" />
            </div>
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-16 w-full rounded-xl" />
            <Skeleton className="h-40 w-full rounded-xl" />
          </div>
        ) : loadError ? (
          <Alert tone="danger" title="Could not load this activity">
            {loadError}
          </Alert>
        ) : !detail || !activity ? null : (
          <div className="space-y-5">
            {actionError ? <Alert tone="danger">{actionError}</Alert> : null}

            <div className="flex flex-wrap items-center gap-1.5">
              <ActivityStatusBadge status={activity.status} />
              <Badge tone="violet">{ACTIVITY_TYPE_LABELS[activity.type] ?? activity.type}</Badge>
              <Badge tone={activity.schedulingKind === "SESSION" ? "sky" : "amber"}>
                {activity.schedulingKind === "SESSION" ? "Session" : "Deadline"}
              </Badge>
              {activity.isRescheduled ? (
                <Badge tone="amber" icon={CalendarClock}>
                  Rescheduled
                </Badge>
              ) : null}
              {activity.isPast && activity.status === "PUBLISHED" ? (
                <Badge tone="outline">Already took place</Badge>
              ) : null}
              {activity.seriesId ? <Badge tone="outline">Part of a series</Badge> : null}
            </div>

            {activity.status === "DRAFT" ? (
              <Alert tone="info">
                This is a draft. Students cannot see it yet. Publishing checks for clashes with published
                sessions and workload concentration, and asks for an override reason if needed.
              </Alert>
            ) : null}

            {activity.isRescheduled && detail.previousSchedule ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-sm text-amber-950">
                <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wide uppercase">
                  <CalendarClock className="size-3.5" aria-hidden /> Rescheduled â€” what changed
                </p>
                <dl className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div>
                    <dt className="text-xs font-medium text-amber-800/80">
                      Was {activity.schedulingKind === "SESSION" ? "scheduled" : "due"}
                    </dt>
                    <dd className="mt-0.5 line-through decoration-amber-700/40">
                      {activity.schedulingKind === "SESSION"
                        ? formatColomboDateRange(
                            detail.previousSchedule.oldStartAt ?? "",
                            detail.previousSchedule.oldEndAt ?? "",
                          )
                        : fmtDateTime(detail.previousSchedule.oldDueAt)}
                    </dd>
                    {detail.previousSchedule.oldLocation ? (
                      <dd className="text-xs text-amber-800/80">at {detail.previousSchedule.oldLocation}</dd>
                    ) : null}
                  </div>
                  <div>
                    <dt className="text-xs font-medium text-amber-800/80">
                      Now {activity.schedulingKind === "SESSION" ? "scheduled" : "due"}
                    </dt>
                    <dd className="mt-0.5 font-semibold">
                      {activity.schedulingKind === "SESSION"
                        ? formatColomboDateRange(activity.startAt ?? "", activity.endAt ?? "")
                        : fmtDateTime(activity.dueAt)}
                    </dd>
                    {activity.location ? (
                      <dd className="text-xs text-amber-800/80">at {activity.location}</dd>
                    ) : null}
                  </div>
                </dl>
                {detail.previousSchedule.reason ? (
                  <p className="mt-2 border-t border-amber-200/80 pt-2 text-xs">
                    <span className="font-semibold">Reason:</span> {detail.previousSchedule.reason}
                  </p>
                ) : null}
                <p className="mt-1 text-[11px] text-amber-800/70">
                  Changed {formatColomboDateTime(detail.previousSchedule.changedAt)} by{" "}
                  {detail.previousSchedule.changedByName}
                </p>
              </div>
            ) : null}

            {activity.status === "CANCELLED" ? (
              <Alert tone="warning" title="This activity was cancelled">
                Cancelled activities stay visible for staff and on the calendar&apos;s cancelled layer so
                everyone can see what changed. The reason is recorded in the history below.
              </Alert>
            ) : null}

            <section>
              <h3 className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                {activity.schedulingKind === "SESSION" ? "Session details" : "Deadline details"}
              </h3>
              <dl className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 text-sm sm:grid-cols-2">
                {activity.schedulingKind === "SESSION" ? (
                  <>
                    <div className="sm:col-span-2">
                      <dt className="flex items-center gap-1.5 text-xs text-slate-500">
                        <Clock className="size-3.5" aria-hidden /> Time (Asia/Colombo)
                      </dt>
                      <dd className="mt-0.5 font-medium text-slate-900">
                        {formatColomboDateRange(activity.startAt ?? "", activity.endAt ?? "")}
                      </dd>
                      <dd className="text-xs text-slate-500">
                        {formatMinutes(durationMinutes(activity.startAt, activity.endAt))} long
                      </dd>
                    </div>
                    <div>
                      <dt className="flex items-center gap-1.5 text-xs text-slate-500">
                        <MapPin className="size-3.5" aria-hidden /> Location
                      </dt>
                      <dd className="mt-0.5 text-slate-800">{activity.location || "Not specified"}</dd>
                    </div>
                    <div>
                      <dt className="flex items-center gap-1.5 text-xs text-slate-500">
                        <UserRound className="size-3.5" aria-hidden /> Conducting lecturer
                      </dt>
                      <dd className="mt-0.5 text-slate-800">{activity.lecturerName || "Not assigned"}</dd>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <dt className="flex items-center gap-1.5 text-xs text-slate-500">
                        <Clock className="size-3.5" aria-hidden /> Due (Asia/Colombo)
                      </dt>
                      <dd className="mt-0.5 font-medium text-slate-900">
                        {fmtDateTime(activity.dueAt)}
                      </dd>
                    </div>
                    <div>
                      <dt className="flex items-center gap-1.5 text-xs text-slate-500">
                        <FileText className="size-3.5" aria-hidden /> Estimated effort
                      </dt>
                      <dd className="mt-0.5 text-slate-800">
                        {activity.estimatedHours !== null ? `${activity.estimatedHours} h per student` : "â€”"}
                      </dd>
                    </div>
                  </>
                )}
                <div className="sm:col-span-2">
                  <dt className="text-xs text-slate-500">Offering</dt>
                  <dd className="mt-0.5 text-slate-800">
                    {activity.programmeCode} Â· {activity.termName}
                    {activity.termIsActive ? " (active)" : " (archived)"} Â· Section {activity.offeringSection}
                    {activity.seriesTitle ? ` Â· Series: ${activity.seriesTitle}` : ""}
                  </dd>
                </div>
                {activity.description ? (
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-slate-500">Description</dt>
                    <dd className="mt-0.5 whitespace-pre-line text-slate-700">{activity.description}</dd>
                  </div>
                ) : null}
                <div className="sm:col-span-2 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5">
                  {activity.seriesId && onViewSeries ? (
                    <Button variant="ghost" size="sm" onClick={() => onViewSeries(activity.seriesId!)}>
                      Show all sessions in this series <ArrowRight className="size-3.5" aria-hidden />
                    </Button>
                  ) : null}
                  <a
                    href={`/calendar?event=${activity.id}`}
                    className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700 hover:underline"
                  >
                    Open term calendar <ArrowRight className="size-3.5" aria-hidden />
                  </a>
                </div>
              </dl>
            </section>

            {permissions?.canViewHistory ? (
              <section>
                <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                  <History className="size-3.5" aria-hidden /> History
                </h3>
                {detail.history.length === 0 ? (
                  <EmptyState
                    icon={History}
                    title="No history recorded yet"
                    description="Changes to this activity will be listed here with who made them and why."
                  />
                ) : (
                  <ol className="relative space-y-3 border-l border-slate-200 pl-4">
                    {detail.history.map((h) => (
                      <HistoryEntry key={h.id} entry={h} />
                    ))}
                  </ol>
                )}
              </section>
            ) : null}
          </div>
        )}
      </Modal>

      <OverrideModal
        open={Boolean(override)}
        title="This needs an override before publishing"
        details={override}
        busy={overrideBusy || busy === "publish"}
        error={overrideError}
        actionVerb="Publish"
        suggestion={suggestion}
        onClose={() => {
          if (overrideBusy) return;
          setOverride(null);
          setOverrideError(null);
        }}
        onConfirm={(reason) => void publish(reason)}
        onApplySuggestion={(choice) => void applySuggestion(choice)}
      />

      {/* Cancel activity */}
      <Modal
        open={cancelOpen}
        onClose={() => !cancelBusy && setCancelOpen(false)}
        title="Cancel this activity?"
        description={
          activity
            ? `${activity.title} Â· ${formatActivityTime(activity)}`
            : undefined
        }
        size="md"
        busy={cancelBusy}
        footer={
          <>
            <Button variant="outline" onClick={() => setCancelOpen(false)} disabled={cancelBusy}>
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
            Enrolled students and the conducting lecturer will be notified. The activity stays in the history
            and remains visible as <strong>Cancelled</strong> on the calendar â€” it cannot be undone.
          </Alert>
          {cancelError ? <Alert tone="danger">{cancelError}</Alert> : null}
          <Field
            label="Reason for cancelling"
            htmlFor="cancel-reason"
            hint={`${cancelReason.trim().length}/500 characters Â· shown to students and stored in the history`}
            required
          >
            <Textarea
              id="cancel-reason"
              rows={3}
              value={cancelReason}
              maxLength={500}
              onChange={(e) => {
                setCancelReason(e.target.value);
                setCancelError(null);
              }}
              placeholder="e.g. Lecturer is unwell; this session will be covered in next week's lecture."
            />
          </Field>
        </div>
      </Modal>

      <ConfirmDialog
        open={deleteOpen}
        onClose={() => !deleteBusy && setDeleteOpen(false)}
        onConfirm={confirmDelete}
        title="Delete this draft?"
        message={
          <>
            <strong>{activity?.title}</strong> has never been published, so no student has seen it. Deleting it
            cannot be undone.
          </>
        }
        confirmLabel="Delete draft"
        tone="danger"
        loading={deleteBusy}
      />
    </>
  );
}

function fmtDateTime(iso: string | null): string {
  return iso ? formatColomboDateTime(iso) : "—";
}

function formatActivityTime(a: ActivityDetailResponse["activity"]): string {
  return a.schedulingKind === "SESSION"
    ? formatColomboDateRange(a.startAt ?? "", a.endAt ?? "")
    : `Due ${fmtDateTime(a.dueAt)}`;
}

function HistoryEntry({ entry }: { entry: ActivityHistoryItem }) {
  const tone = HISTORY_TONES[entry.action] ?? "slate";
  const showTimes =
    entry.oldStartAt || entry.newStartAt || entry.oldDueAt || entry.newDueAt || entry.oldLocation || entry.newLocation;
  return (
    <li className="relative">
      <span
        className={cn(
          "absolute top-1.5 -left-[21.5px] size-2.5 rounded-full ring-4 ring-white",
          tone === "emerald"
            ? "bg-emerald-500"
            : tone === "amber"
              ? "bg-amber-500"
              : tone === "rose"
                ? "bg-rose-500"
                : tone === "indigo"
                  ? "bg-indigo-500"
                  : "bg-slate-400",
        )}
        aria-hidden
      />
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
        <p className="text-sm font-medium text-slate-900">
          {HISTORY_LABELS[entry.action] ?? entry.action}
        </p>
        <p className="text-[11px] text-slate-400">{formatColomboDateTime(entry.changedAt)}</p>
      </div>
      <p className="text-xs text-slate-500">by {entry.changedByName}</p>
      {showTimes ? (
        <div className="mt-1 space-y-0.5 text-xs text-slate-600">
          {entry.oldStartAt || entry.newStartAt ? (
            <p>
              {entry.oldStartAt && entry.newStartAt ? (
                <>
                  <span className="text-slate-400 line-through">
                    {formatColomboDateRange(entry.oldStartAt, entry.oldEndAt ?? entry.oldStartAt)}
                  </span>{" "}
                  â†’ <span className="font-medium text-slate-800">{formatColomboDateRange(entry.newStartAt, entry.newEndAt ?? entry.newStartAt)}</span>
                </>
              ) : entry.newStartAt ? (
                <>Scheduled {formatColomboDateRange(entry.newStartAt, entry.newEndAt ?? entry.newStartAt)}</>
              ) : (
                <>Was {formatColomboDateRange(entry.oldStartAt!, entry.oldEndAt ?? entry.oldStartAt!)}</>
              )}
            </p>
          ) : null}
          {entry.oldDueAt || entry.newDueAt ? (
            <p>
              {entry.oldDueAt && entry.newDueAt ? (
                <>
                  <span className="text-slate-400 line-through">{formatColomboDateTime(entry.oldDueAt)}</span> â†’{" "}
                  <span className="font-medium text-slate-800">{formatColomboDateTime(entry.newDueAt)}</span>
                </>
              ) : entry.newDueAt ? (
                <>Due {formatColomboDateTime(entry.newDueAt)}</>
              ) : (
                <>Was due {formatColomboDateTime(entry.oldDueAt!)}</>
              )}
            </p>
          ) : null}
          {entry.oldLocation !== entry.newLocation && (entry.oldLocation || entry.newLocation) ? (
            <p>
              Location:{" "}
              {entry.oldLocation ? <span className="text-slate-400 line-through">{entry.oldLocation}</span> : null}
              {entry.oldLocation && entry.newLocation ? " â†’ " : null}
              {entry.newLocation ? <span className="text-slate-700">{entry.newLocation}</span> : null}
            </p>
          ) : null}
        </div>
      ) : null}
      {entry.reason ? (
        <p className="mt-1 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600">
          <span className="font-medium text-slate-700">Reason:</span> {entry.reason}
        </p>
      ) : null}
    </li>
  );
}
