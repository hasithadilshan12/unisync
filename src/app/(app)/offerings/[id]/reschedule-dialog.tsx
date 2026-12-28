"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, CalendarClock, RefreshCw } from "lucide-react";
import { api, ApiClientError } from "@/lib/api-client";
import { errorMessage } from "@/lib/client-utils";
import { ACTIVITY_TYPE_LABELS } from "@/lib/constants";
import {
  addMinutesToTime,
  colomboInputToIso,
  instantToColomboInput,
  minutesBetweenTimes,
} from "@/lib/datetime-input";
import {
  formatColomboDateRange,
  formatColomboDateTime,
  formatMinutes,
} from "@/lib/time";
import {
  Alert,
  Button,
  Field,
  Input,
  Modal,
  Select,
  Skeleton,
  Textarea,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import type {
  ActivityDetailResponse,
  OfferingLecturer,
  OverrideRequiredDetails,
} from "@/types/api";
import {
  OverridePanel,
  type SuggestionChoice,
  type SuggestionConfig,
} from "./override-dialog";

export function RescheduleDialog({
  open,
  activityId,
  onClose,
  onDone,
}: {
  open: boolean;
  activityId: string | null;
  onClose: () => void;
  onDone: (message?: string) => void;
}) {
  const toast = useToast();
  const [detail, setDetail] = useState<ActivityDetailResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [date, setDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [dueTime, setDueTime] = useState("");
  const [lecturerId, setLecturerId] = useState("");
  const [location, setLocation] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Override step
  const [override, setOverride] = useState<OverrideRequiredDetails | null>(null);
  const [overrideError, setOverrideError] = useState<string | null>(null);
  const [overrideBusy, setOverrideBusy] = useState(false);

  const [lecturers, setLecturers] = useState<OfferingLecturer[]>([]);

  useEffect(() => {
    if (!open || !activityId) return;
    let active = true;
    setLoading(true);
    setLoadError(null);
    setDetail(null);
    setOverride(null);
    setOverrideError(null);
    setErrors({});
    setFormError(null);
    setReason("");
    api<ActivityDetailResponse>(`/activities/${activityId}`)
      .then((res) => {
        if (!active) return;
        setDetail(res);
        const a = res.activity;
        const s = instantToColomboInput(a.startAt);
        const e = instantToColomboInput(a.endAt);
        const d = instantToColomboInput(a.dueAt);
        setDate(s.date);
        setStartTime(s.time);
        setEndTime(e.time);
        setDueDate(d.date);
        setDueTime(d.time);
        setLecturerId(a.lecturerId ?? "");
        setLocation(a.location ?? "");
        // offering lecturers (best-effort; empty list still lets the current lecturer stay)
        api<{ data: OfferingLecturer[] }>(`/offerings/${a.offeringId}/lecturers`)
          .then((list) => {
            if (active) setLecturers(list.data);
          })
          .catch(() => {
            if (active) setLecturers([]);
          });
      })
      .catch((err: unknown) => {
        if (active) setLoadError(errorMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, activityId]);

  const activity = detail?.activity ?? null;
  const isDeadline = activity?.schedulingKind === "DEADLINE";

  const startIso = useMemo(
    () => (isDeadline ? null : colomboInputToIso(date, startTime)),
    [isDeadline, date, startTime],
  );
  const endIso = useMemo(
    () => (isDeadline ? null : colomboInputToIso(date, endTime)),
    [isDeadline, date, endTime],
  );
  const dueIso = useMemo(
    () => (isDeadline ? colomboInputToIso(dueDate, dueTime) : null),
    [isDeadline, dueDate, dueTime],
  );

  const suggestion: SuggestionConfig | null = useMemo(() => {
    if (!activity) return null;
    if (isDeadline) {
      return {
        offeringId: activity.offeringId,
        kind: "DEADLINE",
        estimatedHours: activity.estimatedHours ?? undefined,
        preferredDueAtIso: dueIso ?? undefined,
        excludeActivityId: activity.id,
      };
    }
    const duration =
      startIso && endIso ? Math.max(1, Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 60000)) : 60;
    return {
      offeringId: activity.offeringId,
      kind: "SESSION",
      sessionType: activity.type,
      durationMinutes: duration,
      preferredStartIso: startIso ?? undefined,
      lecturerId: lecturerId || null,
    };
  }, [activity, isDeadline, startIso, endIso, dueIso, lecturerId]);

  if (!open) return null;

  function buildBody(overrideReason?: string) {
    if (!activity) return null;
    const body: Record<string, unknown> = {
      reason: reason.trim(),
      version: activity.version,
      lecturerId: lecturerId || null,
      overrideReason: overrideReason ?? null,
    };
    if (isDeadline) {
      body.dueAt = dueIso;
    } else {
      body.startAt = startIso;
      body.endAt = endIso;
      body.location = location.trim() ? location.trim() : null;
    }
    return body;
  }

  function validate(): boolean {
    const next: Record<string, string> = {};
    if (reason.trim().length < 3) next.reason = "Give a short reason for the change (at least 3 characters).";
    else if (reason.trim().length > 500) next.reason = "Reason must be at most 500 characters.";
    if (isDeadline) {
      if (!dueDate) next.dueDate = "Choose a due date.";
      if (!dueTime) next.dueTime = "Choose a due time.";
      if (!dueIso) next.dueDate = "Enter a valid due date and time.";
    } else {
      if (!date) next.date = "Choose a date.";
      if (!startTime) next.startTime = "Choose a start time.";
      if (!endTime) next.endTime = "Choose an end time.";
      if (startTime && endTime && date && minutesBetweenTimes(startTime, endTime) <= 0) {
        next.endTime = "End time must be after the start time.";
      }
      if (!startIso || !endIso) next.date = next.date ?? "Enter a valid date and time.";
      if (location.trim().length > 200) next.location = "Location must be at most 200 characters.";
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  function applyServerError(err: unknown) {
    if (err instanceof ApiClientError) {
      if (err.code === "OVERRIDE_REQUIRED") {
        const d = (err.details ?? {}) as Partial<OverrideRequiredDetails>;
        setOverride({ conflicts: d.conflicts ?? [], workload: d.workload ?? null });
        setOverrideError(null);
        return;
      }
      const mapped: Record<string, string> = {};
      const fe = err.fieldErrors ?? {};
      if (fe.reason?.[0]) mapped.reason = fe.reason[0];
      if (fe.startAt?.[0]) mapped.startTime = fe.startAt[0];
      if (fe.endAt?.[0]) mapped.endTime = fe.endAt[0];
      if (fe.dueAt?.[0]) mapped.dueDate = fe.dueAt[0];
      if (fe.location?.[0]) mapped.location = fe.location[0];
      if (fe.lecturerId?.[0]) mapped.lecturerId = fe.lecturerId[0];
      if (fe.overrideReason?.[0]) {
        setOverrideError(fe.overrideReason[0]);
        return;
      }
      setErrors(mapped);
      setFormError(err.message);
      if (err.code === "PAST_TIME" || err.code === "INVALID_TIME") {
        // still shown as form error
      }
    } else {
      setFormError(errorMessage(err));
    }
  }

  async function submit() {
    if (!activity) return;
    setFormError(null);
    if (!validate()) return;
    const body = buildBody();
    if (!body) return;
    setSaving(true);
    try {
      await api(`/activities/${activity.id}/reschedule`, { method: "POST", body });
      toast.success("Activity rescheduled", "Students can see the new time and the previous schedule.");
      onDone("rescheduled");
    } catch (err) {
      applyServerError(err);
      setSaving(false);
    }
  }

  async function submitOverride(overrideReason: string) {
    if (!activity) return;
    setOverrideError(null);
    const body = buildBody(overrideReason);
    if (!body) return;
    setOverrideBusy(true);
    try {
      await api(`/activities/${activity.id}/reschedule`, { method: "POST", body });
      toast.success(
        "Rescheduled with an override",
        "The override was logged and administrators and coordinators were notified.",
      );
      onDone("rescheduled");
    } catch (err) {
      if (err instanceof ApiClientError) {
        setOverrideError(err.message);
      } else {
        setOverrideError(errorMessage(err));
      }
      setOverrideBusy(false);
    }
  }

  function applySuggestion(choice: SuggestionChoice) {
    if (choice.kind === "SESSION") {
      const s = instantToColomboInput(choice.startAt);
      const e = instantToColomboInput(choice.endAt);
      setDate(s.date);
      setStartTime(s.time);
      setEndTime(e.time);
    } else {
      const d = instantToColomboInput(choice.dueAt);
      setDueDate(d.date);
      setDueTime(d.time);
    }
    setOverride(null);
    setOverrideError(null);
    setFormError(null);
    toast.info("Suggested time copied into the form", "Review it, then confirm the reschedule.");
  }

  const busy = saving || overrideBusy;

  return (
    <Modal
      open={open}
      onClose={() => !busy && onClose()}
      title={override ? "Clash or workload warning" : "Reschedule activity"}
      description={
        activity
          ? `${ACTIVITY_TYPE_LABELS[activity.type] ?? activity.type} · ${activity.courseCode} ${activity.courseTitle}`
          : undefined
      }
      size={override ? "xl" : "lg"}
      busy={busy}
      footer={
        override ? (
          <Button variant="outline" onClick={() => !busy && setOverride(null)} disabled={busy}>
            <ArrowLeft className="size-4" aria-hidden /> Back to the form
          </Button>
        ) : (
          <>
            <Button variant="outline" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={submit} loading={saving} disabled={!activity || loading}>
              <RefreshCw className="size-4" aria-hidden /> Confirm reschedule
            </Button>
          </>
        )
      }
    >
      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : loadError ? (
        <Alert tone="danger">{loadError}</Alert>
      ) : !activity ? null : override ? (
        <OverridePanel
          details={override}
          busy={overrideBusy}
          error={overrideError}
          actionVerb="Reschedule"
          suggestion={suggestion}
          onConfirm={submitOverride}
          onApplySuggestion={applySuggestion}
        />
      ) : (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
          noValidate
        >
          {formError ? <Alert tone="danger">{formError}</Alert> : null}

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm">
            <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Currently scheduled</p>
            <p className="mt-1 font-medium text-slate-800">
              {isDeadline
                ? formatDateTime(activity.dueAt)
                : formatRange(activity.startAt, activity.endAt)}
            </p>
            {!isDeadline && activity.location ? (
              <p className="text-xs text-slate-500">Location: {activity.location}</p>
            ) : null}
          </div>

          {isDeadline ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="New due date" htmlFor="res-due-date" error={errors.dueDate} required>
                <Input
                  id="res-due-date"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  aria-invalid={Boolean(errors.dueDate) || undefined}
                />
              </Field>
              <Field label="New due time" htmlFor="res-due-time" error={errors.dueTime} required>
                <Input
                  id="res-due-time"
                  type="time"
                  value={dueTime}
                  onChange={(e) => setDueTime(e.target.value)}
                  aria-invalid={Boolean(errors.dueTime) || undefined}
                />
              </Field>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Field label="New date" htmlFor="res-date" error={errors.date} required>
                  <Input
                    id="res-date"
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    aria-invalid={Boolean(errors.date) || undefined}
                  />
                </Field>
                <Field label="Starts" htmlFor="res-start" error={errors.startTime} required>
                  <Input
                    id="res-start"
                    type="time"
                    value={startTime}
                    onChange={(e) => {
                      const next = e.target.value;
                      setStartTime(next);
                      if (next && endTime && minutesBetweenTimes(next, endTime) <= 0) {
                        setEndTime(addMinutesToTime(next, 60));
                      }
                    }}
                    aria-invalid={Boolean(errors.startTime) || undefined}
                  />
                </Field>
                <Field
                  label="Ends"
                  htmlFor="res-end"
                  error={errors.endTime}
                  hint={
                    minutesBetweenTimes(startTime, endTime) > 0
                      ? `${formatMinutes(minutesBetweenTimes(startTime, endTime))} long`
                      : "Must be after the start time"
                  }
                  required
                >
                  <Input
                    id="res-end"
                    type="time"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    aria-invalid={Boolean(errors.endTime) || undefined}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field label="Location" htmlFor="res-location" error={errors.location}>
                  <Input
                    id="res-location"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    maxLength={200}
                    placeholder="e.g. Lecture Hall 3"
                  />
                </Field>
                <Field
                  label="Conducting lecturer"
                  htmlFor="res-lecturer"
                  error={errors.lecturerId}
                  hint="Only an administrator can unassign the lecturer."
                >
                  <Select id="res-lecturer" value={lecturerId} onChange={(e) => setLecturerId(e.target.value)}>
                    <option value="">Not assigned</option>
                    {activity.lecturerId && !lecturers.some((l) => l.id === activity.lecturerId) ? (
                      <option value={activity.lecturerId}>{activity.lecturerName ?? "Current lecturer"}</option>
                    ) : null}
                    {lecturers.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.fullName}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            </>
          )}

          <Field
            label="Reason for the change"
            htmlFor="res-reason"
            error={errors.reason}
            hint={`${reason.trim().length}/500 characters · shown to students and stored in the activity history`}
            required
          >
            <Textarea
              id="res-reason"
              rows={3}
              value={reason}
              maxLength={500}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Moved to the lab so students can practise the practical part."
              aria-invalid={Boolean(errors.reason) || undefined}
            />
          </Field>

          <p className="flex items-start gap-1.5 text-xs leading-relaxed text-slate-500">
            <CalendarClock className="mt-0.5 size-3.5 shrink-0 text-slate-400" aria-hidden />
            Rescheduling keeps the same activity and shows students a &ldquo;Rescheduled&rdquo; marker with the
            previous time and your reason. If the new time clashes with a published session or pushes students
            into medium/high workload, you will see a warning with alternatives before it is saved.
          </p>
          <button type="submit" className="sr-only" tabIndex={-1} aria-hidden>
            Confirm reschedule
          </button>
        </form>
      )}
    </Modal>
  );
}

// Local helpers to avoid extra imports in JSX-heavy code.
function formatDateTime(iso: string | null): string {
  return iso ? formatColomboDateTime(iso) : "—";
}
function formatRange(start: string | null, end: string | null): string {
  return start && end ? formatColomboDateRange(start, end) : "—";
}
