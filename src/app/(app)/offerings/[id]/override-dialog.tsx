"use client";

import { useEffect, useState } from "react";
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  RefreshCw,
  ShieldAlert,
  TriangleAlert,
  Users,
} from "lucide-react";
import { api } from "@/lib/api-client";
import { errorMessage } from "@/lib/client-utils";
import {
  formatColomboDateRange,
  formatColomboDateTime,
  formatColomboShortDate,
  formatMinutes,
} from "@/lib/time";
import {
  Alert,
  Badge,
  Button,
  Field,
  Modal,
  Textarea,
} from "@/components/ui";
import { cn } from "@/lib/cn";
import type {
  ConflictCheckItem,
  DeadlineSuggestion,
  OverrideRequiredDetails,
  SlotSuggestion,
  SuggestDeadlinesResponse,
  SuggestSlotsResponse,
  WorkloadWarningInfo,
} from "@/types/api";

export type SuggestionConfig = {
  offeringId: string;
  kind: "SESSION" | "DEADLINE";
  sessionType?: string;
  durationMinutes?: number;
  preferredStartIso?: string;
  estimatedHours?: number;
  preferredDueAtIso?: string;
  excludeActivityId?: string;
  lecturerId?: string | null;
};

export type SuggestionChoice =
  | { kind: "SESSION"; startAt: string; endAt: string }
  | { kind: "DEADLINE"; dueAt: string };

const KIND_LABEL: Record<string, string> = {
  STUDENT: "Shared students",
  LECTURER: "Same lecturer",
  BOTH: "Shared students + same lecturer",
};

function kindTone(kind: string): "amber" | "rose" | "violet" {
  if (kind === "BOTH") return "rose";
  if (kind === "LECTURER") return "violet";
  return "amber";
}

function ConflictRow({ c }: { c: ConflictCheckItem }) {
  return (
    <li className="rounded-xl border border-warning-line/80 bg-surface p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="indigo">{c.courseCode}</Badge>
        <span className="text-sm font-semibold text-slate-900">{c.title}</span>
        <Badge tone={kindTone(c.kind)}>{KIND_LABEL[c.kind] ?? c.kind}</Badge>
      </div>
      <p className="mt-1 text-xs text-slate-600">{c.courseTitle}</p>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <Clock className="size-3.5 text-slate-400" aria-hidden />
          {formatColomboDateRange(c.startAt, c.endAt)}
        </span>
        <span className="font-semibold text-warning">
          Overlaps by {formatMinutes(c.overlapMinutes)}
        </span>
        {c.kind !== "LECTURER" ? (
          <span className="inline-flex items-center gap-1.5">
            <Users className="size-3.5 text-slate-400" aria-hidden />
            {c.affectedStudentCount} student{c.affectedStudentCount === 1 ? "" : "s"} affected
          </span>
        ) : null}
      </div>
      {c.kind !== "LECTURER" && c.affectedStudents.length > 0 ? (
        <details className="mt-1.5 text-xs text-slate-500">
          <summary className="cursor-pointer font-medium text-slate-600 select-none">
            Show affected students
          </summary>
          <p className="mt-1 leading-relaxed">
            {c.affectedStudents.map((s) => s.fullName).join(", ")}
            {c.affectedStudentCount > c.affectedStudents.length
              ? ` and ${c.affectedStudentCount - c.affectedStudents.length} more`
              : ""}
          </p>
        </details>
      ) : null}
    </li>
  );
}

function WorkloadWarningBlock({
  warning,
  verb,
}: {
  warning: WorkloadWarningInfo;
  verb: string;
}) {
  const level = warning.maxLevel === "HIGH" ? "high" : warning.maxLevel === "MEDIUM" ? "medium" : "elevated";
  return (
    <div
      className={cn(
        "rounded-xl border p-3.5 text-sm",
        warning.maxLevel === "HIGH"
          ? "border-danger-line bg-danger-soft text-danger"
          : "border-warning-line bg-warning-soft text-warning",
      )}
    >
      <p className="font-semibold">
        {verb} this {warning.maxLevel === "HIGH" ? "pushes" : "would push"}{" "}
        {warning.affectedStudentCount} of {warning.enrolledCount} enrolled student
        {warning.enrolledCount === 1 ? "" : "s"} to a {level} workload
        {warning.highStudentCount > 0 ? ` (${warning.highStudentCount} would reach high)` : ""}.
      </p>
      <p className="mt-1.5 text-xs leading-relaxed opacity-90">
        Worst case for a student: {warning.worstCount} deadline{warning.worstCount === 1 ? "" : "s"} /{" "}
        {warning.worstEffort} h of effort in a {warning.worstWindowStart && warning.worstWindowEnd ? "single" : "rolling"}{" "}
        window
        {warning.worstWindowStart && warning.worstWindowEnd
          ? ` (${formatColomboShortDate(`${warning.worstWindowStart}T00:00:00+05:30`)} – ${formatColomboShortDate(`${warning.worstWindowEnd}T00:00:00+05:30`)})`
          : ""}
        . The recommended limits are shown under Workload rules.
      </p>
      <p className="mt-1.5 text-xs opacity-80">
        Due {formatColomboDateTime(warning.dueAt)} · estimated effort {warning.estimatedHours} h ·
        students are not shown by name in workload warnings.
      </p>
    </div>
  );
}

