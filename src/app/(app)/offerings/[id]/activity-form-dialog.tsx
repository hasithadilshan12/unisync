"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  Info,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import { api, ApiClientError } from "@/lib/api-client";
import { errorMessage } from "@/lib/client-utils";
import {
  ACTIVITY_TYPE_LABELS,
  DEADLINE_TYPES,
  SCHEDULING_KIND_BY_TYPE,
  SESSION_TYPES,
} from "@/lib/constants";
import {
  addMinutesToTime,
  colomboInputToIso,
  instantToColomboInput,
  minutesBetweenTimes,
  todayColombo,
} from "@/lib/datetime-input";
import {
  formatColomboDateRange,
  formatColomboDateTime,
  formatMinutes,
} from "@/lib/time";
import {
  Alert,
  Badge,
  Button,
  Field,
  Input,
  Modal,
  Select,
  Textarea,
} from "@/components/ui";
import { useToast } from "@/components/toast";
import type {
  ActivityDetailResponse,
  ConflictCheckItem,
  ConflictCheckResponse,
  OfferingLecturer,
} from "@/types/api";

type ActivityInitial = ActivityDetailResponse["activity"];

function laterDate(a: string, b: string): string {
  return a > b ? a : b;
}

export function ActivityFormDialog({
  open,
  mode,
  offeringId,
  termStartDate,
  termEndDate,
  lecturers,
  defaultLecturerId,
  initial,
  onClose,
  onSaved,
}: {
  open: boolean;
  mode: "create" | "edit";
  offeringId: string;
  termStartDate: string;
  termEndDate: string;
  lecturers: OfferingLecturer[];
  defaultLecturerId: string | null;
  initial?: ActivityInitial | null;
  onClose: () => void;
  onSaved: (activityId: string, mode: "create" | "edit") => void;
}) {
  const toast = useToast();
  const [type, setType] = useState<string>("LECTURE");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [lecturerId, setLecturerId] = useState("");
  const [date, setDate] = useState("");
  const [startTime, setStartTime] = useState("10:00");
  const [endTime, setEndTime] = useState("11:00");
  const [dueDate, setDueDate] = useState("");
  const [dueTime, setDueTime] = useState("23:59");
  const [effort, setEffort] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Conflict check preview (sessions only).
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<ConflictCheckResponse | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    setSaving(false);
    setCheckResult(null);
    setCheckError(null);
    setChecking(false);

    if (mode === "edit" && initial) {
      setType(initial.type);
      setTitle(initial.title);
      setDescription(initial.description ?? "");
      setLocation(initial.location ?? "");
      setLecturerId(initial.lecturerId ?? "");
      const s = instantToColomboInput(initial.startAt);
      const e = instantToColomboInput(initial.endAt);
      const d = instantToColomboInput(initial.dueAt);
      setDate(s.date);
      setStartTime(s.time || "10:00");
      setEndTime(e.time || "11:00");
      setDueDate(d.date);
      setDueTime(d.time || "23:59");
      setEffort(initial.estimatedHours !== null ? String(initial.estimatedHours) : "");
      setVersion(initial.version);
    } else {
      const start = laterDate(todayColombo(), termStartDate);
      setType("LECTURE");
      setTitle("");
      setDescription("");
      setLocation("");
      setLecturerId(defaultLecturerId ?? "");
      setDate(start);
      setStartTime("10:00");
      setEndTime("11:00");
      setDueDate(start);
      setDueTime("23:59");
      setEffort("");
      setVersion(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, initial?.id]);

  const isDeadline = DEADLINE_TYPES.includes(type as (typeof DEADLINE_TYPES)[number]);
  const isEdit = mode === "edit";

  const sessionStartIso = useMemo(
    () => (isDeadline ? null : colomboInputToIso(date, startTime)),
    [isDeadline, date, startTime],
  );
  const sessionEndIso = useMemo(
    () => (isDeadline ? null : colomboInputToIso(date, endTime)),
    [isDeadline, date, endTime],
  );
  const dueIso = useMemo(
    () => (isDeadline ? colomboInputToIso(dueDate, dueTime) : null),
    [isDeadline, dueDate, dueTime],
  );

  // Clear the previous check when the proposed time changes.
  useEffect(() => {
    setCheckResult(null);
    setCheckError(null);
  }, [type, date, startTime, endTime, lecturerId]);

  function validate(): { ok: boolean; next: Record<string, string> } {
    const next: Record<string, string> = {};
    const t = title.trim();
    if (!t) next.title = "Title is required.";
    else if (t.length > 200) next.title = "Title must be at most 200 characters.";
    if (description.length > 2000) next.description = "Description must be at most 2000 characters.";

    if (!isDeadline) {
      if (location.trim().length > 200) next.location = "Location must be at most 200 characters.";
      if (!date) next.date = "Choose a date.";
      else if (date < termStartDate || date > termEndDate) {
        next.date = `Choose a date within the term (${termStartDate} to ${termEndDate}).`;
      }
      if (!startTime) next.startTime = "Choose a start time.";
      if (!endTime) next.endTime = "Choose an end time.";
      else if (startTime && minutesBetweenTimes(startTime, endTime) <= 0) {
        next.endTime = "End time must be after the start time.";
      }
      if (!next.endTime && date && date < todayColombo() && !initial) {
        // Past sessions are a business rule on publish; creating a draft is allowed.
      }
    } else {
      if (!dueDate) next.dueDate = "Choose a due date.";
      else if (dueDate < termStartDate || dueDate > termEndDate) {
        next.dueDate = `Choose a due date within the term (${termStartDate} to ${termEndDate}).`;
      }
      if (!dueTime) next.dueTime = "Choose a due time.";
      if (isEdit && !effort.trim()) {
        next.effort = "Estimated hours is required.";
      }
      if (effort.trim()) {
        const n = Number(effort);
        if (!Number.isFinite(n) || n <= 0) next.effort = "Enter a number greater than 0.";
        else if (n > 200) next.effort = "Estimated hours must be at most 200.";
      }
    }
    setErrors(next);
    return { ok: Object.keys(next).length === 0, next };
  }

  function applyServerFieldErrors(fieldErrors?: Record<string, string[]>) {
    if (!fieldErrors) return;
    const mapped: Record<string, string> = {};
    const take = (key: string, target: string) => {
      if (fieldErrors[key]?.[0]) mapped[target] = fieldErrors[key]![0]!;
    };
    take("title", "title");
    take("description", "description");
    take("location", "location");
    take("lecturerId", "lecturerId");
    take("startAt", "startTime");
    take("endAt", "endTime");
    take("dueAt", "dueDate");
    take("estimatedHours", "effort");
    setErrors((prev) => ({ ...prev, ...mapped }));
  }

  async function runCheck() {
    const v = validate();
    if (!v.ok || isDeadline || !sessionStartIso || !sessionEndIso) return;
    setChecking(true);
    setCheckError(null);
    setCheckResult(null);
    try {
      const result = await api<ConflictCheckResponse>("/activities/conflicts/check", {
        method: "POST",
        body: {
          offeringId,
          type,
          startAt: sessionStartIso,
          endAt: sessionEndIso,
          lecturerId: lecturerId || null,
          excludeActivityId: isEdit && initial ? initial.id : undefined,
        },
      });
      setCheckResult(result);
    } catch (err) {
      setCheckError(errorMessage(err));
    } finally {
      setChecking(false);
    }
  }

  async function submit() {
    setFormError(null);
    const v = validate();
    if (!v.ok) return;

    const trimmedTitle = title.trim();
    const desc = description.trim() ? description.trim() : null;

    setSaving(true);
    try {
      if (isEdit && initial) {
        const body: Record<string, unknown> = {
          title: trimmedTitle,
          description: desc,
          lecturerId: lecturerId || null,
          version,
        };
        if (isDeadline) {
          body.dueAt = dueIso;
          body.estimatedHours = Number(effort);
        } else {
          body.location = location.trim() ? location.trim() : null;
          body.startAt = sessionStartIso;
          body.endAt = sessionEndIso;
        }
        await api(`/activities/${initial.id}`, { method: "PATCH", body });
        toast.success("Draft updated", "Your changes were saved.");
        onSaved(initial.id, "edit");
      } else {
        const body: Record<string, unknown> = {
          offeringId,
          type,
          title: trimmedTitle,
          description: desc,
          lecturerId: lecturerId || null,
        };
        if (isDeadline) {
          body.dueAt = dueIso;
          if (effort.trim()) body.estimatedHours = Number(effort);
        } else {
          body.location = location.trim() ? location.trim() : null;
          body.startAt = sessionStartIso;
          body.endAt = sessionEndIso;
        }
        const result = await api<{ id: string }>("/activities", { method: "POST", body });
        toast.success(
          "Draft created",
          isDeadline
            ? "Review the time and effort, then publish it from the activity panel."
            : "Check for clashes and publish it from the activity panel when ready.",
        );
        onSaved(result.id, "create");
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        applyServerFieldErrors(err.fieldErrors);
        setFormError(err.message);
      } else {
        setFormError(errorMessage(err));
      }
      setSaving(false);
    }
  }

  const endPreview = !isDeadline && startTime ? addMinutesToTime(startTime, Math.max(0, minutesBetweenTimes(startTime, endTime))) : "";
  const durationMinutes = minutesBetweenTimes(startTime, endTime);

  return (
    <Modal
      open={open}
      onClose={() => !saving && onClose()}
      title={isEdit ? "Edit draft activity" : "New activity"}
      description={
        isEdit
          ? "Drafts are private to staff until published. Saving updates the draft only."
          : "New activities start as drafts. Nothing is visible to students until you publish."
      }
      size="lg"
      busy={saving}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={submit} loading={saving}>
            {isEdit ? "Save draft" : "Create draft"}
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

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field
            label="Activity type"
            htmlFor="act-type"
            error={errors.type}
            hint={
              isEdit
                ? "The type of a draft cannot be changed. Delete it and create a new one instead."
                : isDeadline
                  ? "Deadlines appear on the calendar at their due time and count towards student workload."
                  : "Sessions block time on the timetable and are checked for clashes when published."
            }
            required
          >
            <Select
              id="act-type"
              value={type}
              disabled={isEdit}
              onChange={(e) => {
                setType(e.target.value);
                setErrors({});
                setFormError(null);
              }}
            >
              <optgroup label="Sessions">
                {SESSION_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {ACTIVITY_TYPE_LABELS[t]}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Deadlines">
                {DEADLINE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {ACTIVITY_TYPE_LABELS[t]}
                  </option>
                ))}
              </optgroup>
            </Select>
          </Field>
          <Field label="Title" htmlFor="act-title" error={errors.title} required>
            <Input
              id="act-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
              placeholder={isDeadline ? "e.g. Assignment 2 — Database design report" : "e.g. Lecture 5 — Normalisation"}
              aria-invalid={Boolean(errors.title) || undefined}
            />
          </Field>
        </div>

        {!isDeadline ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
            <p className="mb-2.5 text-xs font-semibold tracking-wide text-slate-500 uppercase">
              When (Asia/Colombo time)
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="Date" htmlFor="act-date" error={errors.date} required>
                <Input
                  id="act-date"
                  type="date"
                  value={date}
                  min={termStartDate}
                  max={termEndDate}
                  onChange={(e) => setDate(e.target.value)}
                  aria-invalid={Boolean(errors.date) || undefined}
                />
              </Field>
              <Field label="Starts" htmlFor="act-start" error={errors.startTime} required>
                <Input
                  id="act-start"
                  type="time"
                  value={startTime}
                  step={300}
                  onChange={(e) => {
                    const next = e.target.value;
                    setStartTime(next);
                    if (next && (!endTime || minutesBetweenTimes(next, endTime) <= 0)) {
                      setEndTime(addMinutesToTime(next, 60));
                    }
                  }}
                  aria-invalid={Boolean(errors.startTime) || undefined}
                />
              </Field>
              <Field
                label="Ends"
                htmlFor="act-end"
                error={errors.endTime}
                hint={
                  durationMinutes > 0
                    ? `${formatMinutes(durationMinutes)} long, ends ${endPreview}`
                    : "Must be after the start time"
                }
                required
              >
                <Input
                  id="act-end"
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  aria-invalid={Boolean(errors.endTime) || undefined}
                />
              </Field>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Location" htmlFor="act-location" error={errors.location} hint="Optional — room, lab or venue.">
                <Input
                  id="act-location"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  maxLength={200}
                  placeholder="e.g. Lecture Hall 3"
                  aria-invalid={Boolean(errors.location) || undefined}
                />
              </Field>
              <Field
                label="Conducting lecturer"
                htmlFor="act-lecturer"
                error={errors.lecturerId}
                hint="Optional — defaults to you when you are assigned to this offering."
              >
                <Select id="act-lecturer" value={lecturerId} onChange={(e) => setLecturerId(e.target.value)}>
                  <option value="">Not assigned</option>
                  {lecturers.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.fullName}
                      {l.role === "COORDINATOR" ? " (Coordinator)" : ""}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>

            {/* Conflict preview */}
            <div className="mt-3 border-t border-slate-200 pt-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={runCheck}
                  loading={checking}
                  disabled={saving}
                >
                  <CalendarClock className="size-3.5" aria-hidden /> Check for clashes
                </Button>
                <span className="text-xs text-slate-500">
                  Checks this time against published sessions before you save.
                </span>
              </div>
              {checkError ? (
                <p className="mt-2 text-xs font-medium text-rose-600" role="alert">
                  {checkError}
                </p>
              ) : null}
              {checkResult ? (
                checkResult.hasConflicts ? (
                  <div className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
                      <TriangleAlert className="size-4 text-amber-600" aria-hidden />
                      {checkResult.conflictCount} clash{checkResult.conflictCount === 1 ? "" : "es"} with published
                      sessions ({checkResult.studentConflictCount} with shared students,{" "}
                      {checkResult.lecturerClashCount} lecturer)
                    </p>
                    <ul className="mt-1.5 space-y-1 text-xs text-amber-900/90">
                      {checkResult.conflicts.map((c: ConflictCheckItem) => (
                        <li key={`${c.activityId}-${c.kind}`}>
                          <span className="font-medium">{c.courseCode}</span> {c.title} ·{" "}
                          {formatColomboDateRange(c.startAt, c.endAt)} · overlaps{" "}
                          {formatMinutes(c.overlapMinutes)} ·{" "}
                          {c.kind === "LECTURER"
                            ? "same lecturer"
                            : `${c.affectedStudentCount} shared student${c.affectedStudentCount === 1 ? "" : "s"}`}
                        </li>
                      ))}
                    </ul>
                    <p className="mt-1.5 text-[11px] text-amber-800/80">
                      You can still save this as a draft. Publishing it will ask for an override reason or you
                      can pick a suggested slot.
                    </p>
                  </div>
                ) : (
                  <p className="mt-2.5 flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                    <CheckCircle2 className="size-4 text-emerald-600" aria-hidden />
                    No clashes with published sessions at this time.
                  </p>
                )
              ) : null}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
            <p className="mb-2.5 text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Deadline (Asia/Colombo time)
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Field label="Due date" htmlFor="act-due-date" error={errors.dueDate} required>
                <Input
                  id="act-due-date"
                  type="date"
                  value={dueDate}
                  min={termStartDate}
                  max={termEndDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  aria-invalid={Boolean(errors.dueDate) || undefined}
                />
              </Field>
              <Field label="Due time" htmlFor="act-due-time" error={errors.dueTime} required>
                <Input
                  id="act-due-time"
                  type="time"
                  value={dueTime}
                  onChange={(e) => setDueTime(e.target.value)}
                  aria-invalid={Boolean(errors.dueTime) || undefined}
                />
              </Field>
              <Field
                label="Estimated effort (hours)"
                htmlFor="act-effort"
                error={errors.effort}
                hint={
                  isEdit
                    ? "Hours a typical student needs."
                    : effort.trim()
                      ? "Hours a typical student needs."
                      : `Leave blank for the term default (${type === "OTHER_DEADLINE" ? "2 h for other deadlines" : "4 h for assignments"}).`
                }
              >
                <Input
                  id="act-effort"
                  type="number"
                  inputMode="decimal"
                  min={0.25}
                  max={200}
                  step={0.25}
                  value={effort}
                  onChange={(e) => setEffort(e.target.value)}
                  placeholder={type === "OTHER_DEADLINE" ? "2" : "4"}
                  aria-invalid={Boolean(errors.effort) || undefined}
                />
              </Field>
            </div>
            <p className="mt-2.5 flex items-start gap-1.5 text-xs text-slate-500">
              <Info className="mt-0.5 size-3.5 shrink-0 text-slate-400" aria-hidden />
              Publishing this deadline checks how it combines with students&apos; other deadlines in the same
              term and warns you if it would push students to medium or high workload.
            </p>
          </div>
        )}

        <Field
          label="Description"
          htmlFor="act-desc"
          error={errors.description}
          hint={`${description.length}/2000 characters · optional, shown to students on the calendar`}
        >
          <Textarea
            id="act-desc"
            rows={3}
            value={description}
            maxLength={2000}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Topics covered, what to bring, submission instructions…"
            aria-invalid={Boolean(errors.description) || undefined}
          />
        </Field>

        {/* Hidden submit so Enter in inputs triggers save */}
        <button type="submit" className="sr-only" tabIndex={-1} aria-hidden>
          {isEdit ? "Save draft" : "Create draft"}
        </button>
        <p className="flex items-center gap-1.5 text-xs text-slate-400">
          <Clock className="size-3.5" aria-hidden />
          {SCHEDULING_KIND_BY_TYPE[type] === "DEADLINE"
            ? "Deadline items count towards workload but do not occupy timetable slots."
            : "Session items occupy a timetable slot. Drafts are only visible to staff."}
        </p>
      </form>
    </Modal>
  );
}

/** Formats an ISO instant for the read-only preview line in dialogs. */
export function previewDue(iso: string | null): string {
  return iso ? formatColomboDateTime(iso) : "—";
}

export { RefreshCw as _RefreshIcon, Badge as _Badge };