export function OverridePanel({
  details,
  busy,
  error,
  actionVerb,
  suggestion,
  onConfirm,
  onApplySuggestion,
}: {
  details: OverrideRequiredDetails;
  busy: boolean;
  error: string | null;
  actionVerb: "Publish" | "Reschedule" | "publish the series";
  suggestion?: SuggestionConfig | null;
  onConfirm: (reason: string) => void;
  onApplySuggestion?: (choice: SuggestionChoice) => void;
}) {
  const conflicts = details.conflicts ?? [];
  const workload = details.workload ?? null;
  const instances = details.instances ?? [];
  const isSeries = instances.length > 0;

  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const trimmed = reason.trim();
  const reasonError: string | undefined =
    touched && trimmed.length < 3
      ? "Please give a short reason for overriding (at least 3 characters)."
      : undefined;

  const [showSuggestions, setShowSuggestions] = useState(false);
  const [sugBusy, setSugBusy] = useState(false);
  const [sugError, setSugError] = useState<string | null>(null);
  const [slotSuggestions, setSlotSuggestions] = useState<SlotSuggestion[] | null>(null);
  const [deadlineSuggestions, setDeadlineSuggestions] = useState<DeadlineSuggestion[] | null>(null);

  // Reset when the warning context changes.
  useEffect(() => {
    setReason("");
    setTouched(false);
    setShowSuggestions(false);
    setSugError(null);
    setSlotSuggestions(null);
    setDeadlineSuggestions(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(details)]);

  async function loadSuggestions() {
    if (!suggestion) return;
    setShowSuggestions(true);
    if (slotSuggestions || deadlineSuggestions) return;
    setSugBusy(true);
    setSugError(null);
    try {
      if (suggestion.kind === "SESSION") {
        const res = await api<SuggestSlotsResponse>("/activities/suggest-slots", {
          method: "POST",
          body: {
            offeringId: suggestion.offeringId,
            type: suggestion.sessionType,
            durationMinutes: suggestion.durationMinutes,
            preferredStart: suggestion.preferredStartIso,
            lecturerId: suggestion.lecturerId ?? undefined,
          },
        });
        setSlotSuggestions(res.suggestions);
      } else {
        const res = await api<SuggestDeadlinesResponse>("/activities/suggest-deadline-dates", {
          method: "POST",
          body: {
            offeringId: suggestion.offeringId,
            estimatedHours: suggestion.estimatedHours,
            preferredDueAt: suggestion.preferredDueAtIso,
            excludeActivityId: suggestion.excludeActivityId,
          },
        });
        setDeadlineSuggestions(res.suggestions);
      }
    } catch (err) {
      setSugError(errorMessage(err));
    } finally {
      setSugBusy(false);
    }
  }

  function submit() {
    setTouched(true);
    if (trimmed.length < 3 || trimmed.length > 1000) return;
    onConfirm(trimmed);
  }

  const clearCount =
    (slotSuggestions?.filter((s) => s.clear).length ?? 0) +
    (deadlineSuggestions?.filter((s) => s.clear).length ?? 0);
  const hasAnySuggestions =
    (slotSuggestions?.length ?? 0) > 0 || (deadlineSuggestions?.length ?? 0) > 0;

  return (
    <div className="space-y-4">
      <Alert tone="warning" title="This needs an override from you">
        {isSeries
          ? `${instances.length} draft session${instances.length === 1 ? "" : "s"} in this series clash with already published sessions.`
          : conflicts.length > 0
            ? `This session overlaps ${conflicts.length} already published session${conflicts.length === 1 ? "" : "s"}. Publishing or moving it anyway leaves ${conflicts.length === 1 ? "this clash" : "these clashes"} on the timetable until it is fixed.`
            : "This deadline would concentrate student workload above the recommended level."}{" "}
        You can pick an alternative below, or continue by giving a reason. Overrides are recorded in the
        overrides log with your name, and administrators and programme coordinators are notified.
      </Alert>

      {conflicts.length > 0 ? (
        <div>
          <p className="mb-1.5 text-xs font-semibold tracking-wide text-slate-500 uppercase">
            What overlaps
          </p>
          <ul className="space-y-2">
            {conflicts.map((c) => (
              <ConflictRow key={`${c.activityId}-${c.kind}`} c={c} />
            ))}
          </ul>
        </div>
      ) : null}

      {isSeries ? (
        <div>
          <p className="mb-1.5 text-xs font-semibold tracking-wide text-slate-500 uppercase">
            Clashing drafts in this series
          </p>
          <ul className="space-y-2">
            {instances.map((inst) => (
              <li key={inst.activityId} className="rounded-xl border border-warning-line/80 bg-surface p-3">
                <p className="text-sm font-semibold text-slate-900">{inst.title}</p>
                <p className="mt-0.5 text-xs text-slate-600">
                  {formatColomboDateRange(inst.startAt, inst.endAt)} · {inst.conflicts.length} clashing
                  published session{inst.conflicts.length === 1 ? "" : "s"}
                </p>
                <ul className="mt-1.5 space-y-1 text-xs text-slate-600">
                  {inst.conflicts.map((c) => (
                    <li key={`${c.activityId}-${c.kind}`} className="flex flex-wrap items-center gap-x-2">
                      <span className="font-medium text-accent">{c.courseCode}</span>
                      <span>{c.title}</span>
                      <span className="text-warning">overlap {formatMinutes(c.overlapMinutes)}</span>
                      <span className="text-slate-400">·</span>
                      <span>
                        {c.kind === "LECTURER"
                          ? "same lecturer"
                          : `${c.affectedStudentCount} student${c.affectedStudentCount === 1 ? "" : "s"}`}
                      </span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs leading-relaxed text-slate-500">
            To avoid an override, close this dialog and edit or delete the clashing drafts (or reschedule
            the published sessions) first.
          </p>
        </div>
      ) : null}

      {workload ? (
        <div>
          <p className="mb-1.5 text-xs font-semibold tracking-wide text-slate-500 uppercase">
            Workload impact
          </p>
          <WorkloadWarningBlock warning={workload} verb={actionVerb === "Reschedule" ? "Moving" : "Publishing"} />
        </div>
      ) : null}

      {suggestion && onApplySuggestion ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">Want to avoid the override?</p>
              <p className="text-xs text-slate-500">
                Rule-based suggestions inside working hours
                {suggestion.kind === "DEADLINE"
                  ? " with the lowest student workload."
                  : " with no student or lecturer clashes where possible."}
              </p>
            </div>
            {!showSuggestions ? (
              <Button variant="outline" size="sm" onClick={loadSuggestions}>
                <CalendarClock className="size-3.5" aria-hidden /> View suggested alternatives
              </Button>
            ) : null}
          </div>

          {showSuggestions ? (
            <div className="mt-3">
              {sugBusy ? (
                <p className="flex items-center gap-2 text-sm text-slate-500" role="status">
                  <RefreshCw className="size-4 animate-spin text-accent" aria-hidden /> Looking for
                  better times…
                </p>
              ) : sugError ? (
                <Alert tone="danger">Could not load suggestions: {sugError}</Alert>
              ) : !hasAnySuggestions ? (
                <p className="text-sm text-slate-500">
                  No working-hour alternatives were found in the next few days. You can still override
                  with a reason.
                </p>
              ) : (
                <>
                  <p className="mb-1.5 text-xs text-slate-500">
                    {clearCount > 0
                      ? `${clearCount} of ${(slotSuggestions?.length ?? deadlineSuggestions?.length) ?? 0} suggestion(s) are clear.`
                      : "None of the top suggestions is completely clear, but each has less impact than your current choice."}{" "}
                    Click one to use it instead.
                  </p>
                  <ul className="space-y-1.5">
                    {(slotSuggestions ?? []).map((s) => (
                      <li
                        key={s.startAt}
                        className={cn(
                          "flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-surface px-3 py-2",
                          s.clear ? "border-success-line" : "border-warning-line",
                        )}
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900">
                            {formatColomboDateRange(s.startAt, s.endAt)}
                          </p>
                          <p className="text-xs text-slate-500">
                            {s.clear
                              ? "No student or lecturer clash"
                              : `${s.conflictCount} clash${s.conflictCount === 1 ? "" : "es"} · ${s.affectedStudentCount} student${s.affectedStudentCount === 1 ? "" : "s"} affected`}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          {s.clear ? (
                            <Badge tone="emerald" icon={CheckCircle2}>
                              Clear
                            </Badge>
                          ) : (
                            <Badge tone="amber" icon={TriangleAlert}>
                              Least impact
                            </Badge>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() =>
                              onApplySuggestion({ kind: "SESSION", startAt: s.startAt, endAt: s.endAt })
                            }
                          >
                            Use this slot
                          </Button>
                        </div>
                      </li>
                    ))}
                    {(deadlineSuggestions ?? []).map((s) => (
                      <li
                        key={s.dueAt}
                        className={cn(
                          "flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-surface px-3 py-2",
                          s.clear ? "border-success-line" : "border-warning-line",
                        )}
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900">
                            {formatColomboDateTime(s.dueAt)}
                          </p>
                          <p className="text-xs text-slate-500">
                            {s.clear
                              ? "No student reaches the Medium workload level"
                              : `Worst case: ${s.maxCount} deadline${s.maxCount === 1 ? "" : "s"} / ${s.maxEffort} h for a student`}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          {s.clear ? (
                            <Badge tone="emerald" icon={CheckCircle2}>
                              Clear
                            </Badge>
                          ) : (
                            <Badge tone="amber" icon={TriangleAlert}>
                              Lower load
                            </Badge>
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => onApplySuggestion({ kind: "DEADLINE", dueAt: s.dueAt })}
                          >
                            Use this date
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {error ? <Alert tone="danger">{error}</Alert> : null}

      <div className="rounded-xl border border-slate-200 bg-surface p-3.5">
        <Field
          label="Override reason"
          htmlFor="override-reason"
          error={reasonError}
          hint={`${trimmed.length}/1000 characters · required · shown in the overrides log and to administrators and coordinators`}
          required
        >
          <Textarea
            id="override-reason"
            rows={3}
            value={reason}
            maxLength={1000}
            onChange={(e) => {
              setReason(e.target.value);
              if (touched) setTouched(true);
            }}
            onBlur={() => setTouched(true)}
            placeholder={
              workload && conflicts.length === 0 && !isSeries
                ? "e.g. The deadline must stay this week because the lab report depends on it; students were warned in class."
                : "e.g. Both groups are from different batches and no student takes both courses; the overlap is harmless."
            }
            aria-invalid={Boolean(reasonError) || undefined}
          />
        </Field>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-500">
            <ShieldAlert className="mr-1 inline size-3.5 text-warning" aria-hidden />
            Continue only if the clash is acceptable or cannot be avoided.
          </p>
          <Button
            variant="primary"
            loading={busy}
            disabled={busy}
            onClick={submit}
          >
            <ShieldAlert className="size-4" aria-hidden /> Override with a reason
          </Button>
        </div>
      </div>
    </div>
  );
}

export function OverrideModal({
  open,
  title,
  onClose,
  busy,
  error,
  details,
  actionVerb,
  suggestion,
  onConfirm,
  onApplySuggestion,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  busy: boolean;
  error: string | null;
  details: OverrideRequiredDetails | null;
  actionVerb: "Publish" | "Reschedule" | "publish the series";
  suggestion?: SuggestionConfig | null;
  onConfirm: (reason: string) => void;
  onApplySuggestion?: (choice: SuggestionChoice) => void;
}) {
  return (
    <Modal
      open={open}
      onClose={() => !busy && onClose()}
      title={title}
      description="UniSync does not block overrides, but it does record them so clashes are visible to everyone who needs to know."
      size="xl"
      busy={busy}
      footer={
        <Button variant="outline" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
      }
    >
      {details ? (
        <OverridePanel
          details={details}
          busy={busy}
          error={error}
          actionVerb={actionVerb}
          suggestion={suggestion}
          onConfirm={onConfirm}
          onApplySuggestion={onApplySuggestion}
        />
      ) : null}
    </Modal>
  );
}
